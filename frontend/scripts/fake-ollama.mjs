import { once } from "node:events";
import { createServer } from "node:http";
import { setTimeout } from "node:timers/promises";

export async function startFakeOllama() {
  const server = createServer(async (request, response) => {
    if (request.url === "/api/tags") {
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({
        models: [{ name: "test-guided:1.5b", capabilities: ["tools"], details: { parameter_size: "1.5B" } }],
      }));
      return;
    }
    if (request.url !== "/api/chat" || request.method !== "POST") {
      response.writeHead(404).end();
      return;
    }
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks));
    if (body.tools) {
      response.writeHead(400).end();
      return;
    }
    response.writeHead(200, { "Content-Type": "application/x-ndjson" });
    const write = (content) => response.write(JSON.stringify({ message: { content }, done: false }) + "\n");
    if (body.format?.properties?.payee) {
      write(JSON.stringify({ payee: "Edge Cafe", direction: "paid" }));
    } else {
      write("I checked your ");
      await setTimeout(300);
      write("forecast. One figure is ₹9,87,654.32.");
    }
    response.end(JSON.stringify({ done: true, done_reason: "stop" }) + "\n");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { server, url: `http://127.0.0.1:${server.address().port}` };
}
