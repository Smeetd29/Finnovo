"use client";

import Link from "next/link";

import { Empty } from "@/components/app/page";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useChange } from "@/lib/hooks";

/** First run: nothing to show until there is an account. */
export function StarterKit() {
  const fill = useChange(() => api.post("sample-data"), { success: "Sample data added" });
  return (
    <Empty
      title="Add your first account to get started"
      action={
        <div className="flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link href="/accounts">Add an account</Link>
          </Button>
          <Button variant="outline" disabled={fill.isPending} onClick={() => fill.mutate(undefined)}>
            Fill with sample data
          </Button>
        </div>
      }
    >
      Then add transactions by hand or import a CSV from your bank. The forecast and assistant work from
      what you enter.
    </Empty>
  );
}
