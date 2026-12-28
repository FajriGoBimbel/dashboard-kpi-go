import { useEffect, useState } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { env } from './config/env'
import { useGithubSession } from './sync/session'
import { startSyncLoop } from './sync/syncClient'
import { Layout } from './ui/components/Layout'
import { ConnectPage } from './ui/pages/ConnectPage'
import { DataQualityPage } from './ui/pages/DataQualityPage'
import { DsmPage } from './ui/pages/DsmPage'
import { DsmReportPage } from './ui/pages/DsmReportPage'
import { EnvErrorPage } from './ui/pages/EnvErrorPage'
import { MembersPage } from './ui/pages/MembersPage'
import { OverviewPage } from './ui/pages/OverviewPage'
import { SettingsPage } from './ui/pages/SettingsPage'
import { SprintPage } from './ui/pages/SprintPage'
import { SyncStatusPage } from './ui/pages/SyncStatusPage'
import { requestPersistence } from './ui/storage'

export default function App() {
  const { session, refresh } = useGithubSession()
  const [offline, setOffline] = useState(false)
  const connected = session.state === 'connected'

  useEffect(() => {
    if (env.ok) void requestPersistence()
  }, [])

  // Sinkronisasi dimulai otomatis begitu sesi GitHub (gh) terdeteksi.
  useEffect(() => {
    if (env.ok && connected) startSyncLoop()
  }, [connected])

  if (!env.ok) return <EnvErrorPage issues={env.issues} />
  if (!connected && !offline) return <ConnectPage session={session} onRetry={() => void refresh()} onSkip={() => setOffline(true)} />

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<OverviewPage />} />
        <Route path="overview-non-bonus" element={<OverviewPage key="non-bonus" noBonus />} />
        <Route path="sprint" element={<SprintPage />} />
        <Route path="kontribusi" element={<MembersPage />} />
        <Route path="dsm" element={<DsmPage />} />
        <Route path="dsm/laporan" element={<DsmReportPage />} />
        <Route path="perlu-dilengkapi" element={<DataQualityPage />} />
        <Route path="sync" element={<SyncStatusPage />} />
        <Route path="pengaturan" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
