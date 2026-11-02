# Finovo

A finance workspace for small businesses: cash forecasting, budgets, invoices and bills, pricing, stock, and an
assistant that works from your real books.

- **Web app**: Next.js 16, React 19, Tailwind (`app/`, `components/`, `lib/`)
- **API**: Django 6 and Django REST Framework (`backend/`), SQLite by default
- **Assistant**: Claude or Ollama

## Run it

You need Node 20.9+ and Python 3.12+.

```bash
npm install
npm run setup   # Python environment, packages, database
npm run dev     # Django on :8000, web app on http://localhost:3000
```

Open http://localhost:3000 and choose **Explore with a demo account**, or create an account.

The browser only talks to Next.js, which forwards `/api/*` to Django (`DJANGO_URL`, default `http://127.0.0.1:8000`).

## Turn on the assistant

Pick one. With neither, the rest of the app works and the chat says no model is available.

**Claude**

```bash
ant auth login   # or set ANTHROPIC_API_KEY, ant CLI: https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart
```

An API key goes in `backend/.env` (copy `backend/.env.example`). After signing in with `ant`, set `LLM_PROVIDER=anthropic`
there. The default model is `claude-opus-5-6`, which requires 30-day data retention; change it with `ANTHROPIC_MODEL`.
If its safety system declines a request, a fallback model answers instead.

**Ollama**

Install a model that supports tools, for example `ollama pull qwen3:8b`. Local models are found automatically.
Ollama's `:cloud` models send your financial data to Ollama's servers, so they are used only if you choose one in the
chat's model menu. Local models under 3.5B use guided mode. Finovo looks up the figures for the question
or prepares a change for your approval. The model writes the answer, and Finovo flags figures it cannot verify.

The assistant can read your data freely, but every change it wants to make waits for you to confirm it.

To check guided routing with an installed model, run `python manage.py check_guided --model qwen2.5-coder:1.5b`
from `backend/` with the virtual environment active. The command rolls back the demo account it creates.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Both servers |
| `npm test` | Backend tests (needs bash; on Windows, Git Bash) |
| `npm run test:e2e` | Browser tests using installed Microsoft Edge, a temporary database, and fake Ollama |
| `npm run typecheck` | TypeScript check |
| `npm run build` | Production build of the web app |
| `backend/.venv/bin/python manage.py createsuperuser` | Admin login for `/django-admin/` on the Django port (run in `backend/`; `.venv\Scripts\python` on Windows) |

## Deploy

Set these for Django, and serve it with a WSGI server: `DJANGO_DEBUG=false`, `DJANGO_SECRET_KEY`,
`DJANGO_ALLOWED_HOSTS`, `WEB_ORIGINS` (the web app's address), and `DATABASE_URL` for Postgres. Set `DJANGO_URL` when
building the web app. Set `ALLOW_DEMO_ACCOUNTS=false` to remove the public demo. Assistant replies stream over
long-lived requests, so use threaded workers with a generous timeout.
