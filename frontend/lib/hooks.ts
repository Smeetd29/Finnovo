"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useMemo } from "react";
import { toast } from "sonner";

import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";

export type Session = { user: User | null; demo_enabled: boolean };

export function useSession() {
  return useQuery({
    queryKey: ["session"],
    queryFn: () => api.get<Session>("auth/session"),
    staleTime: Infinity,
  });
}

/** Any GET endpoint. The path is the cache key, so equal requests are shared. */
export function useApi<T>(path: string, options: { enabled?: boolean; staleTime?: number } = {}) {
  return useQuery({
    queryKey: ["api", path],
    queryFn: () => api.get<T>(path),
    placeholderData: keepPreviousData,
    ...options,
  });
}

/** After any change every report may differ, so refresh everything on screen. */
export function useRefresh() {
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: ["api"] });
}

/** Run a change, refresh, and report failure in a toast unless a form shows it. */
export function useChange<In, Out = unknown>(
  run: (input: In) => Promise<Out>,
  options: { success?: string | ((out: Out) => string); onDone?: (out: Out) => void; quiet?: boolean; refresh?: boolean } = {},
) {
  const refresh = useRefresh();
  return useMutation<Out, ApiError, In>({
    mutationFn: run,
    onSuccess: async (out) => {
      if (options.refresh !== false) await refresh();
      const { success } = options;
      if (success) toast.success(typeof success === "function" ? success(out) : success);
      options.onDone?.(out);
    },
    onError: (error) => {
      if (!options.quiet) toast.error(error.message);
    },
  });
}

/** Currency formatting in the user's own currency. */
export function useMoney() {
  const currency = useSession().data?.user?.currency ?? "INR";
  return useMemo(() => {
    const make = (extra: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", {
        style: "currency",
        currency,
        ...extra,
      });
    const exact = make({});
    const whole = make({ maximumFractionDigits: 0 });
    const compact = make({ notation: "compact", maximumFractionDigits: 1 });
    return {
      /** ₹1,23,456.50 */
      exact: (n: number) => exact.format(n),
      /** ₹1,23,457 */
      whole: (n: number) => whole.format(n),
      /** ₹1.2L, for axes */
      compact: (n: number) => compact.format(n),
      /** +₹20.00 / −₹20.00 */
      signed: (n: number) => `${n > 0 ? "+" : n < 0 ? "−" : ""}${exact.format(Math.abs(n))}`,
      symbol: exact.formatToParts(0).find((p) => p.type === "currency")?.value ?? currency,
    };
  }, [currency]);
}
