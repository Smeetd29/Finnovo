"use client";

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { useState } from "react";
import { Toaster } from "sonner";

import { ApiError } from "@/lib/api";
import type { Session } from "@/lib/hooks";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(() => {
    // A 401 anywhere means the session ended; the app shell then shows sign-in.
    const onError = (error: Error) => {
      if (error instanceof ApiError && error.status === 401) {
        client.setQueryData<Session>(["session"], (s) => ({
          demo_enabled: s?.demo_enabled ?? false,
          user: null,
        }));
      }
    };
    const client: QueryClient = new QueryClient({
      queryCache: new QueryCache({ onError }),
      mutationCache: new MutationCache({ onError }),
      defaultOptions: {
        queries: {
          staleTime: 60_000,
          retry: (count, error) =>
            count < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
        },
      },
    });
    return client;
  });

  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
      <Toaster
        position="bottom-center"
        toastOptions={{
          classNames: {
            toast: "!bg-popover !text-popover-foreground !border-border !shadow-lg",
            description: "!text-muted-foreground",
          },
        }}
      />
    </ThemeProvider>
  );
}
