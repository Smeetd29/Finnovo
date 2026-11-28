"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";

import { Choice, Field } from "@/components/app/form";
import { Loaded } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useApi, useChange } from "@/lib/hooks";
import type { Category, CategoryRule } from "@/lib/types";

export type RuleSuggestion = Pick<CategoryRule, "match_text" | "category">;

export function CategoryRulesDialog({
  open, onClose, categories, suggestion, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  categories: Category[];
  suggestion: RuleSuggestion | null;
  onSaved: (rule: CategoryRule) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Category rules</DialogTitle>
          <DialogDescription>
            When a payee matches more than one rule, the longest matching text wins.
          </DialogDescription>
        </DialogHeader>
        {open ? <Rules categories={categories} suggestion={suggestion} onSaved={onSaved} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function Rules({
  categories, suggestion, onSaved,
}: {
  categories: Category[];
  suggestion: RuleSuggestion | null;
  onSaved: (rule: CategoryRule) => void;
}) {
  const rules = useApi<CategoryRule[]>("category-rules");
  const [editing, setEditing] = useState<number | null>(null);
  const [text, setText] = useState(suggestion?.match_text ?? "");
  const [category, setCategory] = useState(suggestion ? String(suggestion.category) : "");
  const matched = suggestion && rules.data?.find((r) => (
    r.match_text.toLowerCase() === text.trim().toLowerCase()
    && r.match_text.toLowerCase() === suggestion.match_text.toLowerCase()
  ));
  const existing = editing ?? matched?.id;
  const save = useChange(() => {
    const body = { match_text: text, category: Number(category) };
    return existing ? api.patch<CategoryRule>(`category-rules/${existing}`, body) : api.post<CategoryRule>("category-rules", body);
  }, {
    quiet: true,
    success: "Category rule saved",
    onDone: (rule) => {
      setEditing(null);
      setText("");
      setCategory("");
      onSaved(rule);
    },
  });
  const remove = useChange((id: number) => api.delete(`category-rules/${id}`), {
    success: "Category rule deleted",
  });
  const cancel = () => {
    setEditing(null);
    setText("");
    setCategory("");
    save.reset();
  };

  return (
    <div className="space-y-5">
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save.mutate(undefined); }}>
        <Field label="Payee contains" error={save.error?.fields.match_text}>
          {(p) => <Input {...p} required maxLength={120} value={text} onChange={(e) => setText(e.target.value)} />}
        </Field>
        <Field label="Category" error={save.error?.fields.category}>
          {(p) => (
            <Choice {...p} value={category} onChange={setCategory} placeholder="Choose a category"
              options={categories.map((c) => ({ value: String(c.id), label: c.name }))} />
          )}
        </Field>
        {save.error && !Object.keys(save.error.fields).length ? (
          <p role="alert" className="text-sm text-critical">{save.error.message}</p>
        ) : null}
        {!categories.length ? <p className="text-sm text-muted-foreground">Add a category in Budgets to create a rule.</p> : null}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!text.trim() || !category || !rules.isSuccess || save.isPending}>
            {existing ? "Save changes" : "Add rule"}
          </Button>
          {editing !== null ? <Button type="button" variant="outline" onClick={cancel}>Cancel edit</Button> : null}
        </div>
      </form>
      <Loaded query={rules} skeleton="h-20">
        {(rows) => rows.length ? (
          <ul className="divide-y rounded-md border px-3">
            {rows.map((rule) => (
              <li key={rule.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1 break-words text-sm">
                  <p className="font-medium">{rule.match_text}</p>
                  <p className="text-muted-foreground">{categories.find((c) => c.id === rule.category)?.name}</p>
                </div>
                <Button size="icon" variant="ghost" type="button" aria-label={`Edit rule for ${rule.match_text}`}
                  onClick={() => { save.reset(); setEditing(rule.id); setText(rule.match_text); setCategory(String(rule.category)); }}>
                  <Pencil aria-hidden />
                </Button>
                <Button size="icon" variant="ghost" type="button" aria-label={`Delete rule for ${rule.match_text}`}
                  disabled={remove.isPending || save.isPending}
                  onClick={() => { if (editing === rule.id) cancel(); remove.mutate(rule.id); }}>
                  <Trash2 aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No rules yet.</p>}
      </Loaded>
    </div>
  );
}
