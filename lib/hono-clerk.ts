import { clerkMiddleware, getAuth } from "@hono/clerk-auth";
import type { Context } from "hono";

import { isClerkConfigured } from "@/lib/clerk-config";
import { useDummyDb } from "@/lib/use-dummy-db";

const noopMiddleware = async (c: Context, next: () => Promise<void>) => {
  await next();
};

const dummyMode = useDummyDb();

// In dummy mode we want the dashboard to work without login, so we disable
// Clerk enforcement and use a stable dev user id instead.
export const authMiddleware =
  !dummyMode && isClerkConfigured() ? clerkMiddleware() : noopMiddleware;

/**
 * When Clerk is not configured (local dev), returns a stable dev user id so
 * API routes still run. Set DEV_CLERK_USER_ID to match seeded data if needed.
 */
export function getAuthUserId(c: Context): string | null {
  if (dummyMode) {
    return process.env.DEV_CLERK_USER_ID ?? "user_dev_localonly";
  }
  if (!isClerkConfigured()) {
    return process.env.DEV_CLERK_USER_ID ?? "user_dev_localonly";
  }
  const auth = getAuth(c);
  return auth?.userId ?? null;
}
