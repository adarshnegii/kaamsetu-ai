import { Route, Routes } from 'react-router-dom'
import { VoiceDock } from './components/VoiceDock'
import { AppShell } from './components/shell'
import { CustomerHome } from './pages/CustomerHome'
import { EarningsPage } from './pages/EarningsPage'
import { JobDetailPage } from './pages/JobDetailPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { OnboardingPage } from './pages/OnboardingPage'
import { PublicProfilePage } from './pages/PublicProfilePage'
import { RoleHome } from './pages/RoleHome'

export function App() {
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<RoleHome />} />
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="/earnings" element={<EarningsPage />} />
        <Route path="/jobs/new" element={<CustomerHome />} />
        <Route path="/jobs/:jobId" element={<JobDetailPage />} />
        <Route path="/workers/:workerId" element={<PublicProfilePage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <VoiceDock />
    </AppShell>
  )
}
