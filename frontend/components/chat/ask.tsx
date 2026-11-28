"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Maximize2, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { Chat, useChat } from "@/components/chat/chat";

type Ask = {
  /** Open the assistant, sending `prompt` straight away if there is one. */
  open: (prompt?: string) => void;
  chat: ReturnType<typeof useChat>;
};

const AskContext = createContext<Ask | null>(null);

export function useAsk(): Ask {
  const value = useContext(AskContext);
  if (!value) throw new Error("useAsk needs AskProvider");
  return value;
}

/** Holds the one live conversation, so the side panel and /chat share it. */
export function AskProvider({ children }: { children: React.ReactNode }) {
  const chat = useChat();
  const [shown, setShown] = useState(false);
  const fullPage = usePathname() === "/chat";
  const { send, startNew } = chat;

  const open = useCallback(
    (prompt?: string) => {
      if (!fullPage) setShown(true);
      else document.getElementById("chat-input")?.focus();
      if (prompt) {
        startNew();
        void send(prompt, null);
      }
    },
    [fullPage, send, startNew],
  );

  useEffect(() => {
    if (fullPage) setShown(false);
  }, [fullPage]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (fullPage) document.getElementById("chat-input")?.focus();
        else setShown((s) => !s);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [fullPage]);

  const value = useMemo(() => ({ open, chat }), [open, chat]);
  return (
    <AskContext.Provider value={value}>
      {children}
      <DialogPrimitive.Root open={shown} onOpenChange={setShown}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/30 data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            aria-describedby={undefined}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              document.getElementById("chat-input")?.focus();
            }}
            className="fixed inset-y-0 right-0 z-50 flex w-full max-w-lg flex-col border-l bg-background shadow-2xl data-[state=closed]:animate-out data-[state=open]:animate-in data-[state=closed]:slide-out-to-right data-[state=open]:slide-in-from-right data-[state=closed]:duration-150 data-[state=open]:duration-200"
          >
            <div className="flex items-center gap-1 border-b px-4 py-2.5">
              <DialogPrimitive.Title className="flex-1 font-semibold">Ask Finovo</DialogPrimitive.Title>
              <Link
                href="/chat"
                aria-label="Open full page"
                title="Open full page"
                className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <Maximize2 className="size-4" aria-hidden />
              </Link>
              <DialogPrimitive.Close
                aria-label="Close"
                className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" aria-hidden />
              </DialogPrimitive.Close>
            </div>
            <Chat chat={chat} className="min-h-0 flex-1" />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </AskContext.Provider>
  );
}
