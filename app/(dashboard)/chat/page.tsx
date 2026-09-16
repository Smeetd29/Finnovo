"use client";

import { formatDistanceToNow } from "date-fns";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";

import { ConfirmDialog } from "@/components/app/form";
import { Chat } from "@/components/chat/chat";
import { useAsk } from "@/components/chat/ask";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useApi, useChange } from "@/lib/hooks";
import type { ConversationRow } from "@/lib/types";
import { cn } from "@/lib/utils";

export default function ChatPage() {
  const { chat } = useAsk();
  const history = useApi<ConversationRow[]>("assistant/conversations");
  const [removing, setRemoving] = useState<ConversationRow | null>(null);
  const remove = useChange((id: number) => api.delete(`assistant/conversations/${id}`), {
    success: "Conversation deleted",
    onDone: () => {
      if (removing?.id === chat.conversation) chat.startNew();
      setRemoving(null);
    },
  });

  return (
    <main className="flex h-[calc(100dvh-3.5rem)] lg:h-dvh">
      <title>Assistant · Finovo</title>
      <h1 className="sr-only">Assistant</h1>
      <aside className="hidden w-64 shrink-0 flex-col border-r bg-card md:flex" aria-label="Past conversations">
        <div className="p-3">
          <Button variant="outline" className="w-full" onClick={chat.startNew}>
            <Plus aria-hidden /> New chat
          </Button>
        </div>
        <ul className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
          {history.data?.map((c) => (
            <li key={c.id} className="group relative">
              <button
                type="button"
                aria-current={c.id === chat.conversation ? "true" : undefined}
                onClick={() => chat.load(c.id)}
                className={cn("block w-full rounded-md py-2 pl-2.5 pr-9 text-left transition-colors", c.id === chat.conversation ? "bg-accent" : "hover:bg-muted")}
              >
                <span className="block truncate text-sm">{c.title}</span>
                <span className="text-xs text-muted-foreground">{formatDistanceToNow(new Date(c.updated_at), { addSuffix: true })}</span>
              </button>
              <button
                type="button"
                aria-label={`Delete ${c.title}`}
                onClick={() => setRemoving(c)}
                className="absolute right-1.5 top-2.5 rounded-md p-1.5 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100"
              >
                <Trash2 className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
          {history.data?.length === 0 ? <li className="px-2.5 py-2 text-sm text-muted-foreground">Past chats will be listed here.</li> : null}
        </ul>
      </aside>
      <Chat chat={chat} className="min-w-0 flex-1" />
      <ConfirmDialog
        open={removing !== null}
        title="Delete this conversation?"
        action="Delete"
        busy={remove.isPending}
        onConfirm={() => remove.mutate(removing!.id)}
        onClose={() => setRemoving(null)}
      >
        “{removing?.title}” will be removed. Changes you confirmed in it stay.
      </ConfirmDialog>
    </main>
  );
}
