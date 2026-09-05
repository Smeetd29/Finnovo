/** No real Postgres — use in-memory demo data (persists until server restart). */
export function useDummyDb(): boolean {
  return !process.env.DATABASE_URL?.trim();
}
