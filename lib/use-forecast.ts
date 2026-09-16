"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import type { Forecast, Lever } from "@/lib/types";

export function useForecast(days: number, levers: Lever[] = []) {
  return useQuery({
    queryKey: ["api", "forecast", days, levers],
    queryFn: () => api.post<Forecast>("forecast", { days, levers }),
    placeholderData: keepPreviousData,
  });
}
