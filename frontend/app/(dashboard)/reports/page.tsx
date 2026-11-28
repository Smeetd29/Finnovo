"use client";

import { Download, Printer } from "lucide-react";
import { useState } from "react";

import { Choice } from "@/components/app/form";
import { Loaded, Page, Panel, Stat, StatRow } from "@/components/app/page";
import { FlowChart } from "@/components/charts/charts";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { day } from "@/lib/dates";
import { useApi, useMoney } from "@/lib/hooks";
import type { MonthlyReport } from "@/lib/types";

export default function ReportsPage() {
  const [months, setMonths] = useState("12");
  const report = useApi<MonthlyReport>(`reports/monthly?months=${months}`);
  const money = useMoney();

  return (
    <Page title="Reports" actions={
      <div className="flex flex-wrap gap-2 print:hidden">
        <Choice aria-label="Months" value={months} onChange={setMonths} className="w-36"
          options={[{ value: "6", label: "Last 6 months" }, { value: "12", label: "Last 12 months" }]} />
        <Button variant="outline" asChild>
          <a href={`/api/reports/monthly/export?months=${months}`} download><Download aria-hidden /> Download CSV</a>
        </Button>
        <Button variant="outline" disabled={!report.data || report.isPlaceholderData} onClick={() => window.print()}>
          <Printer aria-hidden /> Print
        </Button>
      </div>
    }>
      <style media="print">{`
        @page { size: landscape; margin: 10mm; }
        :root { color-scheme: light !important; }
      `}</style>
      <Loaded query={report} skeleton="h-[32rem]">
        {(data) => (
          <div className="space-y-6 print:space-y-4">
            <p className="text-sm text-muted-foreground">
              {day(data.range.from, "MMM d, yyyy")} to {day(data.range.to, "MMM d, yyyy")}. The current month is incomplete.
            </p>
            <StatRow>
              <Stat label="Income" value={money.exact(data.totals.income)} />
              <Stat label="Spending" value={money.exact(data.totals.spending)} />
              <Stat label="Net" value={money.exact(data.totals.net)} />
            </StatRow>
            <Panel title="Income and spending" className="print:break-inside-avoid">
              <FlowChart monthly days={data.months.map((row) => ({
                date: `${row.month}-01`, income: row.income, expenses: row.spending,
              }))} />
            </Panel>
            <Panel title="Spending by category">
              {data.categories.length ? (
                <Table className="min-w-max tabular-nums print:min-w-0 print:text-[9px] print:[&_th]:px-1 print:[&_td]:px-1">
                  <TableHeader>
                    <TableRow>
                      <TableHead scope="col">Category</TableHead>
                      {data.months.map((row) => (
                        <TableHead key={row.month} scope="col" className="whitespace-nowrap text-right">
                          {day(`${row.month}-01`, "MMM yy")}
                          {row.incomplete ? <span className="block text-xs font-normal print:text-[8px]">Incomplete</span> : null}
                        </TableHead>
                      ))}
                      <TableHead scope="col" className="text-right">Total</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.categories.map((category) => (
                      <TableRow key={category.id ?? "none"}>
                        <th scope="row" className="max-w-40 break-words px-2 text-left font-medium">{category.name}</th>
                        {data.months.map(({ month }) => (
                          <TableCell key={month} className="text-right">{money.exact(category.months[month] ?? 0)}</TableCell>
                        ))}
                        <TableCell className="text-right font-medium">{money.exact(category.total)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <th scope="row" className="px-2 text-left">Total</th>
                      {data.months.map((row) => (
                        <TableCell key={row.month} className="text-right">{money.exact(row.spending)}</TableCell>
                      ))}
                      <TableCell className="text-right">{money.exact(data.totals.spending)}</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              ) : <p className="text-sm text-muted-foreground">No spending in this period.</p>}
            </Panel>
          </div>
        )}
      </Loaded>
    </Page>
  );
}
