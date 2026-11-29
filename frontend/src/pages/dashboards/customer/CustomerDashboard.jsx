import { useState, useEffect } from 'react'
import { Routes, Route, useLocation } from 'react-router-dom'
import { LayoutDashboard, ClipboardList, MessageSquare, UserCircle } from 'lucide-react'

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
          backTo={onProfile ? '/customer/dashboard' : null} />
        <main className="flex-1 overflow-y-auto custom-scroll">
          <div className="cx-page max-w-6xl mx-auto p-4 sm:p-6 lg:p-8">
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
    </div>
  )
}