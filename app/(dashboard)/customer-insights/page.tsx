"use client";

import { Plus, Trash2, Upload } from "lucide-react";
import { useMemo, useState } from "react";

import { Choice, ConfirmDialog, RecordDialog } from "@/components/app/form";
import { ImportDialog } from "@/components/app/import-dialog";
import { Empty, Loaded, Page, Panel, Stat, StatRow } from "@/components/app/page";
import { ColumnChart, RankedBars } from "@/components/charts/charts";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useApi, useChange, useMoney, useSession } from "@/lib/hooks";
import type { CustomerInsights, Order, ResultPage } from "@/lib/types";

const DAYS: Record<string, string> = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
const clock = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`;

export default function CustomersPage() {
  const money = useMoney();
  const [days, setDays] = useState("90");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<"add" | "import" | null>(null);
  const [deleting, setDeleting] = useState<Order | null>(null);
  const zone = useSession().data?.user?.timezone ?? "UTC";
  const dateTime = useMemo(
    () => new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short", timeZone: zone }),
    [zone],
  );
  const insights = useApi<CustomerInsights>(`customer-insights?days=${days}`);
  const orders = useApi<ResultPage<Order>>(`orders?page=${page}`);
  const create = useChange((values: Record<string, string>) => api.post("orders", values), {
    quiet: true,
    success: "Order added",
    onDone: () => { setPage(1); setDialog(null); },
  });
  const remove = useChange((id: number) => api.delete(`orders/${id}`), {
    success: "Order deleted",
    onDone: () => setDeleting(null),
  });
  const deleteOrder = () => {
    if (!deleting) return;
    if (page > 1 && orders.data?.results.length === 1) setPage(page - 1);
    remove.mutate(deleting.id);
  };
  const actions = (
    <>
      <Button variant="outline" onClick={() => setDialog("import")}><Upload aria-hidden /> Import CSV</Button>
      <Button onClick={() => { create.reset(); setDialog("add"); }}><Plus aria-hidden /> Add order</Button>
    </>
  );
  const empty = orders.data?.count === 0;

  return (
    <Page
      title="Customers"
      description="When people buy, how they find you, and how many come back."
      actions={empty ? undefined : actions}
    >
      {empty ? (
        <Empty title="No orders yet" action={<div className="flex flex-wrap justify-center gap-2">{actions}</div>}>
          Add an order or import a CSV to see when customers buy and how they find you.
        </Empty>
      ) : (
        <>
          <Choice
            aria-label="Period"
            value={days}
            onChange={setDays}
            className="w-40"
            options={["30", "90", "180"].map((d) => ({ value: d, label: `Last ${d} days` }))}
          />
          <Loaded query={insights} skeleton="h-[36rem]">
            {(c) =>
              c.orders ? (
                <div className="space-y-6">
                  <StatRow>
                    <Stat label="Orders" value={c.orders.toLocaleString()}>
                      <p className="text-xs text-muted-foreground">From {c.customers.toLocaleString()} customers</p>
                    </Stat>
                    <Stat label="Order revenue" value={money.whole(c.revenue)} />
                    <Stat label="Average order" value={money.exact(c.average_order_value)} />
                    <Stat label="Came back" value={`${c.repeat_rate_pct}%`}>
                      <p className="text-xs text-muted-foreground">Ordered more than once</p>
                    </Stat>
                  </StatRow>
                  <Panel title={`Busiest around ${clock(c.peak_hour!)}`} description="Orders by hour of the day">
                    <ColumnChart data={c.by_hour} x="hour" y="orders" unit="orders" xLabel={clock} highlight={(r) => r.hour === c.peak_hour} />
                  </Panel>
                  <div className="grid gap-6 xl:grid-cols-2">
                    <Panel title={`${DAYS[c.peak_day!]} is your best day`} description="Orders by day of the week">
                      <ColumnChart data={c.by_weekday} x="day" y="orders" unit="orders" highlight={(r) => r.day === c.peak_day} />
                    </Panel>
                    <Panel title="How customers find you" description="Share of orders by channel">
                      <RankedBars rows={c.channels.map((ch) => ({ key: ch.name, label: ch.name, value: ch.share_pct }))} format={(n) => `${n}%`} />
                    </Panel>
                  </div>
                </div>
              ) : (
                <Empty title="No orders in this period">Choose a longer period to see earlier orders.</Empty>
              )
            }
          </Loaded>
          <Loaded query={orders} skeleton="h-56">
            {(result) => (
              <Panel title="Recent orders">
                <ul className="divide-y">
                  {result.results.map((order) => (
                    <li key={order.id} className="flex items-center gap-3 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-medium">{order.customer}</p>
                        <p className="break-words text-xs text-muted-foreground">
                          {order.channel} · <time dateTime={order.placed_at}>{dateTime.format(new Date(order.placed_at))}</time>
                        </p>
                      </div>
                      <span className="shrink-0 text-sm tabular-nums">{money.exact(order.amount)}</span>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="shrink-0"
                        aria-label={`Delete order for ${order.customer}`}
                        onClick={() => setDeleting(order)}
                      ><Trash2 aria-hidden /></Button>
                    </li>
                  ))}
                </ul>
                {result.previous || result.next ? (
                  <div className="flex justify-between gap-2 pt-3">
                    <Button variant="outline" disabled={!result.previous || orders.isPlaceholderData} onClick={() => setPage(page - 1)}>Previous</Button>
                    <Button variant="outline" disabled={!result.next || orders.isPlaceholderData} onClick={() => setPage(page + 1)}>Next</Button>
                  </div>
                ) : null}
              </Panel>
            )}
          </Loaded>
        </>
      )}
      <RecordDialog
        open={dialog === "add"}
        onClose={() => setDialog(null)}
        title="Add order"
        description="Orders do not create transactions. Record the payment in Transactions if you haven’t already."
        fields={[
          { name: "customer", label: "Customer" },
          { name: "placed_at", label: "Date and time", type: "datetime-local", hint: `Use ${zone} time.` },
          { name: "amount", label: "Amount", type: "money" },
          { name: "channel", label: "Channel", optional: true, placeholder: "Direct" },
        ]}
        initial={{}}
        submitLabel="Save order"
        error={create.error}
        busy={create.isPending}
        onSubmit={create.mutate}
      />
      <ImportDialog open={dialog === "import"} onClose={() => setDialog(null)} resource="orders" />
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title="Delete this order?"
        action="Delete order"
        busy={remove.isPending}
        onConfirm={deleteOrder}
      >
        The order for {deleting?.customer} will be removed from your customer insights.
      </ConfirmDialog>
    </Page>
  );
}
