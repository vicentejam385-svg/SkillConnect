import { useState, useEffect, useCallback } from 'react'
import { createPortal } from 'react-dom'
import { Routes, Route, useLocation, useNavigate } from 'react-router-dom'
import { LayoutDashboard, ClipboardList, MessageSquare, UserCircle, ShieldCheck, KeyRound, CheckCircle2, ArrowRight, ArrowLeft, Lock, Bell, X } from 'lucide-react'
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

// ── User guide (shown once after the first password change, and from My profile → User guide) ──
const GUIDE_KEY = () => {
  try { const u = JSON.parse(localStorage.getItem('sc_user') || 'null'); return `sc_cx_guide_${u?.id ?? 'me'}` } catch { return 'sc_cx_guide_me' }
}
const guideGet = () => { try { return localStorage.getItem(GUIDE_KEY()) } catch { return null } }
const guideSet = v => { try { localStorage.setItem(GUIDE_KEY(), v) } catch { /* ignore */ } }

const GUIDE_STEPS = [
  { path: '/customer/dashboard', icon: LayoutDashboard, title: 'Your dashboard',
    intro: 'This is your home page. It shows where all your projects are at a glance.',
    points: [
      'See how many job orders you have: ongoing, completed, and waiting to start.',
      'Reminders appear here when a site visit date or finished work is waiting for your answer.',
      'Your next site visit, with its date, time, and assigned worker.',
      'Your most recent job orders and their status.',
    ] },
  { path: '/customer/job-orders', icon: ClipboardList, title: 'My job orders',
    intro: 'Every project you have with Emerald Builders is listed here.',
    points: [
      'Open a job order to see its service, schedule, assigned worker, and status.',
      'Download your contract, sign it, and upload the signed copy so we can schedule the work.',
      'Follow the progress photos the worker uploads while the work is ongoing.',
      'Confirm a proposed site visit date, or suggest another date.',
      'After a site visit, tell us if the worker really came.',
      'When the worker finishes, confirm the work or report what still needs to be done.',
      'When the job is complete, we email and text you; download the completion report from here.',
    ] },
  { path: '/customer/inquiries', icon: MessageSquare, title: 'My inquiries',
    intro: 'Your requests for our services, from the first message to the decision.',
    points: [
      'Track each inquiry: Under review, Accepted, or Closed.',
      'Send a new inquiry for another service. One inquiry is for one service only.',
      'Answer our emails: "Yes, proceed" books an ocular visit; after the visit we email your quotation.',
      'Accept the quotation, request a call if you have questions, or cancel.',
    ] },
  { path: null, icon: Bell, title: 'Notifications',
    intro: 'The bell at the top right of the page keeps you updated.',
    points: [
      'You are notified about your inquiries, site visits, and job order progress.',
      'Click a notification to open the related page.',
      'The same updates are also sent to your email.',
    ] },
  { path: '/customer/profile', icon: UserCircle, title: 'My profile',
    intro: 'Open it any time from your name at the top right, then "My profile".',
    points: [
      'Personal information: add a photo and update your contact details and address.',
      'Password & security: change your password and see your last sign-in.',
      'Use "Back" at the top to return to the menu.',
    ] },
  { path: '/customer/dashboard', icon: CheckCircle2, title: "You're all set!",
    intro: 'You can now use SkillConnect to follow your projects with Emerald Builders.',
    points: ['You can open this guide again from My profile → User guide.'] },
]

