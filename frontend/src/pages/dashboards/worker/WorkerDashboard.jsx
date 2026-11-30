import { useState, useEffect } from 'react'
import { Routes, Route, Navigate, useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { AdminRoutes } from '../admin/AdminDashboard'
import { Sidebar, TopBar } from '../admin/AdminNavbar'
import { useAuth } from '../../../context/AuthContext'
import {
  ClipboardList, Calendar, User, ShieldCheck, LayoutDashboard, Inbox,
  Briefcase, CalendarClock, Contact, HardHat, BadgeCheck, Settings, Mail,
  KeyRound, MapPin, CheckCircle2, ArrowRight, Lock,
} from 'lucide-react'
import { apiGet } from '../../../utils/api'

// Admin pages that become a second tab of a worker page
import AdminHome     from '../admin/AdminHome'
import JobOrdersPage from '../admin/JobOrdersPage'
import SchedulesPage from '../admin/SchedulesPage'

import WorkerHome from './WorkerHome'
import MyJobOrders from './MyJobOrders'
import MySchedules from './MySchedules'
import MyProfile from './MyProfile'
import WorkerInbox from './WorkerInbox'

const NAV_ITEMS = [
  { type: 'section', label: 'My Work' },
  { path: '/worker/dashboard',  label: 'Dashboard',    icon: LayoutDashboard },
  { path: '/worker/job-orders', label: 'Job Orders',   icon: ClipboardList   },
  { path: '/worker/schedules',  label: 'Schedule',     icon: Calendar        },
  // Inbox is not in the menu: it opens from the bell ("View all in Inbox")
  { path: '/worker/inbox',      label: 'Inbox',        icon: Inbox, hidden: true },
  { path: '/worker/profile',    label: 'My profile',   icon: User, hidden: true },
]

// Bell lists: a worker sees their own updates; a worker with admin access also sees the admin ones
const WORKER_BELL = '/api/notifications/worker.php'
const MERGED_BELL = ['/api/notifications/list.php', '/api/notifications/worker.php']

// Worker with admin access: one menu. Pages that exist on both sides
// (Dashboard, Job Orders, Schedule) are one page with two tabs.
const MERGED_NAV_ITEMS = [
  { type: 'section', label: 'Workspace' },
  { path: '/worker/dashboard',       label: 'Dashboard',     icon: LayoutDashboard },
  { path: '/worker/admin/inquiries', label: 'Inquiries',     icon: Inbox           },
  { path: '/worker/job-orders',      label: 'Job Orders',    icon: Briefcase       },
  { path: '/worker/schedules',       label: 'Schedule',      icon: CalendarClock   },
  { path: '/worker/inbox',           label: 'Inbox',         icon: Mail, hidden: true }, // opens from the bell
  { type: 'section', label: 'People' },
  { path: '/worker/admin/contacts',  label: 'Contacts',      icon: Contact         },
  { path: '/worker/admin/workers',   label: 'Workers',       icon: HardHat         },
  { path: '/worker/admin/licenses',  label: 'Licenses',      icon: BadgeCheck      },
  { type: 'section', label: 'System' },
  { path: '/worker/admin/config',    label: 'Configuration', icon: Settings        },
  { path: '/worker/profile',         label: 'My profile',    icon: User, hidden: true },
]

const INBOX_POLL_MS = 60000

const scrollbarStyle = `
  .custom-scroll::-webkit-scrollbar { width: 6px; }
  .custom-scroll::-webkit-scrollbar-track { background: transparent; }
  .custom-scroll::-webkit-scrollbar-thumb { background: #d1fae5; border-radius: 999px; }
  .custom-scroll::-webkit-scrollbar-thumb:hover { background: #6ee7b7; }
`

// ── Sidebar layout (same as Admin / Super Admin) ───────────────
function WorkerAdminLayout({ items, children, roleLabel = 'Worker · Admin', bell = MERGED_BELL, setup }) {
  const [collapsed,  setCollapsed]  = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const location = useLocation()
  useEffect(() => { setMobileOpen(false) }, [location.pathname])
  const onProfile = location.pathname.startsWith('/worker/profile')
  const locked    = !!setup?.pending   // first-time setup not finished yet: no way back to the dashboard

  return (
    <div className="flex h-screen bg-gray-50 overflow-hidden" style={{ fontFamily: "'Inter', sans-serif" }}>
      <style>{scrollbarStyle}</style>
      {/* My profile: no sidebar, just "← Back" in the top bar */}
      {!onProfile && <Sidebar items={items} collapsed={collapsed} onToggle={() => setCollapsed(p => !p)}
        mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <TopBar items={items} rootLabel="SkillConnect" onMenuToggle={() => setMobileOpen(p => !p)}
          userMenu={{ roleLabel, profilePath: '/worker/profile', hideSwitch: true }} bellEndpoint={bell}
          backTo={onProfile && !locked ? '/worker/dashboard' : null} />
        <main className="flex-1 overflow-y-auto custom-scroll p-4 lg:p-6">
          {onProfile && (locked || setup?.just_finished) && <SetupChecklist setup={setup} />}
          {children}
        </main>
      </div>
    </div>
  )
}

// ── One page, two tabs (My … / All …). The tab is kept in the link (?view=all) ──
function TabbedPage({ tabs }) {
  const [params, setParams] = useSearchParams()
  const current = tabs.find(t => t.key === params.get('view')) || tabs[0]
  const pick = key => setParams(key === tabs[0].key ? {} : { view: key }, { replace: true })

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="View" className="inline-flex p-1 rounded-lg bg-slate-100">
        {tabs.map(t => {
          const on = t.key === current.key
          return (
            <button key={t.key} type="button" role="tab" aria-selected={on} onClick={() => pick(t.key)}
              className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-md text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500
                ${on ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
              <t.icon size={15} strokeWidth={1.75} className={on ? 'text-emerald-600' : 'text-slate-400'} />
              {t.label}
            </button>
          )
        })}
      </div>
      <div key={current.key}>{current.element}</div>
    </div>
  )
}

// Old admin links (e.g. "Open in Job orders") land on the right tab and keep their highlight info
function ToTab({ to }) {
  const location = useLocation()
  return <Navigate to={to} replace state={location.state} />
}

// ── First-time setup ───────────────────────────────────────────
// A new worker must change the default password, add an address and upload a license.
// Until then every page except My profile is blocked and there is no Back button.
const SETUP_STEPS = [
  { key: 'password', label: 'Change your password', hint: 'Replace the default password',         icon: KeyRound,   tab: 'password' },
  { key: 'address',  label: 'Add your address',     hint: 'Edit your personal information',       icon: MapPin,     tab: 'info'     },
  { key: 'license',  label: 'Upload your license',  hint: 'At least one license or certificate',  icon: BadgeCheck, tab: 'licenses' },
]

function SetupRequiredModal({ onGoToProfile }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      role="dialog" aria-modal="true" aria-labelledby="setup-title">
      <div className="relative w-full max-w-sm bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-emerald-500" />
        <div className="p-6 text-center">
          <div className="w-12 h-12 bg-emerald-50 flex items-center justify-center mx-auto mb-4 rounded-full">
            <ShieldCheck size={22} className="text-emerald-600" />
          </div>
          <h3 id="setup-title" className="font-bold text-lg text-slate-800 mb-2">Welcome! Finish setting up your account</h3>
          <p className="text-sm text-slate-500 mb-6 leading-relaxed">
            Your account is using a <span className="text-emerald-600 font-semibold">default password</span>.
            Change your password, add your address and upload your license before you can use SkillConnect.
          </p>
          <button onClick={onGoToProfile} autoFocus
            className="w-full px-4 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2">
            <User size={14} /> Start setup
          </button>
        </div>
      </div>
    </div>
  )
}

function SetupChecklist({ setup }) {
  const navigate = useNavigate()
  const steps    = setup?.steps || {}
  const done     = SETUP_STEPS.filter(s => steps[s.key]).length

  if (setup?.just_finished) {
    return (
      <div className="mb-6 flex flex-col sm:flex-row sm:items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
        <CheckCircle2 size={22} className="text-emerald-600 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-emerald-900">Your account is ready</p>
          <p className="text-xs text-emerald-800">You can now use your dashboard, job orders and schedule.</p>
        </div>
        <button onClick={() => navigate('/worker/dashboard')}
          className="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold">
          Go to dashboard <ArrowRight size={15} />
        </button>
      </div>
    )
  }

  return (
    <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50/60 p-4 sm:p-5">
      <div className="flex items-start gap-3 mb-4">
        <Lock size={18} className="text-amber-600 mt-0.5 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-slate-900">Finish your account setup ({done} of {SETUP_STEPS.length})</p>
          <p className="text-xs text-slate-600">The rest of SkillConnect opens once all steps are done.</p>
        </div>
      </div>
      <ol className="grid gap-2 sm:grid-cols-3">
        {SETUP_STEPS.map((s, i) => {
          const ok = !!steps[s.key]
          return (
            <li key={s.key}>
              <button type="button" disabled={ok}
                onClick={() => navigate('/worker/profile', { state: { tab: s.tab, autoEdit: s.tab === 'info', t: Date.now() } })}
                className={`w-full h-full text-left flex items-center gap-3 rounded-lg border p-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500
                  ${ok ? 'bg-white border-emerald-200 cursor-default' : 'bg-white border-slate-200 hover:border-emerald-400'}`}>
                {ok
                  ? <CheckCircle2 size={20} className="text-emerald-600 flex-shrink-0" />
                  : <span className="w-5 h-5 rounded-full border-2 border-slate-300 text-[11px] font-semibold text-slate-500 flex items-center justify-center flex-shrink-0">{i + 1}</span>}
                <span className="min-w-0">
                  <span className={`block text-sm font-medium ${ok ? 'text-emerald-800 line-through decoration-emerald-300' : 'text-slate-800'}`}>{s.label}</span>
                  <span className="block text-xs text-slate-500">{ok ? 'Done' : s.hint}</span>
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </div>
  )
}

// ── ROOT ───────────────────────────────────────────────────────
export default function WorkerDashboard() {
  const { user }         = useAuth()
  const navigate         = useNavigate()
  const [inboxCount,     setInboxCount]     = useState(0)

  // Unread Inbox messages (job offers and assignments) for the menu badge
  useEffect(() => {
    let alive = true
    const check = async () => {
      try {
        const res = await apiGet('/api/inbox/list.php', { summary: 1 })
        if (alive && res?.success !== false) setInboxCount(Number(res?.unread || 0))
      } catch { /* keep the last count */ }
    }
    check()
    const id = setInterval(check, INBOX_POLL_MS)
    const onChange = () => check()
    const onFocus  = () => { if (document.visibilityState === 'visible') check() }
    window.addEventListener('sc-inbox-changed', onChange)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      alive = false
      clearInterval(id)
      window.removeEventListener('sc-inbox-changed', onChange)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [])

  const navItems = NAV_ITEMS.map(i => (i.path === '/worker/inbox' ? { ...i, badge: inboxCount } : i))

  // First-time setup (saved in the database, so it can't be skipped on another device)
  const location = useLocation()
  const [setup, setSetup] = useState(null)   // { pending, steps, just_finished }
  useEffect(() => {
    let alive = true
    const check = async () => {
      try {
        const res = await apiGet('/api/workers/setup-status.php')
        if (!alive || res?.success === false) return
        // keep the "ready" banner on screen after the last step is done
        setSetup(prev => (res.pending || res.just_finished) ? res : (prev?.just_finished ? prev : res))
      } catch { /* keep the last status */ }
    }
    check()
    window.addEventListener('sc-setup-changed', check)
    return () => { alive = false; window.removeEventListener('sc-setup-changed', check) }
  }, [])

  const onProfile = location.pathname.startsWith('/worker/profile')
  // While setup is pending, every page except My profile is covered by the setup notice
  const onboarding = setup?.pending && !onProfile && (
    <SetupRequiredModal onGoToProfile={() => navigate('/worker/profile', { state: { tab: 'password', t: Date.now() } })} />
  )

  // ── Worker only: same sidebar as Admin / Super Admin ──
  if (!user?.has_admin_access) {
    return (
      <WorkerAdminLayout items={navItems} roleLabel="Worker" bell={WORKER_BELL} setup={setup}>
        {onboarding}
        <Routes>
          <Route path="dashboard"  element={<WorkerHome />}  />
          <Route path="job-orders" element={<MyJobOrders />} />
          <Route path="schedules"  element={<MySchedules />} />
          <Route path="inbox"      element={<WorkerInbox />} />
          <Route path="profile"    element={<MyProfile />}   />
          <Route path="*"          element={<WorkerHome />}  />
        </Routes>
      </WorkerAdminLayout>
    )
  }

  // ── Worker with admin access: one sidebar, merged pages ──
  const mergedItems = MERGED_NAV_ITEMS.map(i => (i.path === '/worker/inbox' ? { ...i, badge: inboxCount } : i))

  return (
    <WorkerAdminLayout items={mergedItems} setup={setup}>
      {onboarding}
      <Routes>
        <Route path="dashboard" element={
          <TabbedPage tabs={[
            { key: 'mine', label: 'My work',  icon: HardHat,         element: <WorkerHome /> },
            { key: 'all',  label: 'Overview', icon: LayoutDashboard, element: <AdminHome /> },
          ]} />
        } />
        <Route path="job-orders" element={
          <TabbedPage tabs={[
            { key: 'mine', label: 'My jobs',        icon: HardHat,   element: <MyJobOrders /> },
            { key: 'all',  label: 'All job orders', icon: Briefcase, element: <JobOrdersPage /> },
          ]} />
        } />
        <Route path="schedules" element={
          <TabbedPage tabs={[
            { key: 'mine', label: 'My schedule',   icon: Calendar,      element: <MySchedules /> },
            { key: 'all',  label: 'All schedules', icon: CalendarClock, element: <SchedulesPage /> },
          ]} />
        } />
        <Route path="inbox"   element={<WorkerInbox />} />
        <Route path="profile" element={<MyProfile />}   />

        {/* Admin pages that now live in a tab */}
        <Route path="admin/dashboard"  element={<ToTab to="/worker/dashboard?view=all" />} />
        <Route path="admin/job-orders" element={<ToTab to="/worker/job-orders?view=all" />} />
        <Route path="admin/scheduling" element={<ToTab to="/worker/schedules?view=all" />} />
        {/* The other admin pages (Inquiries, Contacts, Workers, Licenses, Configuration) */}
        <Route path="admin/*" element={<AdminRoutes />} />

        <Route path="*" element={<Navigate to="/worker/dashboard" replace />} />
      </Routes>
    </WorkerAdminLayout>
  )
}