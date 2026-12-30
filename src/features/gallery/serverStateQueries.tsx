import { QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createServerStateQueryClient } from "@/features/gallery/serverStateQueryClient";

const ServerStateProviderContext = createContext(false);

export function ServerStateProvider({ children }: { children: ReactNode }) {
  const [queryClient] = useState(() => createServerStateQueryClient());

  return (
    <ServerStateProviderContext.Provider value>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ServerStateProviderContext.Provider>
  );
}

export function EnsureServerStateProvider({ children }: { children: ReactNode }) {
  const hasProvider = useContext(ServerStateProviderContext);
  return hasProvider ? <>{children}</> : <ServerStateProvider>{children}</ServerStateProvider>;
}
