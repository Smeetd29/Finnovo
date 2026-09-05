"use client";

import { useEffect, useMemo, useState } from "react";
import { Bot, MessageSquare, RefreshCcw, Send } from "lucide-react";

type Role = "user" | "assistant";

type ChatMessage = {
  role: Role;
  content: string;
};

const STORAGE_KEY = "finovo_chat_memory_v1";

function loadMemory(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveMemory(memory: string) {
  try {
    window.localStorage.setItem(STORAGE_KEY, memory);
  } catch {
    // ignore
  }
}

function buildMemoryFromMessages(messages: ChatMessage[]) {
  // Offline memory: detect what the user keeps asking for.
  const combined = messages
    .filter((m) => m.role === "user")
    .slice(-12)
    .map((m) => m.content)
    .join(" ");

  const lower = combined.toLowerCase();
  const wantsInventory =
    /\binventory\b|\bstock\b|\breorder\b|\breorder point\b|warehouse|sku|product|batch/.test(
      lower,
    );
  const wantsRupees = /\binr\b|\brupees\b|₹/.test(lower);
  const wantsProfit =
    /\bprofit\b|\bmargins?\b|\brevenue\b|\broi\b|\bearnings\b/.test(lower);

  const parts: string[] = [];
  if (wantsInventory) parts.push("inventory management");
  if (wantsProfit) parts.push("profit/margins focus");
  if (wantsRupees) parts.push("use INR/rupees");

  return parts.length ? parts.join(", ") : "";
}

export function ChatBot() {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      content:
        "Hi! I’m your Finovo offline assistant. Ask about inventory, pricing, margins, or “buy vs hold/monitor”.",
    },
  ]);
  const [memory, setMemory] = useState<string>("");
  const [input, setInput] = useState<string>("");
  const [isSending, setIsSending] = useState(false);
  const [error, setError] = useState<string>("");

  useEffect(() => {
    setMemory(loadMemory());
  }, []);

  const canSend = useMemo(
    () => input.trim().length > 0 && !isSending,
    [input, isSending],
  );

  const send = async () => {
    const text = input.trim();
    if (!text) return;

    setError("");
    setIsSending(true);
    setInput("");

    const nextMessages: ChatMessage[] = [
      ...messages,
      { role: "user", content: text },
    ];
    setMessages(nextMessages);

    const nextMemory = buildMemoryFromMessages(nextMessages);
    setMemory(nextMemory);
    saveMemory(nextMemory);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: nextMessages.map((m) => ({ ...m, role: m.role })),
          memory: nextMemory,
        }),
      });

      if (!res.ok) throw new Error("Chat failed");
      const data = (await res.json()) as { reply?: string };

      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content:
            data.reply ??
            "I couldn’t generate a response. Try rephrasing your question.",
        },
      ]);
    } catch (e: any) {
      setError(e?.message ?? "Network error");
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: "Sorry—something went wrong. Please try again.",
        },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  const resetChat = () => {
    setMessages([
      {
        role: "assistant",
        content:
          "Hi! I’m your Finovo offline assistant. Ask about inventory, pricing, margins, or “buy vs hold/monitor”.",
      },
    ]);
    setInput("");
    setError("");
    setMemory("");
    saveMemory("");
  };

  return (
    <div className="max-w-4xl mx-auto w-full pb-10 pt-6 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold flex items-center gap-2">
            <Bot className="size-5 text-blue-600" />
            AI Chat (offline demo)
          </h1>
          <p className="text-sm text-muted-foreground">
            No API keys required. Chat uses local “memory” and simple rules to generate responses.
          </p>
        </div>
        <button
          onClick={resetChat}
          className="inline-flex items-center gap-2 text-sm px-3 py-2 rounded-md border border-white/20 bg-white/5 hover:bg-white/10"
          type="button"
        >
          <RefreshCcw className="size-4" />
          Reset
        </button>
      </div>

      <div className="rounded-lg border bg-card">
        <div className="p-4 border-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-4 text-muted-foreground" />
            <span className="text-sm font-medium">Conversation</span>
          </div>
          {memory ? (
            <span className="text-xs text-muted-foreground">
              Memory: {memory}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Memory: none</span>
          )}
        </div>

        <div className="p-4 h-[520px] overflow-auto space-y-3">
          {messages.map((m, idx) => (
            <div
              key={`${m.role}-${idx}`}
              className={m.role === "user" ? "flex justify-end" : "flex justify-start"}
            >
              <div
                className={
                  m.role === "user"
                    ? "max-w-[80%] rounded-lg bg-blue-600 text-white px-3 py-2 text-sm"
                    : "max-w-[80%] rounded-lg bg-slate-100 text-slate-900 px-3 py-2 text-sm"
                }
              >
                {m.content}
              </div>
            </div>
          ))}
          {error ? <div className="text-sm text-rose-600">{error}</div> : null}
        </div>

        <div className="p-4 border-t space-y-2">
          <div className="flex gap-2">
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") send();
              }}
              placeholder="Ask: inventory, stock, profit, buy/hold..."
              className="flex-1 bg-background border rounded-md px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-blue-500/30"
              disabled={isSending}
            />
            <button
              type="button"
              onClick={send}
              disabled={!canSend}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-md bg-blue-600 text-white text-sm disabled:opacity-50"
            >
              <Send className="size-4" />
              Send
            </button>
          </div>
          <div className="text-xs text-muted-foreground">
            Example prompts: “How should I manage inventory for Product A?” · “Should I buy more stock given lead time?”
          </div>
        </div>
      </div>
    </div>
  );
}

