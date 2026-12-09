import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate as useRouterNavigate, NavLink } from 'react-router-dom'
import {
  LayoutDashboard, Contact, HardHat, BadgeCheck, Inbox, Briefcase,
  CalendarClock, Settings, Menu, LogOut, ChevronDown, ChevronRight,
  PanelLeftClose, PanelLeftOpen, X, ArrowLeftRight, User,
  Bell, FileText, ThumbsUp, XCircle, CheckCircle2, UserX, Hammer,
  Camera, CalendarCheck, CalendarClock as CalendarAsk, BadgeCheck as Done,
  Mail, Briefcase as JobIcon, AlertTriangle, ShieldAlert, CalendarX, ArrowLeft,
} from 'lucide-react'
import { useAuth } from '../../../context/AuthContext'
import { apiGet, apiPost } from '../../../utils/api'
import { AUTO_REFRESH_MS } from '../../../utils/useAutoRefresh'

const ICON = { strokeWidth: 1.75 }

const styles = `
  @keyframes sc-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes sc-menu { from { opacity: 0; transform: translateY(-4px) scale(.98); } to { opacity: 1; transform: none; } }
  .sc-fade { animation: sc-fade .2s ease both; }
  .sc-menu { animation: sc-menu .16s cubic-bezier(.2,.7,.2,1) both; transform-origin: top right; }
  @media (prefers-reduced-motion: reduce) { .sc-fade, .sc-menu { animation: none; } }
`

// ── useNavigate (admin wrapper) ────────────────────────────────
function useNavigate() {
  const nav = useRouterNavigate()
  const loc = useLocation()
  return (to, opts) =>
    typeof to === 'string' && to.startsWith('/admin') && loc.pathname.startsWith('/worker')
      ? nav('/worker' + to, opts)
      : nav(to, opts)
}

// ── Nav Items ──────────────────────────────────────────────────
export const NAV_ITEMS = [
  { type: 'section', label: 'Workspace' },
  { path: '/admin/dashboard',  label: 'Dashboard',     icon: LayoutDashboard },
  { path: '/admin/inquiries',  label: 'Inquiries',     icon: Inbox           },
  { path: '/admin/job-orders', label: 'Job Orders',    icon: Briefcase       },
  { path: '/admin/scheduling', label: 'Scheduling',    icon: CalendarClock   },
  { type: 'section', label: 'People' },
  { path: '/admin/contacts',   label: 'Contacts',      icon: Contact         },
  { path: '/admin/workers',    label: 'Workers',       icon: HardHat         },
  { path: '/admin/licenses',   label: 'Licenses',      icon: BadgeCheck      },
  { type: 'section', label: 'System' },
  { path: '/admin/config',     label: 'Configuration', icon: Settings        },
]

const isActivePath = (pathname, path) =>
  pathname === path || pathname.startsWith(path + '/') ||
  pathname.endsWith(path) || pathname.includes(path + '/')

// ── Desktop detection (lg = 1024px) ────────────────────────────
function useIsDesktop() {
  const q = '(min-width: 1024px)'
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(q).matches
  )
  useEffect(() => {
    const mq = window.matchMedia(q)
    const fn = e => setIsDesktop(e.matches)
    mq.addEventListener('change', fn)
    return () => mq.removeEventListener('change', fn)
  }, [])
  return isDesktop
}

