import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react-native";
import { type ReactElement } from "react";
import { PrivacyProvider } from "../../src/state/privacy";
import { setStored } from "../../src/shared/storage";

export const INVESTMENTS_NOW = new Date(2026, 10, 15, 12, 0, 0);

export function createInvestmentsQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
      mutations: { retry: false },
    },
  });
}

export async function renderInvestments(
  ui: ReactElement,
  options: { client?: QueryClient; hidden?: boolean } = {}
): Promise<ReturnType<typeof render>> {
  await setStored("hide_values", String(options.hidden ?? false));
  const client = options.client ?? createInvestmentsQueryClient();
  return render(
    <QueryClientProvider client={client}>
      <PrivacyProvider>{ui}</PrivacyProvider>
    </QueryClientProvider>
  );
}
