import { useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { env } from './config/env'
import { startSyncLoop } from './sync/syncClient'
import { Layout } from './ui/components/Layout'
import { DataQualityPage } from './ui/pages/DataQualityPage'
import { EnvErrorPage } from './ui/pages/EnvErrorPage'
import { MembersPage } from './ui/pages/MembersPage'
import { OverviewPage } from './ui/pages/OverviewPage'
import { SettingsPage } from './ui/pages/SettingsPage'
import { SprintPage } from './ui/pages/SprintPage'
import { SyncStatusPage } from './ui/pages/SyncStatusPage'
import { requestPersistence } from './ui/storage'

export default function App() {
  useEffect(() => {
    if (!env.ok) return
    void requestPersistence()
    startSyncLoop()
  }, [])

  if (!env.ok) return <EnvErrorPage issues={env.issues} />

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<OverviewPage />} />
        <Route path="sprint" element={<SprintPage />} />
        <Route path="kontribusi" element={<MembersPage />} />
        <Route path="perlu-dilengkapi" element={<DataQualityPage />} />
        <Route path="sync" element={<SyncStatusPage />} />
        <Route path="pengaturan" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
