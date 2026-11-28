"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Check, CircleAlert, Loader2, Plus, Sparkles, Square, TriangleAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";

import { Choice } from "@/components/app/form";
import { Button } from "@/components/ui/button";
import { api, send as request } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { ChatAction, ChatMessage, ChatStep, ModelCatalog, ModelInfo } from "@/lib/types";
import { cn } from "@/lib/utils";

const MODEL_KEY = "finovo-model";

type StreamEvent =
  | { type: "start"; conversation: { id: number; title: string }; message_id: number }
  | { type: "thinking" }
  | { type: "text"; text: string }
  | ({ type: "step"; index: number } & ChatStep)
  | { type: "action"; action: ChatAction }
  | { type: "check"; figures: string[] }
  | { type: "error"; message: string }
  | { type: "done" };

async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += decoder.decode(value, { stream: true });
    let end: number;
    while ((end = buffer.indexOf("\n\n")) >= 0) {
      const line = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      if (line.startsWith("data: ")) yield JSON.parse(line.slice(6)) as StreamEvent;
    }
  }
}

export function useChat() {
  const client = useQueryClient();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [conversation, setConversation] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [model, setModelState] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => setModelState(window.localStorage.getItem(MODEL_KEY)), []);
  const setModel = useCallback((id: string) => {
    window.localStorage.setItem(MODEL_KEY, id);
    setModelState(id);
  }, []);

  const catalog = useApi<ModelCatalog>("assistant/models", { staleTime: 20_000 });
  // A remembered model may have been uninstalled since.
  const chosen =
    catalog.data?.models.find((m) => m.id === model) ??
    catalog.data?.models.find((m) => m.id === catalog.data?.default) ??
    null;
  const modelId = chosen?.id ?? null;

  const patchLast = useCallback(
    (change: (m: ChatMessage) => ChatMessage) =>
      setMessages((all) => [...all.slice(0, -1), change(all[all.length - 1])]),
    [],
  );

  const send = useCallback(
    async (text: string, into: number | null = conversation) => {
      const controller = new AbortController();
      abort.current?.abort();
      abort.current = controller;
      const current = () => abort.current === controller;
      const key = crypto.randomUUID();
      const blank = { steps: [], error: "", actions: [], unverified: [] };
      setMessages((all) => [
        ...all,
        { id: `${key}-q`, role: "user", text, ...blank },
        { id: key, role: "assistant", text: "", ...blank },
      ]);
      setBusy(true);
      let finished = false;
      try {
        const res = await request("assistant/reply", {
          method: "POST",
          body: JSON.stringify({ message: text, conversation: into, model: modelId }),
          signal: controller.signal,
        });
        for await (const event of readEvents(res.body!)) {
          if (!current()) return;
          if (event.type === "start") setConversation(event.conversation.id);
          else if (event.type === "text") patchLast((m) => ({ ...m, text: m.text + event.text }));
          else if (event.type === "action") patchLast((m) => ({ ...m, actions: [...m.actions, event.action] }));
          else if (event.type === "check") patchLast((m) => ({ ...m, unverified: event.figures }));
          else if (event.type === "error") patchLast((m) => ({ ...m, error: event.message }));
          else if (event.type === "step") {
            const { index, label, state } = event;
            patchLast((m) => {
              const steps = [...m.steps];
              steps[index] = { label, state };
              return { ...m, steps };
            });
          } else if (event.type === "done") finished = true;
        }
        if (current() && !finished) patchLast((m) => ({ ...m, error: m.error || "The reply was interrupted." }));
      } catch (error) {
        if (!current()) return;
        const stopped = controller.signal.aborted;
        patchLast((m) => ({
          ...m,
          steps: m.steps.map((s) => (s.state === "running" ? { ...s, state: "failed" } : s)),
          error: stopped ? "Stopped." : (error as Error).message,
        }));
      } finally {
        if (current()) {
          abort.current = null;
          setBusy(false);
          void client.invalidateQueries({ queryKey: ["api", "assistant/conversations"] });
          void client.invalidateQueries({ queryKey: ["api", "assistant/memories"] });
        }
      }
    },
    [client, conversation, modelId, patchLast],
  );

  const stop = useCallback(() => abort.current?.abort(), []);

  const leave = useCallback(() => {
    const running = abort.current;
    abort.current = null; // later events from it are ignored
    running?.abort();
    setBusy(false);
  }, []);

  const startNew = useCallback(() => {
    leave();
    setMessages([]);
    setConversation(null);
  }, [leave]);

  const load = useCallback(
    async (id: number) => {
      leave();
      try {
        const data = await api.get<{ id: number; messages: ChatMessage[] }>(`assistant/conversations/${id}`);
        setMessages(data.messages);
        setConversation(data.id);
      } catch (error) {
        toast.error((error as Error).message);
      }
    },
    [leave],
  );

  const resolve = useCallback(
    async (id: number, confirm: boolean) => {
      try {
        const action = await api.post<ChatAction>(`assistant/actions/${id}`, { confirm });
        setMessages((all) =>
          all.map((m) => ({ ...m, actions: m.actions.map((a) => (a.id === id ? action : a)) })),
        );
        if (confirm) await client.invalidateQueries({ queryKey: ["api"] });
      } catch (error) {
        toast.error((error as Error).message);
      }
    },
    [client],
  );

  return { messages, conversation, busy, send, stop, startNew, load, resolve, catalog, chosen, setModel };
}

