import { useState, useEffect } from 'react'
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom'
import { LayoutDashboard, ClipboardList, MessageSquare, UserCircle, ShieldCheck, KeyRound, CheckCircle2, ArrowRight, Lock } from 'lucide-react'
import { apiGet } from '../../../utils/api'

import { Sidebar, TopBar }   from '../admin/AdminNavbar'   // same sidebar + top bar as Admin / Super Admin
import CustomerHome          from './CustomerHome'
import CustomerJobOrdersPage from './CustomerJobOrders'
import CustomerInquiriesPage from './CustomerInquiries'
import CustomerProfilePage   from './CustomerProfile'
import { cxStyles }          from './CustomerUI'

// Customer menu (profile is reached from the account menu, so it is hidden in the sidebar)
const CUSTOMER_NAV = [
  { type: 'section', label: 'Menu' },
  { path: '/customer/dashboard',  label: 'Dashboard',     icon: LayoutDashboard },
  { path: '/customer/job-orders', label: 'My job orders', icon: ClipboardList },
  { path: '/customer/inquiries',  label: 'My inquiries',  icon: MessageSquare },
  { path: '/customer/profile',    label: 'My profile',    icon: UserCircle, hidden: true },
]

const scrollbarStyle = `
  .custom-scroll::-webkit-scrollbar { width: 6px; height: 6px; }
  .custom-scroll::-webkit-scrollbar-track { background: transparent; }
  .custom-scroll::-webkit-scrollbar-thumb { background: #d1fae5; border-radius: 999px; }
  .custom-scroll::-webkit-scrollbar-thumb:hover { background: #6ee7b7; }
`

// ── Main Layout ────────────────────────────────────────────────
export default function CustomerDashboard() {
  const [collapsed,  setCollapsed]  = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()
  useEffect(() => { setMobileOpen(false) }, [location.pathname])
  const onProfile = location.pathname.startsWith('/customer/profile')
  const navigate  = useNavigate()

  // First sign-in: the customer must change the password that was emailed to them
  const [setup, setSetup] = useState(null)   // { pending, steps, just_finished }
  useEffect(() => {
    let alive = true
    const check = async () => {
      try {
        const res = await apiGet('/api/workers/setup-status.php')
        if (!alive || res?.success === false) return
        setSetup(prev => (res.pending || res.just_finished) ? res : (prev?.just_finished ? prev : res))
      } catch { /* keep the last status */ }
    }
    check()
    window.addEventListener('sc-setup-changed', check)
    return () => { alive = false; window.removeEventListener('sc-setup-changed', check) }
  }, [])
  const locked = !!setup?.pending
  const goChangePassword = () => navigate('/customer/profile', { state: { tab: 'security', t: Date.now() } })

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden" style={{ fontFamily: "'Inter', sans-serif" }}>
      <style>{cxStyles + scrollbarStyle}</style>
      {/* My profile: no sidebar, just "← Back" in the top bar */}
      {!onProfile && <Sidebar items={CUSTOMER_NAV} collapsed={collapsed} onToggle={() => setCollapsed(p => !p)}
        mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <TopBar items={CUSTOMER_NAV} rootLabel="SkillConnect" onMenuToggle={() => setMobileOpen(p => !p)}
          userMenu={{ roleLabel: 'Customer', profilePath: '/customer/profile', hideSwitch: true }}
          bellEndpoint="/api/notifications/customer.php"
          backTo={onProfile && !locked ? '/customer/dashboard' : null} />
        <main className="flex-1 overflow-y-auto custom-scroll">
          <div className="cx-page max-w-6xl mx-auto p-4 sm:p-6 lg:p-8">
            {onProfile && locked && (
              <div className="mb-6 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                <Lock size={18} className="text-amber-600 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-slate-900">Change your password to continue</p>
                  <p className="text-xs text-slate-600">Open <span className="font-medium">Password &amp; security</span>, enter the password from your email, then choose a new one.</p>
                </div>
                <button onClick={goChangePassword}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">
                  <KeyRound size={15} /> Change password
                </button>
              </div>
            )}
            {onProfile && setup?.just_finished && (
              <div className="mb-6 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <CheckCircle2 size={22} className="text-emerald-600 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-emerald-900">Your account is ready</p>
                  <p className="text-xs text-emerald-800">You can now see your job orders and inquiries.</p>
                </div>
                <button onClick={() => navigate('/customer/dashboard')}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">
                  Go to dashboard <ArrowRight size={15} />
                </button>
              </div>
            )}
            <Routes>
              <Route path="dashboard"  element={<CustomerHome />}          />
              <Route path="job-orders" element={<CustomerJobOrdersPage />} />
              <Route path="inquiries"  element={<CustomerInquiriesPage />} />
              <Route path="profile"    element={<CustomerProfilePage />}   />
              <Route path="*"          element={<CustomerHome />}          />
            </Routes>
          </div>
        </main>
      </div>

      {/* First sign-in: every page except My profile is covered until the password is changed */}
      {locked && !onProfile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog" aria-modal="true" aria-labelledby="cx-setup-title">
          <div className="relative w-full max-w-sm bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-500" />
            <div className="p-6 text-center">
              <div className="w-12 h-12 bg-emerald-50 flex items-center justify-center mx-auto mb-4 rounded-full">
                <ShieldCheck size={22} className="text-emerald-600" />
              </div>
              <h3 id="cx-setup-title" className="font-bold text-lg text-slate-800 mb-2">Welcome! Please change your password</h3>
              <p className="text-sm text-slate-500 mb-6 leading-relaxed">
                You signed in with the <span className="text-emerald-600 font-semibold">password we emailed you</span>.
                For your security, choose your own password before using SkillConnect.
              </p>
              <button onClick={goChangePassword} autoFocus
                className="w-full px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2">
                <KeyRound size={14} /> Change password
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}