/** True when Clerk env vars are set (works on server and client for NEXT_PUBLIC_*). */
export function isClerkConfigured(): boolean {
  const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  return typeof pk === "string" && pk.trim().length > 0;
}
