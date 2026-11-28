"use client";

import { useId, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";

export function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  className?: string;
  children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: boolean }) => React.ReactNode;
}) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children({ id, "aria-describedby": note ? `${id}-note` : undefined, "aria-invalid": error ? true : undefined })}
      {note ? (
        <p id={`${id}-note`} className={cn("text-xs", error ? "text-critical" : "text-muted-foreground")}>
          {note}
        </p>
      ) : null}
    </div>
  );
}

export type Option = { value: string; label: string };

export function Choice({
  value,
  onChange,
  options,
  className,
  placeholder,
  ...props
}: {
  value: string;
  onChange: (value: string) => void;
  options: Option[];
  className?: string;
  placeholder?: string;
  id?: string;
  "aria-label"?: string;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger className={cn("bg-card", className)} {...props}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export type FieldSpec = {
  name: string;
  label: string;
  type?: "text" | "money" | "number" | "date" | "datetime-local" | "password" | "select";
  autoComplete?: string;
  options?: Option[];
  hint?: string;
  placeholder?: string;
  optional?: boolean;
  half?: boolean;
};

/** A dialog that edits one record described by a list of fields. */
export function RecordDialog({
  open,
  onClose,
  title,
  description,
  fields,
  initial,
  submitLabel = "Save",
  error,
  busy,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  fields: FieldSpec[];
  initial: Record<string, string>;
  submitLabel?: string;
  error: ApiError | null;
  busy: boolean;
  onSubmit: (values: Record<string, string>) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className={description ? undefined : "sr-only"}>
            {description ?? title}
          </DialogDescription>
        </DialogHeader>
        {/* Mounted per opening, so it always starts from the record's values. */}
        {open ? <RecordForm {...{ fields, initial, submitLabel, error, busy, onSubmit, onClose }} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function RecordForm({
  fields,
  initial,
  submitLabel,
  error,
  busy,
  onSubmit,
  onClose,
}: {
  fields: FieldSpec[];
  initial: Record<string, string>;
  submitLabel: string;
  error: ApiError | null;
  busy: boolean;
  onSubmit: (values: Record<string, string>) => void;
  onClose: () => void;
}) {
  const [values, setValues] = useState(initial);
  const set = (name: string, value: string) => setValues((v) => ({ ...v, [name]: value }));
  const general = error && !fields.some((f) => error.fields[f.name]) ? error.message : null;
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(values);
      }}
    >
      <div className="grid grid-cols-2 gap-4">
        {fields.map((f) => (
          <Field
            key={f.name}
            label={f.optional ? `${f.label} (optional)` : f.label}
            hint={f.hint}
            error={error?.fields[f.name]}
            className={f.half ? "col-span-1" : "col-span-2"}
          >
            {(props) =>
              f.type === "select" ? (
                <Choice
                  {...props}
                  value={values[f.name] ?? ""}
                  onChange={(v) => set(f.name, v)}
                  options={f.options ?? []}
                  placeholder={f.placeholder}
                />
              ) : (
                <Input
                  {...props}
                  type={f.type === "money" ? "number" : f.type ?? "text"}
                  autoComplete={f.autoComplete}
                  step={f.type === "money" ? "0.01" : "any"}
                  inputMode={f.type === "money" || f.type === "number" ? "decimal" : undefined}
                  value={values[f.name] ?? ""}
                  onChange={(e) => set(f.name, e.target.value)}
                  placeholder={f.placeholder}
                  required={!f.optional}
                />
              )
            }
          </Field>
        ))}
      </div>
      {general ? (
        <p role="alert" className="text-sm text-critical">
          {general}
        </p>
      ) : null}
      <DialogFooter className="gap-2 sm:gap-0">
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" disabled={busy}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function ConfirmDialog({
  open,
  title,
  children,
  action,
  busy,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  children: React.ReactNode;
  action: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="destructive" disabled={busy} onClick={onConfirm}>
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
