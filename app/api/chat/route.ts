import { z } from "zod";

const ChatMessageSchema = z.object({
  role: z.enum(["user", "assistant", "system"]),
  content: z.string(),
});

const BodySchema = z.object({
  messages: z.array(ChatMessageSchema),
  // Client-side memory summary (optional). We keep this string to preserve context.
  memory: z.string().optional(),
});

function buildReply(lastUser: string, memory: string | undefined) {
  const text = lastUser.toLowerCase();

  const hasInventory =
    /\binventory\b|\bstock\b|\breorder\b|\breorder point\b|warehouse|sku|product|batch/.test(
      text,
    );
  const hasProfit =
    /\bprofit\b|\bmargin\b|\bsell\b|\brevenue\b|\broi\b|\bearnings\b/.test(text);
  const hasMoney =
    /\bexpense\b|\bcost\b|\bcash\b|\bincome\b|\bbalance\b|\bbudget\b/.test(text);

  const memoryLine = memory?.trim()
    ? `\n\nMemory I’m using: "${memory.trim().slice(0, 220)}"`
    : "";

  if (hasInventory) {
    const buyHold =
      hasProfit && /\bshould\b|\brecommend\b|\bbuy\b|\binvest\b/.test(text)
        ? "Buy (small, targeted) if demand is stable and your gross margin is positive; otherwise Hold/Monitor."
        : "Hold/Monitor for now, then act when demand signals and lead time align.";

    return (
      `Inventory assistant (offline demo).\n\n` +
      `Recommendation: ${buyHold}\n\n` +
      `What to do next (quick checklist):\n` +
      `1) Identify top-selling SKUs and compute days of inventory on hand (DOH).\n` +
      `2) Reorder using a buffer: (average daily demand * lead time) + safety stock.\n` +
      `3) Pause restocks on SKUs with declining demand or rising return rate.\n` +
      `4) Focus on profitable inventory: prioritize products with the best (margin - holding cost).\n\n` +
      `To tailor it: which product/SKU, what’s your lead time, and do you track current stock + reorder quantities?` +
      memoryLine
    );
  }

  if (hasProfit || hasMoney) {
    return (
      `Business insights assistant (offline demo).\n\n` +
      `Based on your question, I’d focus on profitability levers:\n` +
      `- Improve gross margin (pricing, supplier cost, discount policy)\n` +
      `- Reduce cash tied in slow-moving inventory\n` +
      `- Increase revenue per unit via demand forecasting and promotions\n\n` +
      `If you tell me your current margin % and top 3 expense categories, I can suggest a “buy/hold” style inventory plan.` +
      memoryLine
    );
  }

  return (
    `Hi! I can help with inventory, pricing, and “buy vs hold/monitor” planning.\n\n` +
    `Try asking:\n` +
    `- “How should I manage inventory for Product A?”\n` +
    `- “Should I buy more stock given lead time is 10 days?”\n` +
    `- “How does news impact our business?”\n\n` +
    `What product are you focused on (name/SKU)?` +
    memoryLine
  );
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid request" }, { status: 400 });
  }

  const { messages, memory } = parsed.data;
  const lastUser = [...messages].reverse().find((m) => m.role === "user")?.content;
  if (!lastUser) {
    return Response.json({ reply: "Ask me a question to get started." });
  }

  const reply = buildReply(lastUser, memory);
  return Response.json({ reply });
}

