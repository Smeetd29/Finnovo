"use client";

import { useState } from "react";

import { Choice } from "@/components/app/form";
import { Empty, Loaded, Page, Panel, Stat, StatRow } from "@/components/app/page";
import { ColumnChart, RankedBars } from "@/components/charts/charts";
import { useApi, useMoney } from "@/lib/hooks";
import type { CustomerInsights } from "@/lib/types";

const DAYS: Record<string, string> = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
const clock = (hour: number) => `${hour % 12 || 12} ${hour < 12 ? "am" : "pm"}`;

export default function CustomersPage() {
  const money = useMoney();
  const [days, setDays] = useState("90");
  const insights = useApi<CustomerInsights>(`customer-insights?days=${days}`);
  return (
    <Page
      title="Customers"
      description="When people buy, how they find you, and how many come back."
      actions={
        <Choice
          aria-label="Period"
          value={days}
          onChange={setDays}
          className="w-40"
          options={["30", "90", "180"].map((d) => ({ value: d, label: `Last ${d} days` }))}
        />
      }
    >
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
            <Empty title="No orders in this period">Orders from your storefront will appear here once they&apos;re recorded.</Empty>
          )
        }
      </Loaded>
    </Page>
  );
}
