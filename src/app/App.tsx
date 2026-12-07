import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { AuthProvider } from '../auth/AuthProvider'
import { DialogProvider } from '../components/dialog'
import { envResult } from '../lib/env'
import { queryClient } from '../lib/queryClient'
import { ConfigErrorPage } from '../pages/ConfigErrorPage'
import { router } from './router'
import { AppErrorBoundary } from '../components/ErrorBoundary'
import { CustomCursor } from '../components/CustomCursor'

export function App() {
  if (!envResult.ok) return <ConfigErrorPage problems={envResult.problems} />
  return (
    <AppErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <DialogProvider>
          <RouterProvider router={router} />
          <CustomCursor />
        </DialogProvider>
      </AuthProvider>
    </QueryClientProvider>
    </AppErrorBoundary>
  )
}
