import { QueryClient } from '@tanstack/react-query'

/** One cache for the app; AuthProvider clears it when the signed-in person changes. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 15_000,
      refetchOnWindowFocus: true,
      // retry only transient failures; business-rule errors are definitive
      retry: (count, err) => count < 1 && (err as { retryable?: boolean }).retryable === true,
    },
    mutations: { retry: false },
  },
})
