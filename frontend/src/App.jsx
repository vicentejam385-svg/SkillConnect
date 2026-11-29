import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import SuperAdminDashboard from './pages/dashboards/superadmin/SuperAdminDashboard'
import AdminDashboard from './pages/dashboards/admin/AdminDashboard'
import WorkerDashboard from './pages/dashboards/worker/WorkerDashboard'
import CustomerDashboard from './pages/dashboards/customer/CustomerDashboard'
import ForgotPasswordPage from './pages/ForgotPasswordPage'
import InquiryResponse from './pages/InquiryResponse'
import NotFoundPage from './pages/NotFoundPage'
import AccessDeniedPage from './pages/AccessDeniedPage'

function Loading() {
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center">
      <div className="w-9 h-9 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin" aria-label="Loading" />
    </div>
  )
}

// Worker and customer pages: not signed in → login; wrong role → own dashboard
function ProtectedRoute({ children, allowedRoles }) {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  if (!user) return <Navigate to="/login" replace />
  if (allowedRoles && !allowedRoles.includes(user.loginRole)) {
    return <Navigate to="/dashboard" replace />
  }
  return children
}

// Staff areas (/admin, /superadmin):
//   - the right role                         → the page
//   - the other staff role (Admin ↔ Super Admin) → 403 Access denied
//   - not signed in, worker or customer        → 404 Not found (so the page looks like it doesn't exist)
const STAFF_ROLES = ['admin', 'super_admin']
function StaffRoute({ children, role }) {
  const { user, loading } = useAuth()
  if (loading) return <Loading />
  if (user?.loginRole === role) return children
  if (STAFF_ROLES.includes(user?.loginRole)) return <AccessDeniedPage />
  return <NotFoundPage />
}

function RoleRouter() {
  const { user } = useAuth()
  if (!user) return <Navigate to="/login" replace />
  if (user.loginRole === 'super_admin') return <Navigate to="/superadmin/dashboard" replace />
  if (user.loginRole === 'admin') return <Navigate to="/admin/dashboard" replace />
  if (user.loginRole === 'worker') return <Navigate to="/worker/dashboard" replace />
  if (user.loginRole === 'client') return <Navigate to="/customer/dashboard" replace />
  return <Navigate to="/login" replace />
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          {/* Public: opened from the "We received your inquiry" email (no login) */}
          <Route path="/inquiry-response" element={<InquiryResponse />} />
          <Route path="/dashboard" element={<ProtectedRoute><RoleRouter /></ProtectedRoute>} />
          <Route path="/superadmin/*" element={
            <StaffRoute role="super_admin">
              <SuperAdminDashboard />
            </StaffRoute>
          } />
          <Route path="/admin/*" element={
            <StaffRoute role="admin">
              <AdminDashboard />
            </StaffRoute>
          } />
          <Route path="/worker/*" element={
            <ProtectedRoute allowedRoles={['worker']}>
              <WorkerDashboard />
            </ProtectedRoute>
          } />
          <Route path="/customer/*" element={
            <ProtectedRoute allowedRoles={['client']}>
              <CustomerDashboard />
            </ProtectedRoute>
          } />
          {/* Any other address: a clean 404 page */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}