// ── Sidebar ────────────────────────────────────────────────────
// `items` lets the worker-admin layout reuse this sidebar with its own menu
export function Sidebar({ collapsed: collapsedProp, onToggle, mobileOpen, onMobileClose, items = NAV_ITEMS }) {
  const location = useLocation()
  const isDesktop = useIsDesktop()
  const collapsed = collapsedProp && isDesktop // phones always show full labels

  useEffect(() => {
    if (!mobileOpen) return
    const onKey = e => e.key === 'Escape' && onMobileClose?.()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [mobileOpen, onMobileClose])

  return (
    <>
      <style>{styles}</style>

      {mobileOpen && (
        <div className="sc-fade fixed inset-0 bg-slate-900/40 backdrop-blur-[2px] z-40 lg:hidden" onClick={onMobileClose} />
      )}

      <aside
        className={`flex flex-col bg-white border-r border-slate-200 flex-shrink-0
          fixed lg:relative inset-y-0 left-0 z-50 lg:z-auto
          transition-[width,transform] duration-300 ease-[cubic-bezier(.2,.8,.2,1)]
          ${collapsed ? 'w-[72px]' : 'w-64'}
          ${mobileOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Brand */}
        <div className={`h-16 flex items-center gap-3 border-b border-slate-200 flex-shrink-0 ${collapsed ? 'justify-center px-0' : 'px-5'}`}>
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 shadow-sm ring-1 ring-emerald-700/20 flex items-center justify-center flex-shrink-0">
            <HardHat size={18} strokeWidth={2} className="text-white" />
          </div>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="font-semibold text-slate-900 text-[15px] leading-tight tracking-tight">SkillConnect</p>
              <p className="text-xs text-slate-500 leading-tight truncate">Emerald Builders</p>
            </div>
          )}
          <button
            onClick={onMobileClose}
            aria-label="Close menu"
            className="lg:hidden p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X size={18} {...ICON} />
          </button>
        </div>

        {/* Nav */}
        <nav className={`flex-1 py-4 ${collapsed ? 'overflow-visible' : 'overflow-y-auto custom-scroll'}`} aria-label="Admin">
          {items.map((item, idx) => {
            if (item.hidden) return null
            if (item.type === 'section') {
              return collapsed ? (
                idx > 0 && <div key={idx} className="mx-4 my-3 h-px bg-slate-100" />
              ) : (
                <p key={idx} className={`px-5 pb-1.5 text-xs font-medium text-slate-400 ${idx > 0 ? 'pt-5' : ''}`}>
                  {item.label}
                </p>
              )
            }

            const Icon = item.icon
            const active = isActivePath(location.pathname, item.path)
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={onMobileClose}
                aria-current={active ? 'page' : undefined}
                className={`group relative flex items-center gap-3 mx-3 mb-0.5 rounded-lg text-sm font-medium transition-colors
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500
                  ${collapsed ? 'justify-center h-10' : 'h-9 px-3'}
                  ${active ? 'bg-emerald-50 text-emerald-800' : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}
              >
                {active && !collapsed && (
                  <span className="absolute -left-3 top-1/2 -translate-y-1/2 w-1 h-5 rounded-r-full bg-emerald-600" />
                )}
                <Icon size={18} {...ICON} className={active ? 'text-emerald-600' : 'text-slate-400 group-hover:text-slate-600'} />
                {!collapsed && <span className="truncate flex-1">{item.label}</span>}
                {item.badge > 0 && (
                  <span aria-label={`${item.badge} unread`}
                    className={`min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-semibold leading-none flex items-center justify-center tabular-nums
                      ${collapsed ? 'absolute top-0.5 right-2 ring-2 ring-white' : ''}`}>
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}

                {/* Tooltip when collapsed */}
                {collapsed && (
                  <span className="pointer-events-none absolute left-full ml-3 px-2.5 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium whitespace-nowrap shadow-lg opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-visible:opacity-100 transition-all z-50">
                    {item.label}
                  </span>
                )}
              </NavLink>
            )
          })}
        </nav>

        {/* Collapse toggle (desktop) */}
        <div className="hidden lg:block border-t border-slate-200 p-3 flex-shrink-0">
          <button
            onClick={onToggle}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`w-full flex items-center gap-3 h-9 rounded-lg text-sm font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${collapsed ? 'justify-center' : 'px-3'}`}
          >
            {collapsed ? <PanelLeftOpen size={18} {...ICON} /> : <PanelLeftClose size={18} {...ICON} />}
            {!collapsed && 'Collapse'}
          </button>
        </div>
      </aside>
    </>
  )
}

