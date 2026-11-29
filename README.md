# Finovo

A finance workspace for small businesses: cash forecasting, budgets, invoices and bills, pricing, stock, and an
assistant that works from your real books.

| Folder | What's in it |
| --- | --- |
| `frontend/` | The web app: Next.js 16, React 19, Tailwind. Also the scripts that start everything, and the browser tests |
| `backend/` | The API and database: Django 6 and Django REST Framework, SQLite by default |
| `llmbot/` | The AI assistant: prompts, tools, guided mode, and the Claude and Ollama connections |

`llmbot` runs inside the Django server, because it reads the books and uses the same sign-in. It has no server of its own.

## Run it

You need Node 20.9+ and Python 3.12+.

```bash
cd frontend
npm install
npm run setup   # Python environment, packages, database
npm run dev     # Django on :8000, web app on http://localhost:3000
```

Open http://localhost:3000 and choose **Explore with a demo account**, or create an account.

The browser only talks to Next.js, which forwards `/api/*` to Django (`DJANGO_URL`, default `http://127.0.0.1:8000`).

In **Customers**, add orders or import a CSV to see sales by time and channel. Orders do not post to the
ledger. Use **Reports** to compare six or twelve months of income and spending, download CSV, or print.
Registered accounts can export their records and receipts, clear their books, or delete their account in **Settings**.

## Turn on the assistant

Pick one. With neither, the rest of the app works and the chat says no model is available.

**Claude**

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

An API key goes in `backend/.env` (copy `backend/.env.example`). After signing in with `ant`, set `LLM_PROVIDER=anthropic`
there. The default model is `claude-opus-5-6`, which requires 30-day data retention; change it with `ANTHROPIC_MODEL`.
Finovo requests Anthropic's server-side fallback for refusals.

**Ollama**

Install a model that supports tools, for example `ollama pull qwen3:8b`. Local models are found automatically.
Ollama's `:cloud` models send your financial data to Ollama's servers, so they are used only if you choose one in the
chat's model menu. Local models under 3.5B use guided mode. Finovo looks up the figures for the question
or prepares a change for your approval. The model writes the answer, and Finovo flags figures it cannot verify.

The assistant can read your data freely, but every change it wants to make waits for you to confirm it.

To check guided routing with an installed model, run `python manage.py check_guided --model qwen2.5-coder:1.5b`
from `backend/` with the virtual environment active. The command rolls back the demo account it creates.

## Commands

Run the `npm` commands from `frontend/`.

| Command | What it does |
| --- | --- |
| `npm run dev` | Both servers |
| `npm test` | Backend tests (needs bash; on Windows, Git Bash) |
| `npm run test:e2e` | Browser tests using installed Microsoft Edge, a temporary database, and fake Ollama |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production build of the web app |
| `.venv/bin/python manage.py createsuperuser` | Admin login for `/django-admin/` on the private Django server. Run from `backend/` with `.venv\Scripts\python` on Windows. |

## Deploy

This example runs Next.js and threaded Waitress on one Linux host behind an HTTPS reverse proxy.
Provision PostgreSQL, Redis with persistence, and a private directory on a persistent volume for receipts.
Install the app from the repository root.

```bash
npm ci --prefix frontend
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -r backend/requirements.txt
```

Set the following in the Django service environment or a private `backend/.env`. The URL credentials and
`DJANGO_SECRET_KEY` belong in your secret store. Keep the same secret key across restarts to preserve sessions.

```dotenv
DJANGO_DEBUG=false
DJANGO_SECRET_KEY=<long random value>
DJANGO_ALLOWED_HOSTS=127.0.0.1,books.example.com
WEB_ORIGINS=https://books.example.com
DATABASE_URL=postgresql://finovo:<password>@<database-host>:5432/finovo
DJANGO_MEDIA_ROOT=/var/lib/finovo/receipts
DJANGO_TRUSTED_PROXY_IPS=127.0.0.1
DJANGO_CACHE_URL=redis://127.0.0.1:6379/0
ALLOW_DEMO_ACCOUNTS=false
```

Give the Django service account write access to the receipt directory. Django serves receipts after checking
ownership. Keep this directory outside the web server's public files. Keep Redis on a private network and
enable append-only persistence on durable storage so cache entries survive a Redis restart. `DJANGO_CACHE_URL`
is optional for single-process local use. Share one Redis primary among production workers so chat locks and
rate limits apply across them. Use a separate Redis database or `DJANGO_CACHE_PREFIX` for each environment.
[Django cache configuration](https://docs.djangoproject.com/en/6.0/topics/cache/#redis),
[Redis persistence](https://redis.io/docs/latest/operate/oss_and_stack/management/persistence/).

From `backend/`, migrate the database and check the production configuration before starting Waitress.
Each active chat can occupy a thread, so size the thread pool for concurrent chats and ordinary API traffic.
Set `DJANGO_HSTS_INCLUDE_SUBDOMAINS=true` only once all covered subdomains use HTTPS. Enable
`DJANGO_HSTS_PRELOAD` only if you plan to submit the domain for browser preloading. Match both settings
in the public proxy's HSTS header.
[Django deployment checklist](https://docs.djangoproject.com/en/6.0/howto/deployment/checklist/),
[Waitress options](https://docs.pylonsproject.org/projects/waitress/en/stable/arguments.html).

```bash
.venv/bin/python manage.py migrate
.venv/bin/python manage.py check --deploy
.venv/bin/waitress-serve --listen=127.0.0.1:8000 --threads=12 --channel-timeout=660 \
  --trusted-proxy=127.0.0.1 --trusted-proxy-headers=x-forwarded-proto config.wsgi:application
```

From `frontend/`, build and start Next.js. Run both servers under a service manager.

```bash
export DJANGO_URL=http://127.0.0.1:8000
npm run build
npm start -- --hostname 127.0.0.1 --port 3000
```

Point the HTTPS proxy to Next.js and redirect public HTTP to HTTPS. Keep both app listeners private. This
Nginx configuration goes inside the TLS virtual host. At the public boundary, overwrite the client address
with the address Nginx saw. If you use a load balancer or CDN, first configure Nginx to recover that address
only from the load balancer's trusted ranges. Disable buffering for streamed replies.
[Nginx proxy settings](https://nginx.org/en/docs/http/ngx_http_proxy_module.html).

```nginx
client_max_body_size 6m;
add_header Strict-Transport-Security "max-age=31536000" always;

location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Finovo-Client-IP $remote_addr;
    proxy_hide_header Strict-Transport-Security;
    proxy_buffering off;
    proxy_read_timeout 650s;
}
```

Back up both PostgreSQL and the receipt directory. Pause writes while taking a matching database dump and
receipt snapshot, encrypt and store the backups off-host, and test restoration in a separate environment.
If public demos are enabled, schedule `.venv/bin/python manage.py delete_old_demos --days 7` from
`backend/` to remove demo accounts and their receipts after seven days.