export type ChatState = ReturnType<typeof useChat>;

const STARTERS = [
  "Where did my money go this month?",
  "Will I have enough cash for the next six weeks?",
  "What should I reorder, and from whom?",
  "Which of my prices should I change?",
];

export function Chat({ chat, className }: { chat: ChatState; className?: string }) {
  const { messages, busy, send, stop, startNew } = chat;
  const [draft, setDraft] = useState("");
  const scroller = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);

  // Follow the reply unless the reader has scrolled up.
  useEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  const submit = (text: string) => {
    if (!text.trim() || busy || !chat.chosen) return;
    pinned.current = true;
    setDraft("");
    void send(text.trim());
  };

  return (
    <div className={cn("flex flex-col", className)}>
      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-5"
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        <div className="mx-auto max-w-2xl space-y-6">
          {messages.length === 0 ? (
            <div className="space-y-5 pt-6">
              <div className="space-y-1.5">
                <Sparkles className="size-6 text-primary" aria-hidden />
                <h2 className="text-balance text-xl font-semibold tracking-tight">What do you want to know?</h2>
                <p className="text-pretty text-sm text-muted-foreground">
                  {chat.chosen?.small
                    ? "I can look up figures in your books and prepare changes for you to confirm."
                    : "I read your live accounts, budgets, forecast, stock and orders. I can prepare changes too, and nothing is saved until you confirm it."}
                </p>
              </div>
              {chat.chosen ? (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {STARTERS.map((s) => (
                    <li key={s}>
                      <button
                        type="button"
                        onClick={() => submit(s)}
                        className="h-full w-full rounded-lg border bg-card px-3.5 py-3 text-left text-sm transition-colors hover:border-primary/50 hover:bg-accent"
                      >
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <NoModel chat={chat} />
              )}
            </div>
          ) : (
            messages.map((m, i) => (
              <Bubble
                key={m.id}
                message={m}
                unchecked={
                  /\d/.test(m.text) && !messages.slice(0, i + 1).some((e) => e.steps.some((s) => s.state === "done"))
                }
                live={busy && i === messages.length - 1} onResolve={chat.resolve}
              />
            ))
          )}
        </div>
      </div>

      <div className="px-4 pb-4">
        <form
          className="mx-auto max-w-2xl rounded-xl border bg-card p-2 shadow-sm focus-within:border-primary"
          onSubmit={(e) => {
            e.preventDefault();
            submit(draft);
          }}
        >
          <label htmlFor="chat-input" className="sr-only">
            Message
          </label>
          <textarea
            id="chat-input"
            rows={1}
            value={draft}
            maxLength={8000}
            placeholder="Ask about your money or your business"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit(draft);
              }
            }}
            className="block max-h-40 min-h-9 w-full resize-none bg-transparent px-2 py-1.5 text-[0.9375rem] outline-none [field-sizing:content] placeholder:text-muted-foreground focus-visible:ring-0 focus-visible:ring-offset-0"
          />
          <div className="flex items-center gap-1.5">
            <ModelPicker chat={chat} />
            <span className="flex-1" />
            {messages.length ? (
              <Button type="button" variant="ghost" size="sm" onClick={startNew}>
                <Plus aria-hidden /> New chat
              </Button>
            ) : null}
            {busy ? (
              <Button type="button" size="icon" variant="secondary" onClick={stop} aria-label="Stop">
                <Square className="fill-current" aria-hidden />
              </Button>
            ) : (
              <Button type="submit" size="icon" disabled={!draft.trim() || !chat.chosen} aria-label="Send">
                <ArrowUp aria-hidden />
              </Button>
            )}
          </div>
        </form>
        <ModelNote model={chat.chosen} />
      </div>
    </div>
  );
}

function ModelPicker({ chat }: { chat: ChatState }) {
  const models = chat.catalog.data?.models ?? [];
  if (!models.length) return null;
  const place = { anthropic: "Claude API", local: "this computer", "ollama-cloud": "Ollama cloud" };
  return (
    <Choice
      aria-label="Model"
      value={chat.chosen?.id ?? ""}
      onChange={chat.setModel}
      placeholder="Pick a model"
      options={models.map((m) => ({ value: m.id, label: `${m.name} · ${place[m.where]}` }))}
      className="h-8 w-auto min-w-0 max-w-[16rem] gap-1.5 border-transparent bg-transparent px-2 text-xs text-muted-foreground shadow-none hover:bg-muted [&>span]:min-w-0 [&>span]:truncate [&>svg]:shrink-0"
    />
  );
}