// ── User Dropdown ──────────────────────────────────────────────
function UserDropdown({ roleLabel, profilePath, hideSwitch = false }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const ref = useRef(null)      // the button area
  const menuRef = useRef(null)  // the menu (drawn on top of the whole page)
  const navigate = useNavigate()
  const { backToWorker, logout } = useAuth()

  const user = (() => {
    try { return JSON.parse(localStorage.getItem('sc_user')) || {} } catch { return {} }
  })()

  const cameFromWorker = !hideSwitch && !!localStorage.getItem('sc_worker_session')

  useEffect(() => {
    const onClick = e => {
      if (ref.current?.contains(e.target) || menuRef.current?.contains(e.target)) return
      setOpen(false)
    }
    const onKey = e => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey) }
  }, [])

  // Place the menu right under the button, and keep it there if the window is resized
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = ref.current?.getBoundingClientRect()
      if (r) setPos({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => { window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true) }
  }, [open])

  const handleSignOut = () => {
    logout()
    localStorage.removeItem('sc_worker_session')
    navigate('/login')
  }

  const handleBackToWorker = () => {
    const workerUser = backToWorker()
    setOpen(false)
    if (workerUser) navigate('/worker/dashboard')
  }

  const initials = user?.name
    ? user.name.split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase()
    : 'AU'
  const displayName = user?.name || 'Admin User'
  const displayRole = roleLabel || (user?.type === 'super_admin' ? 'Super Admin' : 'Admin')

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(p => !p)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`flex items-center gap-2.5 pl-1.5 pr-2 py-1.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${open ? 'bg-slate-100' : 'hover:bg-slate-50'}`}
      >
        <div className="w-8 h-8 rounded-full bg-emerald-50 ring-1 ring-emerald-200 text-emerald-700 flex items-center justify-center flex-shrink-0 text-xs font-semibold">
          {initials}
        </div>
        <div className="text-left hidden sm:block">
          <p className="text-sm font-medium text-slate-900 leading-tight">{displayName}</p>
          <p className="text-xs text-slate-500 leading-tight">{displayRole}</p>
        </div>
        <ChevronDown size={16} {...ICON} className={`text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && pos && createPortal(
        <div ref={menuRef} role="menu" style={{ top: pos.top, right: pos.right }}
          className="sc-menu fixed w-64 bg-white border border-slate-200 rounded-xl shadow-xl ring-1 ring-slate-900/5 z-[900] overflow-hidden">
          <div className="px-4 py-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-50 ring-1 ring-emerald-200 text-emerald-700 flex items-center justify-center flex-shrink-0 text-sm font-semibold">
              {initials}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900 truncate">{displayName}</p>
              <p className="text-xs text-slate-500 truncate">{user?.username ? `@${user.username}` : user?.email || ''}</p>
              <span className="inline-flex mt-1.5 px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[11px] font-medium">{displayRole}</span>
            </div>
          </div>

          <div className="border-t border-slate-100 p-1.5">
            {profilePath && (
              <button
                role="menuitem"
                onClick={() => { setOpen(false); navigate(profilePath) }}
                className="w-full flex items-center gap-3 px-3 h-9 rounded-lg text-sm text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <User size={16} {...ICON} className="text-slate-400" />
                My profile
              </button>
            )}
            {cameFromWorker && (
              <button
                role="menuitem"
                onClick={handleBackToWorker}
                className="w-full flex items-center gap-3 px-3 h-9 rounded-lg text-sm text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <ArrowLeftRight size={16} {...ICON} className="text-slate-400" />
                Switch to worker view
              </button>
            )}
            <button
              role="menuitem"
              onClick={handleSignOut}
              className="w-full flex items-center gap-3 px-3 h-9 rounded-lg text-sm text-red-600 hover:bg-red-50 transition-colors"
            >
              <LogOut size={16} {...ICON} />
              Sign out
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  )
}

// ── Notifications bell (admins) ────────────────────────────────
const NOTIF_TYPES = {
  inquiry_new:     { icon: FileText,     cls: 'bg-sky-50 text-sky-600 ring-sky-100' },
  inquiry_proceed: { icon: ThumbsUp,     cls: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  inquiry_cancel:  { icon: XCircle,      cls: 'bg-red-50 text-red-600 ring-red-100' },
  job_accepted:    { icon: HardHat,      cls: 'bg-violet-50 text-violet-600 ring-violet-100' },
  job_finished:    { icon: CheckCircle2, cls: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  job_no_taker:    { icon: UserX,        cls: 'bg-amber-50 text-amber-600 ring-amber-100' },
  visit_checkin:   { icon: Camera,        cls: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  visit_missed:    { icon: CalendarX,     cls: 'bg-red-50 text-red-600 ring-red-100' },
  visit_denied:    { icon: AlertTriangle, cls: 'bg-red-50 text-red-600 ring-red-100' },
  contract_signed: { icon: FileText,      cls: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  // Customer bell
  c_inquiry_won:   { icon: ThumbsUp,      cls: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  c_inquiry_lost:  { icon: XCircle,       cls: 'bg-slate-50 text-slate-500 ring-slate-200' },
  c_job_assigned:  { icon: HardHat,       cls: 'bg-violet-50 text-violet-600 ring-violet-100' },
  c_job_started:   { icon: Hammer,        cls: 'bg-amber-50 text-amber-600 ring-amber-100' },
  c_job_photo:     { icon: Camera,        cls: 'bg-sky-50 text-sky-600 ring-sky-100' },
  c_job_finished:  { icon: CheckCircle2,  cls: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  c_job_complete:  { icon: Done,          cls: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  c_visit_answer:  { icon: CalendarAsk,   cls: 'bg-amber-50 text-amber-600 ring-amber-100' },
  c_visit_set:     { icon: CalendarCheck, cls: 'bg-cyan-50 text-cyan-600 ring-cyan-100' },
  // Worker bell
  w_offer:           { icon: JobIcon,       cls: 'bg-sky-50 text-sky-600 ring-sky-100' },
  w_assigned:        { icon: HardHat,       cls: 'bg-violet-50 text-violet-600 ring-violet-100' },
  w_visit:           { icon: CalendarClock, cls: 'bg-cyan-50 text-cyan-600 ring-cyan-100' },
  w_update:          { icon: Mail,          cls: 'bg-slate-50 text-slate-500 ring-slate-200' },
  w_visit_answer:    { icon: CalendarAsk,   cls: 'bg-amber-50 text-amber-600 ring-amber-100' },
  w_resched_ok:      { icon: CalendarCheck, cls: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  w_resched_no:      { icon: CalendarX,     cls: 'bg-red-50 text-red-600 ring-red-100' },
  w_job_done:        { icon: Done,          cls: 'bg-emerald-50 text-emerald-600 ring-emerald-100' },
  w_job_issue:       { icon: AlertTriangle, cls: 'bg-amber-50 text-amber-600 ring-amber-100' },
  w_license_soon:    { icon: ShieldAlert,   cls: 'bg-amber-50 text-amber-600 ring-amber-100' },
  w_license_expired: { icon: ShieldAlert,   cls: 'bg-red-50 text-red-600 ring-red-100' },
}
const parsePH = s => (s ? new Date(String(s).replace(' ', 'T') + '+08:00') : null)
function agoShort(d) {
  if (!d) return ''
  const s = Math.max(0, Math.floor((Date.now() - d) / 1000))
  if (s < 60) return 'just now'
  const m = Math.floor(s / 60); if (m < 60) return `${m} min${m === 1 ? '' : 's'} ago`
  const h = Math.floor(m / 60); if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`
  const days = Math.floor(h / 24); return `${days} day${days === 1 ? '' : 's'} ago`
}

