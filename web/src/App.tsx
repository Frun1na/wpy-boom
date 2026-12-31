import { useState } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { LoaderCircle } from 'lucide-react'
import { Toaster } from 'sonner'
import { FloatingNav } from '@/components/Layout'
import { api, ApiError } from '@/lib/api'
import { useTheme } from '@/lib/theme'
import { ExplorePage } from '@/pages/ExplorePage'
import { FavoritesPage } from '@/pages/FavoritesPage'
import { HistoryPage } from '@/pages/HistoryPage'
import { LoginGatePage } from '@/pages/LoginGatePage'
import { PostDetailPage } from '@/pages/PostDetailPage'
import { SettingsPage } from '@/pages/SettingsPage'

export function App() {
  const { theme, setTheme } = useTheme()
  const queryClient = useQueryClient()
  const [gateUnlocked, setGateUnlocked] = useState(false)

  const authConfigQuery = useQuery({
    queryKey: ['auth-config'],
    queryFn: api.getAuthConfig,
    staleTime: 60_000,
  })

  const probeAccountQuery = useQuery({
    queryKey: ['account-gate-probe'],
    queryFn: api.getAccount,
    enabled: authConfigQuery.data?.enabled === true && !gateUnlocked,
    retry: false,
  })

  const needsGate =
    authConfigQuery.data?.enabled === true &&
    !gateUnlocked &&
    probeAccountQuery.error instanceof ApiError &&
    probeAccountQuery.error.code === 'ACCESS_GATE_REQUIRED'

  if (
    authConfigQuery.isLoading ||
    (authConfigQuery.data?.enabled && !gateUnlocked && probeAccountQuery.isLoading)
  ) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background">
        <LoaderCircle className="size-6 animate-spin text-muted-foreground" />
      </main>
    )
  }

  if (needsGate) {
    return (
      <>
        <LoginGatePage
          onUnlocked={() => {
            setGateUnlocked(true)
            queryClient.invalidateQueries()
          }}
        />
        <Toaster position="top-center" richColors />
      </>
    )
  }

  return (
    <BrowserRouter>
      <div className="relative min-h-dvh bg-background text-foreground">
        <FloatingNav />
        <Routes>
          <Route path="/" element={<ExplorePage />} />
          <Route path="/explore" element={<ExplorePage />} />
          <Route path="/post/:id" element={<PostDetailPage />} />
          <Route path="/favorites" element={<FavoritesPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route
            path="/settings"
            element={<SettingsPage theme={theme} onThemeChange={setTheme} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <Toaster position="top-center" richColors />
      </div>
    </BrowserRouter>
  )
}

export default App