/** People should know where their books are being read. */
function ModelNote({ model }: { model: ModelInfo | null }) {
  if (!model) return null;
  const text = model.small
    ? "Finovo looks up relevant figures and prepares changes for this model. Check important figures and review changes before confirming."
    : {
    anthropic: "Figures the assistant looks up are sent to Anthropic to write the answer.",
    "ollama-cloud": "This model runs on Ollama's servers, so figures it looks up leave this computer.",
    local: "Runs on this computer. Small local models make mistakes, so check important figures.",
      }[model.where];
  return <p className="mx-auto mt-2 max-w-2xl text-center text-xs text-muted-foreground">{text}</p>;
}

function NoModel({ chat }: { chat: ChatState }) {
  if (chat.catalog.isPending) return null;
  if (chat.catalog.data?.models.length) {
    return (
      <p className="rounded-lg border bg-card p-4 text-sm">
        Pick a model below to start. The ones available run on Ollama&apos;s servers, so they are never
        chosen for you.
      </p>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border bg-card p-4 text-sm">
      <p className="font-medium">No AI model is connected</p>
      <p className="text-muted-foreground">
        Add <code className="font-mono text-xs">ANTHROPIC_API_KEY</code> to{" "}
        <code className="font-mono text-xs">backend/.env</code> and restart Django, or start Ollama with a
        local model.
      </p>
      <Button size="sm" variant="outline" onClick={() => chat.catalog.refetch()}>
        Check again
      </Button>
    </div>
  );
}

function Bubble({
  message: m,
  unchecked,
  live,
  onResolve,
}: {
  message: ChatMessage;
  /** It quotes numbers although nothing was looked up in this conversation. */
  unchecked: boolean;
  live: boolean;
  onResolve: ChatState["resolve"];
}) {
  if (m.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-xl rounded-br-sm bg-primary px-3.5 py-2 text-[0.9375rem] text-primary-foreground [overflow-wrap:anywhere]">
          {m.text}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-3" aria-live={live ? "polite" : undefined} aria-busy={live}>
      {m.steps.length ? (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {m.steps.map((s, i) => (
            <li key={i} className="flex items-center gap-1.5">
              {s.state === "running" ? (
                <Loader2 className="size-3.5 animate-spin" aria-label="Running" />
              ) : s.state === "done" ? (
                <Check className="size-3.5 text-success" aria-label="Done" />
              ) : (
                <X className="size-3.5" aria-label="Didn't work" />
              )}
              {s.label}
            </li>
          ))}
        </ul>
      ) : null}
      {m.text ? (
        <div className="prose-chat">
          <ReactMarkdown
            remarkPlugins={[remarkGfm]}
            // An image would make the browser call whatever address the model
            // was talked into writing, so none are rendered.
            disallowedElements={["img"]}
            components={{
              a: ({ href, children }) => (
                <a href={href} target="_blank" rel="noopener noreferrer">
                  {children}
                </a>
              ),
              table: ({ children }) => (
                <div className="overflow-x-auto">
                  <table>{children}</table>
                </div>
              ),
            }}
          >
            {m.text}
          </ReactMarkdown>
        </div>
      ) : null}
      {m.unverified.length ? (
        <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          These figures aren&apos;t in your books: {m.unverified.join(", ")}
        </p>
      ) : unchecked && !live ? (
        <p className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />
          The assistant didn&apos;t look at your books for this answer, so don&apos;t rely on its figures.
        </p>
      ) : null}
      {live && !m.steps.some((s) => s.state === "running") && !m.text ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Thinking
        </p>
      ) : null}
      {m.actions.map((a) => (
        <ActionCard key={a.id} action={a} onResolve={onResolve} />
      ))}
      {m.error ? (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {m.error}
        </p>
      ) : null}
    </div>
  );
}

function ActionCard({ action, onResolve }: { action: ChatAction; onResolve: ChatState["resolve"] }) {
  const [working, setWorking] = useState(false);
  const answer = async (confirm: boolean) => {
    setWorking(true);
    await onResolve(action.id, confirm);
    setWorking(false);
  };
  return (
    <div className="rounded-lg border bg-card p-4">
      <p className="font-medium">{action.title}</p>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        {action.details.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {action.status === "pending" ? (
        <div className="mt-3 flex gap-2">
          <Button size="sm" disabled={working} onClick={() => answer(true)}>
            Confirm
          </Button>
          <Button size="sm" variant="outline" disabled={working} onClick={() => answer(false)}>
            Dismiss
          </Button>
        </div>
      ) : (
        <p className="mt-3 flex items-center gap-1.5 text-sm text-muted-foreground">
          {action.status === "confirmed" ? (
            <>
              <Check className="size-4 text-success" aria-hidden /> Saved
            </>
          ) : (
            "Dismissed"
          )}
        </p>
      )}
    </div>
  );
}