function NotificationBell({ endpoint = '/api/notifications/list.php' } = {}) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const [tab, setTab] = useState('unread')
  const [items, setItems] = useState([])
  const [loaded, setLoaded] = useState(false)
  const btnRef = useRef(null), panelRef = useRef(null)
  const navigate = useNavigate()

  const load = async () => {
    try {
      // One endpoint, or several (worker with admin access sees both bells in one list)
      const list = Array.isArray(endpoint) ? endpoint : [endpoint]
      const res  = await Promise.all(list.map(u => apiGet(u).catch(() => null)))
      const all  = res.filter(d => d?.success).flatMap(d => d.notifications || [])
      if (res.some(d => d?.success)) setItems(all.sort((a, b) => String(b.at).localeCompare(String(a.at))))
    } catch { /* bell just stays as it was */ }
    setLoaded(true)
  }
  // Check now, then every minute (only while the tab is visible)
  useEffect(() => {
    load()
    const t = setInterval(() => { if (!document.hidden) load() }, AUTO_REFRESH_MS)   // bell updates without refreshing the tab
    const onVis = () => { if (!document.hidden) load() }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('sc-inbox-changed', load)   // a message was read / answered in the Inbox
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('sc-inbox-changed', load) }
  }, [])

  useEffect(() => {
    const onDown = e => { if (btnRef.current?.contains(e.target) || panelRef.current?.contains(e.target)) return; setOpen(false) }
    const onKey = e => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [])
  useLayoutEffect(() => {
    if (!open) return
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect(); if (!r) return
      const vw = window.innerWidth, w = Math.min(340, vw - 16)   // same as the panel width
      // keep the whole panel on screen (phones)
      setPos({ top: r.bottom + 8, right: Math.max(8, Math.min(vw - r.right - 8, vw - w - 8)) })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [open])

  const unread = items.filter(n => !n.read)
  const shown = tab === 'unread' ? unread : items

  const hasInbox = items.some(n => n.key.startsWith('w-inbox:')) || [].concat(endpoint).some(u => u.includes('worker.php'))
  const markRead = async keys => {
    if (!keys.length) return
    setItems(list => list.map(n => keys.includes(n.key) ? { ...n, read: true } : n))
    try { await apiPost('/api/notifications/read.php', { keys }) } catch { /* will show unread again on next check */ }
    // Inbox messages: mark them read in the Inbox too, and update the Inbox badge
    const inboxIds = keys.filter(k => k.startsWith('w-inbox:')).map(k => Number(k.split(':')[1]))
    if (inboxIds.length) {
      try {
        if (inboxIds.length > 1) await apiPost('/api/inbox/read.php', { all: true })
        else await apiPost('/api/inbox/read.php', { id: inboxIds[0] })
      } catch { /* the Inbox will still show it as new */ }
      window.dispatchEvent(new Event('sc-inbox-changed'))
    }
  }
  const openItem = n => {
    markRead([n.key]); setOpen(false)
    // Open the exact inquiry / job order, not just the page
    const state = n.target_id
      ? (n.link.endsWith('/inquiries') ? { openInquiryId: n.target_id }
        : n.link.endsWith('/inbox') ? { openInboxId: n.target_id } : { openJobOrderId: n.target_id })
      : undefined
    navigate(n.link, { state })
  }

  return (
    <>
      <button ref={btnRef} onClick={() => { setOpen(o => !o); if (!open) load() }} aria-label={`Notifications${unread.length ? `, ${unread.length} unread` : ''}`}
        aria-haspopup="dialog" aria-expanded={open}
        className={`relative w-9 h-9 inline-flex items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${open ? 'bg-slate-100 text-slate-900' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'}`}>
        <Bell size={19} {...ICON} />
        {unread.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-semibold leading-[18px] text-center ring-2 ring-white tabular-nums">
            {unread.length > 9 ? '9+' : unread.length}
          </span>
        )}
      </button>

      {open && pos && createPortal(
        <div ref={panelRef} role="dialog" aria-label="Notifications" style={{ top: pos.top, right: pos.right }}
          className="sc-menu fixed z-[900] w-[min(340px,calc(100vw-16px))] bg-white border border-slate-200 rounded-xl shadow-xl ring-1 ring-slate-900/5 overflow-hidden">
          <div className="flex items-center justify-between px-4 pt-3 pb-1.5">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            <button onClick={() => markRead(unread.map(n => n.key))} disabled={!unread.length}
              className="text-xs font-medium text-emerald-700 hover:text-emerald-800 disabled:text-slate-300 disabled:cursor-default">Mark all as read</button>
          </div>
          <div className="px-4 flex gap-5 border-b border-slate-100">
            {[['unread', 'Unread', unread.length], ['all', 'All', null]].map(([k, label, count]) => (
              <button key={k} onClick={() => setTab(k)}
                className={`relative -mb-px py-2 text-sm font-medium border-b-2 transition-colors ${tab === k ? 'border-emerald-600 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
                {label}
                {count > 0 && <span className="ml-1.5 inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-slate-900 text-white text-[10px] font-semibold tabular-nums">{count}</span>}
              </button>
            ))}
          </div>
          <ul className="max-h-[min(300px,calc(100vh-180px))] overflow-y-auto overscroll-contain divide-y divide-slate-100">
            {!loaded ? (
              <li className="px-4 py-10 text-center text-sm text-slate-400">Loading…</li>
            ) : shown.length === 0 ? (
              <li className="px-4 py-10 text-center">
                <Bell size={22} {...ICON} className="mx-auto text-slate-300" />
                <p className="mt-2 text-sm text-slate-500">{tab === 'unread' ? 'You’re all caught up.' : 'No notifications in the last 30 days.'}</p>
              </li>
            ) : shown.map(n => {
              const t = NOTIF_TYPES[n.type] || NOTIF_TYPES.inquiry_new
              return (
                <li key={n.key}>
                  <button onClick={() => openItem(n)} className={`w-full text-left px-4 py-2.5 flex items-start gap-2.5 transition-colors hover:bg-slate-50 ${n.read ? '' : 'bg-emerald-50/40'}`}>
                    <span className={`w-7 h-7 rounded-full ring-1 flex items-center justify-center flex-shrink-0 ${t.cls}`}><t.icon size={14} {...ICON} /></span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-[13px] text-slate-600 leading-snug">
                        {n.who && <span className="font-semibold text-slate-900">{n.who} </span>}
                        {n.text} <span className="font-semibold text-slate-900">{n.subject}</span>
                      </span>
                      <span className="block text-[11px] text-slate-400 mt-0.5">{agoShort(parsePH(n.at))}{n.code && n.code !== n.subject ? ` · ${n.code}` : ''}</span>
                    </span>
                    {!n.read && <span className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5 flex-shrink-0" aria-label="Unread" />}
                  </button>
                </li>
              )
            })}
          </ul>
          {hasInbox && (
            <button onClick={() => { setOpen(false); navigate('/worker/inbox') }}
              className="w-full flex items-center justify-center gap-1.5 h-10 border-t border-slate-100 text-[13px] font-medium text-emerald-700 hover:bg-emerald-50/60 transition-colors">
              <Inbox size={14} {...ICON} />View all in Inbox
            </button>
          )}
        </div>,
        document.body
      )}
    </>
  )
}

// The bell is for anyone with admin access (admin, super admin, worker with admin access)
function isAdminSession() {
  try {
    const u = JSON.parse(localStorage.getItem('sc_user')) || {}
    return !!u.has_admin_access || ['admin', 'super_admin', 'superadmin'].includes(u.type)
  } catch { return false }
}

// ── Top Bar ────────────────────────────────────────────────────
// `backTo` (e.g. on My profile): no menu button / breadcrumb, just "← Back"
export function TopBar({ onMenuToggle, items = NAV_ITEMS, rootLabel = 'Admin', userMenu = {}, bellEndpoint = null, backTo = null }) {
  const location = useLocation()
  const navigate = useNavigate()
  // Back to the page they came from; if the profile was opened directly, go to the dashboard
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate(backTo))
  const current = items.find(i => i.path && isActivePath(location.pathname, i.path)) || items.find(i => i.path)
  const CurrentIcon = current.icon

  return (
    <header className="h-16 bg-white/90 backdrop-blur border-b border-slate-200 flex items-center justify-between gap-3 px-4 lg:px-6 flex-shrink-0 relative z-30">
      {backTo ? (
        <button onClick={goBack}
          className="inline-flex items-center gap-2 h-9 pl-2 pr-3.5 -ml-1 rounded-lg text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
          <ArrowLeft size={18} {...ICON} />Back
        </button>
      ) : (
      <div className="flex items-center gap-3 min-w-0">
        <button
          onClick={onMenuToggle}
          aria-label="Open menu"
          className="lg:hidden p-2 -ml-1 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
        >
          <Menu size={20} {...ICON} />
        </button>

        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
          <span className="hidden sm:inline text-slate-500">{rootLabel}</span>
          <ChevronRight size={14} {...ICON} className="hidden sm:block text-slate-300 flex-shrink-0" />
          <span className="flex items-center gap-2 font-medium text-slate-900 truncate">
            <CurrentIcon size={16} {...ICON} className="text-emerald-600 flex-shrink-0" />
            {current.label}
          </span>
        </nav>
      </div>
      )}

      <div className="flex items-center gap-1.5">
        {bellEndpoint ? <NotificationBell endpoint={bellEndpoint} /> : isAdminSession() && <NotificationBell />}
        <UserDropdown {...userMenu} />
      </div>
    </header>
  )
}