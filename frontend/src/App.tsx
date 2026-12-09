import { lazy } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router'
import { AuthProvider } from './auth/AuthProvider'
import { RequireAuth } from './auth/RequireAuth'
import { Layout } from './components/Layout'
import { LoginPage } from './pages/LoginPage'

const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const CostsPage = lazy(() => import('./pages/CostsPage'))
const AccountsPage = lazy(() => import('./pages/AccountsPage'))
const InventoryPage = lazy(() => import('./pages/InventoryPage'))
const ReconciliationPage = lazy(() => import('./pages/ReconciliationPage'))
const SimulatorPage = lazy(() => import('./pages/simulator/SimulatorPage'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<RequireAuth />}>
            <Route element={<Layout />}>
              <Route index element={<DashboardPage />} />
              <Route path="costs" element={<CostsPage />} />
              <Route path="accounts" element={<AccountsPage />} />
              <Route path="inventory" element={<InventoryPage />} />
              <Route path="reconciliation" element={<ReconciliationPage />} />
              <Route path="simulator" element={<SimulatorPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