function ClientGuide({ step, onStep, onClose }) {
  const s = GUIDE_STEPS[step]
  const last = step === GUIDE_STEPS.length - 1
  const Icon = s.icon
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return createPortal(
    <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 sm:p-6 bg-slate-900/20 backdrop-blur-[1px]"
      role="dialog" aria-modal="true" aria-labelledby="cx-guide-title">
      <div className="relative w-full max-w-md bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-1 bg-slate-100">
          <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${((step + 1) / GUIDE_STEPS.length) * 100}%` }} />
        </div>
        <div className="p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
              <Icon size={22} strokeWidth={1.75} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">User guide · {step + 1} of {GUIDE_STEPS.length}</p>
              <h3 id="cx-guide-title" className="text-lg font-semibold text-slate-900 leading-snug">{s.title}</h3>
            </div>
            <button onClick={onClose} aria-label="Close the guide" className="p-1.5 -m-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100">
              <X size={18} />
            </button>
          </div>
          <p className="mt-3 text-sm text-slate-600 leading-relaxed">{s.intro}</p>
          <ul className="mt-3 space-y-2">
            {s.points.map(p => (
              <li key={p} className="flex gap-2 text-sm text-slate-700 leading-relaxed">
                <CheckCircle2 size={16} className="text-emerald-500 flex-shrink-0 mt-0.5" />{p}
              </li>
            ))}
          </ul>
          <div className="mt-5 flex items-center gap-2">
            <div className="flex gap-1.5 mr-auto" aria-hidden="true">
              {GUIDE_STEPS.map((_, i) => (
                <span key={i} className={`h-1.5 rounded-full transition-all ${i === step ? 'w-5 bg-emerald-500' : 'w-1.5 bg-slate-200'}`} />
              ))}
            </div>
            {step > 0 && (
              <button onClick={() => onStep(step - 1)}
                className="h-9 px-3 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1">
                <ArrowLeft size={15} /> Back
              </button>
            )}
            <button onClick={() => (last ? onClose() : onStep(step + 1))} autoFocus
              className="h-9 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-1.5">
              {last ? 'Finish' : step === 0 ? "Let's go" : 'Next'} {!last && <ArrowRight size={15} />}
            </button>
          </div>
          {!last && <button onClick={onClose} className="mt-3 w-full text-center text-xs text-slate-500 hover:text-slate-700">Skip the guide</button>}
        </div>
      </div>
    </div>
  , document.body)
}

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
        if (res.just_finished && guideGet() !== 'done') guideSet('pending')   // password changed: show the guide next
        setSetup(prev => (res.pending || res.just_finished) ? res : (prev?.just_finished ? prev : res))
      } catch { /* keep the last status */ }
    }
    check()
    window.addEventListener('sc-setup-changed', check)
    return () => { alive = false; window.removeEventListener('sc-setup-changed', check) }
  }, [])
  const locked = !!setup?.pending
  const goChangePassword = () => navigate('/customer/profile', { state: { tab: 'security', t: Date.now() } })

  // User guide: opens when the customer leaves My profile after setting their password (Go to dashboard / Back)
  const [guideOpen, setGuideOpen] = useState(false)
  const [guideStep, setGuideStep] = useState(0)
  useEffect(() => {
    if (!locked && !onProfile && !guideOpen && guideGet() === 'pending') { setGuideStep(0); setGuideOpen(true) }
  }, [location.pathname, locked, onProfile, guideOpen])
  useEffect(() => {   // "User guide" button in My profile
    const open = () => { setGuideStep(0); setGuideOpen(true); navigate('/customer/dashboard') }
    window.addEventListener('sc-open-guide', open)
    return () => window.removeEventListener('sc-open-guide', open)
  }, [navigate])
  const goGuideStep = useCallback(i => {
    setGuideStep(i)
    const p = GUIDE_STEPS[i].path
    if (p && location.pathname !== p) navigate(p)
  }, [location.pathname, navigate])
  const closeGuide = useCallback(() => {
    guideSet('done'); setGuideOpen(false)
    if (location.pathname !== '/customer/dashboard') navigate('/customer/dashboard')
  }, [location.pathname, navigate])

  return (
    <div className="flex h-screen bg-slate-50 overflow-hidden" style={{ fontFamily: "'Inter', sans-serif" }}>
      <style>{cxStyles + scrollbarStyle}</style>
      {/* My profile: no sidebar, just "← Back" in the top bar */}
      {!onProfile && <Sidebar items={CUSTOMER_NAV} collapsed={collapsed} onToggle={() => setCollapsed(p => !p)}
        mobileOpen={mobileOpen} onMobileClose={() => setMobileOpen(false)} />}
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <TopBar items={CUSTOMER_NAV} rootLabel="SkillConnect" onMenuToggle={() => setMobileOpen(p => !p)}
          userMenu={{ roleLabel: 'Client', profilePath: '/customer/profile', hideSwitch: true }}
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

      {guideOpen && !locked && <ClientGuide step={guideStep} onStep={goGuideStep} onClose={closeGuide} />}

      {/* First sign-in: every page except My profile is covered until the password is changed */}
      {locked && !onProfile && createPortal(
        <div className="fixed inset-0 z-[999] flex items-center justify-center p-4 bg-slate-900/20 backdrop-blur-[1px]"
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
      , document.body)}
    </div>
  )
}