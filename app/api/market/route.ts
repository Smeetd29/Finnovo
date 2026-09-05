import app from "@/lib/market-app";

export async function GET(request: Request) {
  return app.fetch(request);
}
