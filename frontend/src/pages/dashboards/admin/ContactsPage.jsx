import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useLocation, useNavigate as useRouterNavigate } from 'react-router-dom'
import {
  ClipboardList, UserPlus, Search, CheckCircle2, AlertCircle, X, ArrowRight,
  Eye, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronDown,
  Mail, Phone, Smartphone, MapPin, Users, Briefcase, Building2,
  LayoutGrid, List, Copy, Check, ArrowUp, ArrowDown, ArrowUpDown, Loader2,
  HardHat, CalendarDays, User, Clock, Power, FileText, Upload, Send, Hourglass, PenLine,
} from 'lucide-react'
import api, { apiGet, apiPost } from '../../../utils/api'
import { createPortal } from 'react-dom'
import { getMunicipalitiesByProvince, getBarangaysByMunicipality } from '../../../utils/phAddress'
import { useAutoRefresh } from '../../../utils/useAutoRefresh'

const ICON = { strokeWidth: 1.75 }

// ── Local styles ───────────────────────────────────────────────
const styles = `
  @keyframes sc-shimmer { 100% { transform: translateX(100%); } }
  .sc-skel { position: relative; overflow: hidden; background: #eef2f5; border-radius: 6px; }
  .sc-skel::after {
    content: ''; position: absolute; inset: 0; transform: translateX(-100%);
    background: linear-gradient(90deg, transparent, rgba(255,255,255,.8), transparent);
    animation: sc-shimmer 1.4s infinite;
  }
  @keyframes sc-rise   { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @keyframes sc-fade   { from { opacity: 0; } to { opacity: 1; } }
  @keyframes sc-pop    { from { opacity: 0; transform: translateY(10px) scale(.98); } to { opacity: 1; transform: none; } }
  @keyframes sc-drawer { from { transform: translateX(100%); } to { transform: none; } }
  .sc-rise   { animation: sc-rise .4s cubic-bezier(.2,.7,.2,1) both; }
  .sc-fade   { animation: sc-fade .2s ease both; }
  .sc-pop    { animation: sc-pop .25s cubic-bezier(.2,.7,.2,1) both; }
  .sc-drawer { animation: sc-drawer .3s cubic-bezier(.2,.8,.2,1) both; }
  @media (prefers-reduced-motion: reduce) {
    .sc-skel::after, .sc-rise, .sc-fade, .sc-pop, .sc-drawer { animation: none; }
  }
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

function useEscapeAndLock(onClose) {
  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])
}

// ── Shared bits ────────────────────────────────────────────────
const Skel = ({ className = '' }) => <div className={`sc-skel ${className}`} />

const AVATAR_TONES = [
  'bg-emerald-50 text-emerald-700 ring-emerald-100',
  'bg-sky-50 text-sky-700 ring-sky-100',
  'bg-violet-50 text-violet-700 ring-violet-100',
  'bg-amber-50 text-amber-700 ring-amber-100',
  'bg-rose-50 text-rose-700 ring-rose-100',
]

function Avatar({ first, last, seed, size = 'w-8 h-8', text = 'text-[11px]' }) {
  const tone = AVATAR_TONES[(Number(seed) || 0) % AVATAR_TONES.length]
  return (
    <div className={`${size} ${text} rounded-full ring-1 flex items-center justify-center font-semibold flex-shrink-0 ${tone}`}>
      {(first?.[0] || '?').toUpperCase()}{(last?.[0] || '').toUpperCase()}
    </div>
  )
}

const STATUS = {
  'Pending':      ['bg-yellow-50 text-yellow-800 ring-yellow-200',    'bg-yellow-500'],
  'Active':       ['bg-emerald-50 text-emerald-700 ring-emerald-200', 'bg-emerald-500'],
  'Complete':     ['bg-blue-50 text-blue-700 ring-blue-200',          'bg-blue-500'],
  'Completed':    ['bg-blue-50 text-blue-700 ring-blue-200',          'bg-blue-500'],
  'On Hold':      ['bg-orange-50 text-orange-700 ring-orange-200',    'bg-orange-500'],
  'Under Review': ['bg-violet-50 text-violet-700 ring-violet-200',    'bg-violet-500'],
  'Scheduled':    ['bg-cyan-50 text-cyan-700 ring-cyan-200',          'bg-cyan-500'],
  'In Progress':  ['bg-amber-50 text-amber-700 ring-amber-200',       'bg-amber-500'],
  'Cancelled':    ['bg-red-50 text-red-700 ring-red-200',             'bg-red-500'],
  'New':          ['bg-sky-50 text-sky-700 ring-sky-200',             'bg-sky-500'],
  'Won':          ['bg-emerald-50 text-emerald-700 ring-emerald-200', 'bg-emerald-500'],
  'Lost':         ['bg-red-50 text-red-700 ring-red-200',             'bg-red-500'],
  'Inactive':     ['bg-gray-50 text-gray-600 ring-gray-200',          'bg-gray-400'],
  'On Leave':     ['bg-orange-50 text-orange-700 ring-orange-200',    'bg-orange-500'],
  'Blacklisted':  ['bg-red-50 text-red-700 ring-red-200',             'bg-red-500'],
  'Signed':       ['bg-emerald-50 text-emerald-700 ring-emerald-200', 'bg-emerald-500'],
}

function StatusBadge({ status }) {
  const [cls, dot] = STATUS[status] || ['bg-gray-50 text-gray-600 ring-gray-200', 'bg-gray-400']
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ring-1 ring-inset text-xs font-medium whitespace-nowrap ${cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />
      {status || '—'}
    </span>
  )
}

function TypeBadge({ type }) {
  const org = type === 'organisation'
  const Icon = org ? Building2 : User
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium capitalize bg-slate-100 text-slate-600 whitespace-nowrap">
      <Icon size={12} {...ICON} />{type || '—'}
    </span>
  )
}

function EmptyState({ icon: Icon, title, text, action }) {
  return (
    <div className="py-16 flex flex-col items-center justify-center text-center px-6">
      <div className="w-12 h-12 rounded-xl bg-slate-50 ring-1 ring-slate-100 text-slate-400 flex items-center justify-center"><Icon size={22} {...ICON} /></div>
      <p className="mt-3 text-sm font-semibold text-slate-800">{title}</p>
      {text && <p className="text-sm text-slate-500 mt-1 max-w-[300px]">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

function CopyButton({ value }) {
  const [done, setDone] = useState(false)
  if (!value) return null
  return (
    <button
      onClick={() => { navigator.clipboard?.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500) }}
      title={done ? 'Copied' : 'Copy'}
      className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
    >
      {done ? <Check size={14} {...ICON} className="text-emerald-600" /> : <Copy size={14} {...ICON} />}
    </button>
  )
}

const btnPrimary = 'inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-60'
const btnSecondary = 'inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2'
const iconBtn = 'inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500'

// ── Toast ──────────────────────────────────────────────────────
function Toast({ toast }) {
  if (!toast) return null
  const ok = toast.type === 'success'
  return (
    <div className="sc-pop fixed top-6 right-6 z-[1000] flex items-center gap-2.5 pl-3 pr-4 py-3 rounded-xl bg-white border border-slate-200 shadow-lg text-sm text-slate-700">
      <span className={`w-7 h-7 rounded-lg flex items-center justify-center ${ok ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'}`}>
        {ok ? <CheckCircle2 size={16} {...ICON} /> : <AlertCircle size={16} {...ICON} />}
      </span>
      {toast.msg}
    </div>
  )
}

// ── Filter dropdown ────────────────────────────────────────────
function FilterDropdown({ options, value, onChange, loading }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const current = options.find(o => o.value === value) || options[0]

  useEffect(() => {
    const onDown = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const onKey = e => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [])

  return (
    <div className="relative w-full sm:w-52 flex-shrink-0" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full h-9 pl-3 pr-2.5 flex items-center gap-2 rounded-lg border bg-white shadow-sm text-sm text-left transition-colors focus-visible:outline-none
          ${open ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200 hover:border-slate-300'}`}
      >
        <current.icon size={15} {...ICON} className="text-slate-400 flex-shrink-0" />
        <span className="flex-1 min-w-0 font-medium text-slate-800 truncate">{current.label}</span>
        <span className="text-xs tabular-nums px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{loading ? '·' : current.count}</span>
        <ChevronDown size={15} {...ICON} className={`text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul role="listbox" className="sc-pop absolute left-0 right-0 top-full mt-1.5 z-30 bg-white rounded-xl border border-slate-200 shadow-xl ring-1 ring-slate-900/5 p-1">
          {options.map(o => {
            const on = o.value === value
            return (
              <li key={o.value}>
                <button
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => { onChange(o.value); setOpen(false) }}
                  className={`w-full h-9 px-2.5 flex items-center gap-2.5 rounded-lg text-sm text-left transition-colors ${on ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700 hover:bg-slate-50'}`}
                >
                  <o.icon size={15} {...ICON} className={on ? 'text-emerald-600' : 'text-slate-400'} />
                  <span className="flex-1 font-medium">{o.label}</span>
                  <span className={`text-xs tabular-nums ${on ? 'text-emerald-700' : 'text-slate-400'}`}>{loading ? '·' : o.count}</span>
                  <Check size={14} strokeWidth={2.25} className={on ? 'text-emerald-600' : 'invisible'} />
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function SelectBox({ value, onChange, children, className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <select
        value={value}
        onChange={e => onChange(e.target.value)}
        className="appearance-none w-full h-9 pl-3 pr-8 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 shadow-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 cursor-pointer"
      >
        {children}
      </select>
      <ChevronDown size={14} {...ICON} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
    </div>
  )
}

function SortHeader({ label, sortKey, sort, onSort, className = '' }) {
  const active = sort.key === sortKey
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th className={`px-5 py-2.5 font-medium ${className}`}>
      <button
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 rounded hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${active ? 'text-slate-900' : ''}`}
      >
        {label}<Icon size={12} {...ICON} className={active ? 'text-emerald-600' : 'text-slate-300'} />
      </button>
    </th>
  )
}

// ── Pagination ─────────────────────────────────────────────────
function Pagination({ page, total, perPage, onPage, onPerPage }) {
  const totalPages = Math.max(1, Math.ceil(total / perPage))
  const from = total ? (page - 1) * perPage + 1 : 0
  const to = Math.min(page * perPage, total)

  const pages = []
  for (let i = 1; i <= totalPages; i++) {
    if (i === 1 || i === totalPages || Math.abs(i - page) <= 1) pages.push(i)
    else if (pages[pages.length - 1] !== '…') pages.push('…')
  }

  const cell = 'h-8 min-w-[32px] px-2 inline-flex items-center justify-center text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-500 disabled:text-slate-300 disabled:cursor-not-allowed'

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3 border-t border-slate-100 bg-slate-50/50">
      <div className="flex items-center gap-4 text-sm text-slate-500">
        <label className="flex items-center gap-2">
          <span className="hidden sm:inline">Rows per page</span>
          <SelectBox value={perPage} onChange={v => onPerPage(Number(v))} className="w-[72px]">
            {[5, 10, 20, 50].map(n => <option key={n} value={n}>{n}</option>)}
          </SelectBox>
        </label>
        <span className="tabular-nums">
          <span className="font-medium text-slate-800">{from}–{to}</span> of <span className="font-medium text-slate-800">{total}</span>
        </span>
      </div>

      <nav aria-label="Pagination" className="inline-flex rounded-lg border border-slate-200 bg-white shadow-sm overflow-hidden divide-x divide-slate-200">
        <button className={`${cell} text-slate-500 hover:bg-slate-50`} onClick={() => onPage(1)} disabled={page === 1} aria-label="First page">
          <ChevronsLeft size={16} {...ICON} />
        </button>
        <button className={`${cell} text-slate-500 hover:bg-slate-50`} onClick={() => onPage(page - 1)} disabled={page === 1} aria-label="Previous page">
          <ChevronLeft size={16} {...ICON} />
        </button>
        <span className={`${cell} sm:hidden text-slate-600 px-3`}>Page {page} of {totalPages}</span>
        {pages.map((p, i) =>
          p === '…' ? (
            <span key={`e${i}`} className={`${cell} hidden sm:inline-flex text-slate-400`}>…</span>
          ) : (
            <button
              key={p}
              onClick={() => onPage(p)}
              aria-current={p === page ? 'page' : undefined}
              className={`${cell} hidden sm:inline-flex tabular-nums ${p === page ? 'bg-emerald-50 text-emerald-700 font-semibold' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {p}
            </button>
          )
        )}
        <button className={`${cell} text-slate-500 hover:bg-slate-50`} onClick={() => onPage(page + 1)} disabled={page === totalPages} aria-label="Next page">
          <ChevronRight size={16} {...ICON} />
        </button>
        <button className={`${cell} text-slate-500 hover:bg-slate-50`} onClick={() => onPage(totalPages)} disabled={page === totalPages} aria-label="Last page">
          <ChevronsRight size={16} {...ICON} />
        </button>
      </nav>
    </div>
  )
}

// ── Account activity helpers ───────────────────────────────────
// last_login_at is saved in Philippine time; created_at comes from the database in UTC
const parsePH  = s => { if (!s) return null; const d = new Date(String(s).replace(' ', 'T') + '+08:00'); return isNaN(d) ? null : d }
const parseUTC = s => { if (!s) return null; const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? null : d }
const daysSince = d => d ? Math.floor((Date.now() - d) / 86400000) : null
function ago(d) {
  if (!d) return ''
  const s = Math.floor((Date.now() - d) / 1000)
  if (s < 60) return 'just now'
  const m = Math.floor(s / 60); if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60); if (h < 24) return `${h}h ago`
  const days = Math.floor(h / 24); if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`
  const mo = Math.floor(days / 30); if (mo < 12) return `${mo} month${mo === 1 ? '' : 's'} ago`
  const y = Math.floor(days / 365); return `${y} year${y === 1 ? '' : 's'} ago`
}
const fmtDateTime = d => d ? d.toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''
const fmtDay = d => d ? d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : ''
const NOT_ACTIVE_DAYS = 30

/* On/off switch for the account status (Active / Inactive) */
function StatusSwitch({ contact, busy, onToggle }) {
  const on = contact.status === 'Active'
  return (
    <div className="flex items-center gap-2.5">
      <button type="button" role="switch" aria-checked={on} aria-label={`${on ? 'Deactivate' : 'Activate'} ${contact.full_name}`}
        disabled={busy} onClick={() => onToggle(contact)}
        className={`relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-60 ${on ? 'bg-emerald-600' : 'bg-slate-300'}`}>
        <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
      </button>
      <span className={`text-xs font-medium ${on ? 'text-slate-700' : 'text-slate-500'}`}>
        {busy ? <Loader2 size={13} className="animate-spin" /> : (contact.status || 'Inactive')}
      </span>
    </div>
  )
}

/* "Are you sure?" before switching an account off */
function ConfirmDeactivate({ contact, busy, onCancel, onConfirm }) {
  useEscapeAndLock(onCancel)
  return createPortal(
    <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
      <div className="sc-fade absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]" onClick={onCancel} />
      <div role="alertdialog" aria-modal="true" aria-labelledby="deact-title"
        className="sc-pop relative w-full max-w-sm bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/5 p-6">
        <span className="w-11 h-11 rounded-full bg-red-50 text-red-600 flex items-center justify-center"><Power size={20} {...ICON} /></span>
        <h3 id="deact-title" className="mt-4 text-base font-semibold text-slate-900">Deactivate this account?</h3>
        <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
          <span className="font-medium text-slate-900">{contact.full_name}</span> won’t be able to sign in until you turn the account back on.
        </p>
        <div className="mt-5 flex gap-2">
          <button onClick={onCancel} disabled={busy} className={`${btnSecondary} flex-1`}>Cancel</button>
          <button onClick={onConfirm} disabled={busy}
            className="inline-flex flex-1 items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-red-600 hover:bg-red-700 text-white rounded-lg shadow-sm disabled:opacity-60">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Power size={16} {...ICON} />}
            {busy ? 'Saving…' : 'Deactivate'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ── Contact details modal ────────────────────────────────────────
function ContactDrawer({ contact, jobOrders, won = [], onClose, onOpenJobOrders, onContractSent, showToast }) {
  const [tab, setTab] = useState('overview')
  useEscapeAndLock(onClose)

  const active = jobOrders.filter(j => ['Active', 'In Progress'].includes(j.status)).length
  const done = jobOrders.filter(j => ['Complete', 'Completed'].includes(j.status)).length

  const info = [
    { icon: Mail,       label: 'Email',   value: contact.email },
    { icon: Smartphone, label: 'Mobile',  value: contact.mobile },
    { icon: Phone,      label: 'Phone',   value: contact.phone, hideEmpty: true },
    { icon: MapPin,     label: 'Address', value: contact.address },
  ].filter(r => !(r.hideEmpty && !r.value))

  return createPortal(
    <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
      <div className="sc-fade absolute inset-0 bg-slate-900/20 backdrop-blur-[1px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" aria-label={`${contact.full_name} details`}
        className="sc-pop relative w-full max-w-lg h-[85vh] max-h-[680px] bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/5 flex flex-col overflow-hidden">

        {/* Top bar */}
        <div className="flex items-center justify-between px-5 h-14 border-b border-slate-100 flex-shrink-0">
          <p className="text-sm font-medium text-slate-500">Contact details</p>
          <button onClick={onClose} aria-label="Close" className={iconBtn}><X size={18} {...ICON} /></button>
        </div>

        {/* Profile */}
        <div className="px-6 pt-6 pb-5 flex-shrink-0">
          <div className="flex items-start gap-4">
            <Avatar first={contact.first_name} last={contact.last_name} seed={contact.id} size="w-14 h-14" text="text-lg" />
            <div className="min-w-0 pt-0.5">
              <h3 className="text-lg font-semibold text-slate-900 leading-tight">{contact.full_name}</h3>
              <p className="text-sm text-slate-500 mt-0.5 tabular-nums">{contact.contact_code}</p>
              <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                <TypeBadge type={contact.type} />
                <StatusBadge status={contact.status} />
              </div>
            </div>
          </div>

        </div>

        {/* Tabs */}
        <div className="px-6 border-b border-slate-200 flex gap-6 flex-shrink-0">
          {[{ id: 'overview', label: 'Overview' }, { id: 'jobs', label: 'Job orders', count: jobOrders.length }, { id: 'contract', label: 'Contract', count: won.length }].map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`relative -mb-px py-2.5 text-sm font-medium border-b-2 transition-colors focus-visible:outline-none ${
                tab === t.id ? 'border-emerald-600 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {t.label}
              {t.count != null && (
                <span className={`ml-1.5 px-1.5 py-0.5 rounded text-xs tabular-nums ${tab === t.id ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{t.count}</span>
              )}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto custom-scroll px-6 py-5">
          {tab === 'overview' ? (
            <div className="space-y-6">
              <section>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">Account activity</h4>
                {(() => {
                  const last = parsePH(contact.last_login_at)
                  const created = parseUTC(contact.created_at)
                  const idle = daysSince(last)
                  return (
                    <>
                      <dl className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                        <div className="flex items-start gap-3 px-4 py-3">
                          <Clock size={16} {...ICON} className="text-slate-400 mt-0.5 flex-shrink-0" />
                          <div className="min-w-0 flex-1">
                            <dt className="text-xs text-slate-500">Last active</dt>
                            <dd className="text-sm text-slate-900 mt-0.5">
                              {last ? <>{fmtDateTime(last)} <span className="text-slate-500">({ago(last)})</span></> : <span className="text-slate-500">Never signed in</span>}
                            </dd>
                          </div>
                        </div>
                        <div className="flex items-start gap-3 px-4 py-3">
                          <CalendarDays size={16} {...ICON} className="text-slate-400 mt-0.5 flex-shrink-0" />
                          <div className="min-w-0 flex-1">
                            <dt className="text-xs text-slate-500">Account created</dt>
                            <dd className="text-sm text-slate-900 mt-0.5">{created ? fmtDay(created) : '—'}</dd>
                          </div>
                        </div>
                      </dl>
                      {last && idle >= NOT_ACTIVE_DAYS && (
                        <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-500">
                          <AlertCircle size={13} {...ICON} className="text-amber-500" />Not active lately. No sign-in for {idle} days.
                        </p>
                      )}
                    </>
                  )
                })()}
              </section>

              <section>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">Contact information</h4>
                <dl className="rounded-xl border border-slate-200 divide-y divide-slate-100">
                  {info.map(({ icon: Icon, label, value }) => (
                    <div key={label} className="group flex items-start gap-3 px-4 py-3">
                      <Icon size={16} {...ICON} className="text-slate-400 mt-0.5 flex-shrink-0" />
                      <div className="min-w-0 flex-1">
                        <dt className="text-xs text-slate-500">{label}</dt>
                        <dd className="text-sm text-slate-900 break-words mt-0.5">
                          {value || <span className="text-slate-400">Not provided</span>}
                        </dd>
                      </div>
                      <CopyButton value={value} />
                    </div>
                  ))}
                </dl>
              </section>

              <section>
                <h4 className="text-sm font-semibold text-slate-900 mb-2">Job order summary</h4>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { label: 'Total',     value: jobOrders.length, cls: 'text-slate-900' },
                    { label: 'Active',    value: active,           cls: 'text-amber-600' },
                    { label: 'Completed', value: done,             cls: 'text-emerald-700' },
                  ].map(s => (
                    <div key={s.label} className="rounded-xl border border-slate-200 px-3 py-3">
                      <p className={`text-xl font-semibold tabular-nums ${s.cls}`}>{s.value}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{s.label}</p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : tab === 'contract' ? (
            <ContractTab won={won} onSent={onContractSent} showToast={showToast} />
          ) : jobOrders.length === 0 ? (
            <EmptyState icon={ClipboardList} title="No job orders yet" text="Job orders created for this client will appear here." />
          ) : (
            <ul className="space-y-2.5">
              {jobOrders.map((jo, i) => (
                <li key={jo.id} className="sc-rise rounded-xl border border-slate-200 p-4 hover:border-slate-300 transition-colors" style={{ animationDelay: `${i * 30}ms` }}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-emerald-700 tabular-nums">{jo.job_order_code}</span>
                    <StatusBadge status={jo.status} />
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                    <p className="flex items-center gap-2 text-slate-700 min-w-0">
                      <HardHat size={14} {...ICON} className="text-slate-400 flex-shrink-0" />
                      <span className="truncate">{jo.worker_name || 'Unassigned'}</span>
                    </p>
                    <p className="flex items-center gap-2 text-slate-700 min-w-0">
                      <Briefcase size={14} {...ICON} className="text-slate-400 flex-shrink-0" />
                      <span className="truncate">{jo.contract_type || '—'}</span>
                    </p>
                    <p className="col-span-2 flex items-center gap-2 text-slate-500">
                      <CalendarDays size={14} {...ICON} className="text-slate-400 flex-shrink-0" />
                      {jo.start_date && jo.end_date ? `${jo.start_date} – ${jo.end_date}` : 'No dates set'}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/60 flex-shrink-0">
          <button onClick={onOpenJobOrders}
            className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700 hover:text-emerald-800 focus-visible:outline-none focus-visible:underline">
            Open in Job orders <ArrowRight size={14} {...ICON} />
          </button>
          <button onClick={onClose} className={btnSecondary}>Close</button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ── New contact modal ──────────────────────────────────────────
function Field({ label, required, error, icon: Icon, hint, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-slate-700 mb-1.5">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      <div className="relative">
        {Icon && <Icon size={16} {...ICON} className="absolute left-3 top-3 text-slate-400 pointer-events-none" />}
        {children}
      </div>
      {error ? <p className="text-xs text-red-600 mt-1.5">{error}</p> : hint ? <p className="text-xs text-slate-500 mt-1.5">{hint}</p> : null}
    </div>
  )
}

// ── Address (same lists as the public inquiry form) ────────────
const NCR_CODE = '1300000000'
const PROVINCES = [{ code: NCR_CODE, name: 'Metro Manila (NCR)', label: 'Metro Manila' }]
const provinceLabel = code => PROVINCES.find(p => p.code === code)?.label || ''
const citiesOf = code => (code ? getMunicipalitiesByProvince(code) : [])
const barangaysOf = code => (code ? getBarangaysByMunicipality(code) : [])
function buildContactAddress(form) {
  const city = citiesOf(form.province).find(c => c.psgcCode === form.city)?.name
  return [form.house_street.trim(), form.barangay, city, provinceLabel(form.province)].filter(Boolean).join(', ')
}

function NewContactModal({ form, f, setAddr, errors, saving, onClose, onSubmit }) {
  useEscapeAndLock(onClose)
  const cities = citiesOf(form.province)
  const barangays = barangaysOf(form.city)
  const select = err =>
    `w-full h-10 pl-3 pr-9 text-sm rounded-lg bg-white text-slate-900 shadow-sm appearance-none cursor-pointer focus:outline-none focus:ring-2 transition-colors disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed ${
      err ? 'border border-red-300 focus:border-red-500 focus:ring-red-500/20' : 'border border-slate-200 focus:border-emerald-500 focus:ring-emerald-500/20'
    }`
  const Chev = () => <ChevronDown size={16} {...ICON} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
  const input = (err, withIcon) =>
    `w-full h-10 ${withIcon ? 'pl-9' : 'pl-3'} pr-3 text-sm rounded-lg bg-white text-slate-900 placeholder-slate-400 shadow-sm focus:outline-none focus:ring-2 transition-colors ${
      err ? 'border border-red-300 focus:border-red-500 focus:ring-red-500/20' : 'border border-slate-200 focus:border-emerald-500 focus:ring-emerald-500/20'
    }`

  return createPortal(
    <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
      <div className="sc-fade absolute inset-0 bg-slate-900/20 backdrop-blur-[1px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" className="sc-pop relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/5 max-h-[92vh] flex flex-col overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-5">
          <div className="flex items-start gap-4">
            <span className="w-11 h-11 rounded-xl bg-emerald-50 ring-1 ring-emerald-100 text-emerald-600 flex items-center justify-center flex-shrink-0">
              <UserPlus size={20} {...ICON} />
            </span>
            <div>
              <h3 className="text-lg font-semibold text-slate-900">New contact</h3>
              <p className="text-sm text-slate-500 mt-0.5">Add a client you work with.</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className={iconBtn}><X size={18} {...ICON} /></button>
        </div>

        <div className="px-6 pb-6 overflow-y-auto flex-1 custom-scroll space-y-6">


          {/* Name */}
          <fieldset>
            <legend className="text-sm font-semibold text-slate-900 mb-3">Name</legend>
            <div className="grid grid-cols-6 gap-4">
              <div className="col-span-6 sm:col-span-3">
                <Field label="First name" required error={errors.first_name}>
                  <input className={input(errors.first_name)} value={form.first_name} onChange={e => f('first_name', e.target.value)} placeholder="Juan" autoFocus />
                </Field>
              </div>
              <div className="col-span-6 sm:col-span-3">
                <Field label="Middle name" error={errors.middle_name}>
                  <input className={input(errors.middle_name)} value={form.middle_name} onChange={e => f('middle_name', e.target.value)} placeholder="Santos" />
                </Field>
              </div>
              <div className="col-span-4">
                <Field label="Last name" required error={errors.last_name}>
                  <input className={input(errors.last_name)} value={form.last_name} onChange={e => f('last_name', e.target.value)} placeholder="Dela Cruz" />
                </Field>
              </div>
              <div className="col-span-2">
                <Field label="Suffix">
                  <input className={input()} value={form.suffix} onChange={e => f('suffix', e.target.value)} placeholder="Jr." />
                </Field>
              </div>
            </div>
          </fieldset>

          <div className="h-px bg-slate-100" />

          {/* Contact */}
          <fieldset>
            <legend className="text-sm font-semibold text-slate-900 mb-3">Contact information</legend>
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="Mobile number" required icon={Smartphone} error={errors.mobile}>
                  <input
                    className={input(errors.mobile, true)}
                    value={form.mobile}
                    maxLength={13}
                    inputMode="tel"
                    placeholder="+639XXXXXXXXX"
                    onChange={e => {
                      let val = e.target.value
                      if (!val.startsWith('+63')) val = '+63'
                      let digits = val.slice(3).replace(/\D/g, '')
                      if (digits.startsWith('0')) digits = digits.slice(1)
                      f('mobile', '+63' + digits.slice(0, 10))
                    }}
                  />
                </Field>
                <Field label="Phone number" icon={Phone} error={errors.phone} hint="Optional. Landline, e.g. 02 8123 4567.">
                  <input
                    className={input(errors.phone, true)}
                    value={form.phone}
                    maxLength={14}
                    inputMode="tel"
                    placeholder="02 8123 4567"
                    onChange={e => f('phone', e.target.value.replace(/[^\d\s-]/g, ''))}
                  />
                </Field>
              </div>
              <Field label="Email" required icon={Mail} error={errors.email}>
                <input type="email" className={input(errors.email, true)} value={form.email} onChange={e => f('email', e.target.value)} placeholder="name@company.com" />
              </Field>
            </div>
          </fieldset>

          <div className="h-px bg-slate-100" />

          {/* Address */}
          <fieldset>
            <legend className="text-sm font-semibold text-slate-900 mb-3 flex items-center gap-2"><MapPin size={16} {...ICON} className="text-slate-400" />Address</legend>
            <div className="space-y-4">
              <Field label="Province" required error={errors.province}>
                <select className={select(errors.province)} value={form.province} onChange={e => setAddr({ province: e.target.value, city: '', barangay: '' })}>
                  <option value="">Select province…</option>
                  {PROVINCES.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}
                </select>
                <Chev />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field label="City / Municipality" required error={errors.city}>
                  <select className={select(errors.city)} value={form.city} disabled={!form.province} onChange={e => setAddr({ city: e.target.value, barangay: '' })}>
                    <option value="">Select city…</option>
                    {cities.map(c => <option key={c.psgcCode} value={c.psgcCode}>{c.name}</option>)}
                  </select>
                  <Chev />
                </Field>
                <Field label="Barangay" required error={errors.barangay}>
                  <select className={select(errors.barangay)} value={form.barangay} disabled={!form.city} onChange={e => f('barangay', e.target.value)}>
                    <option value="">Select barangay…</option>
                    {barangays.map(b => <option key={b.name} value={b.name}>{b.name}</option>)}
                  </select>
                  <Chev />
                </Field>
              </div>
              <Field label="House No. & Street" required error={errors.house_street}>
                <input className={input(errors.house_street)} value={form.house_street} maxLength={150} onChange={e => f('house_street', e.target.value)} placeholder="e.g. 123 Rizal Street" />
              </Field>
            </div>
          </fieldset>
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/60">
          <p className="hidden sm:block text-xs text-slate-500"><span className="text-red-500">*</span> Required fields</p>
          <div className="flex gap-2 w-full sm:w-auto">
            <button onClick={onClose} className={`${btnSecondary} flex-1 sm:flex-none`}>Cancel</button>
            <button onClick={onSubmit} disabled={saving} className={`${btnPrimary} flex-1 sm:flex-none`}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <UserPlus size={16} {...ICON} />}
              {saving ? 'Creating…' : 'Create contact'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ── Contacts Page ──────────────────────────────────────────────
const EMPTY_FORM = { first_name: '', middle_name: '', last_name: '', suffix: '', email: '', mobile: '+63', phone: '', address: '', province: '', city: '', barangay: '', house_street: '', type: 'client', status_id: '1' }

export default function ContactsPage() {
  const navigate = useNavigate()
  const location = useLocation()

  const [contacts,   setContacts]   = useState([])
  const [jobOrders,  setJobOrders]  = useState([])
  const [inquiries,  setInquiries]  = useState([])   // for the Contract tab (Won inquiries)
  const [loading,    setLoading]    = useState(true)
  const [search,     setSearch]     = useState('')
  const [typeFilter, setTypeFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [sort,       setSort]       = useState({ key: 'full_name', dir: 'asc' })
  const [view,       setView]       = useState('table')
  const [page,       setPage]       = useState(1)
  const [perPage,    setPerPage]    = useState(10)
  const [selected,   setSelected]   = useState(null)
  const [showForm,   setShowForm]   = useState(false)
  const [saving,     setSaving]     = useState(false)
  const [errors,     setErrors]     = useState({})
  const [toast,      setToast]      = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [switching, setSwitching] = useState(null)   // id of the contact being switched on/off
  const [confirmOff, setConfirmOff] = useState(null) // contact waiting for "Deactivate?"

  const showToast = (msg, type = 'success') => { setToast({ msg, type }); setTimeout(() => setToast(null), 3000) }
  const f = (key, val) => { setForm(p => ({ ...p, [key]: val })); setErrors(e => ({ ...e, [key]: undefined })) }
  // Changing province or city clears the fields under it
  const setAddr = patch => {
    setForm(p => ({ ...p, ...patch }))
    setErrors(e => { const n = { ...e }; Object.keys(patch).forEach(k => { n[k] = undefined }); return n })
  }

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const [cData, joData, iqData] = await Promise.all([
        apiGet('/api/contacts/list.php',   { per_page: 500 }),
        apiGet('/api/job-orders/list.php', { per_page: 500 }),
        apiGet('/api/inquiries/list.php',  { per_page: 500, status: 'Won' }).catch(() => ({ inquiries: [] })),
      ])
      setContacts((cData.contacts || []).filter(c => c.type === 'client' || c.type === 'organisation'))
      setJobOrders(joData.job_orders || [])
      setInquiries(iqData.inquiries || [])
    } catch { if (!quiet) showToast('Failed to load contacts.', 'error') }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])
  useAutoRefresh(() => load(true))   // new data shows up without refreshing the tab
  useEffect(() => { setPage(1) }, [search, typeFilter, statusFilter, perPage])

  // Won inquiries per contact (one contract each)
  const wonFor = useCallback(c => inquiries.filter(i => String(i.user_id) === String(c.id) && i.status === 'Won'), [inquiries])

  // Job orders per contact
  const jobsFor = useCallback(c => jobOrders.filter(jo =>
    jo.client_name === c.full_name || String(jo.client_contact_id) === String(c.id)
  ), [jobOrders])

  const jobCounts = useMemo(() => {
    const m = {}
    contacts.forEach(c => { m[c.id] = jobsFor(c).length })
    return m
  }, [contacts, jobsFor])

  const statuses = useMemo(() => [...new Set(contacts.map(c => c.status).filter(Boolean))].sort(), [contacts])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = contacts.filter(c =>
      (typeFilter === 'all' || c.type === typeFilter) &&
      (statusFilter === 'all' || c.status === statusFilter) &&
      (!q || [c.full_name, c.email, c.mobile, c.contact_code].some(v => String(v || '').toLowerCase().includes(q)))
    )
    const val = c => sort.key === 'jobs' ? (jobCounts[c.id] || 0) : String(c[sort.key] || '').toLowerCase()
    return [...list].sort((a, b) => {
      const A = val(a), B = val(b)
      const r = typeof A === 'number' ? A - B : A.localeCompare(B)
      return sort.dir === 'asc' ? r : -r
    })
  }, [contacts, search, typeFilter, statusFilter, sort, jobCounts])

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage))
  const safePage = Math.min(page, totalPages)
  const pageItems = filtered.slice((safePage - 1) * perPage, safePage * perPage)

  const onSort = key => setSort(s => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))

  const stats = { orgs: contacts.filter(c => c.type === 'organisation').length }

  const hasFilters = search || typeFilter !== 'all' || statusFilter !== 'all'
  const clearFilters = () => { setSearch(''); setTypeFilter('all'); setStatusFilter('all') }

  const handleCreate = async () => {
    const errs = {}
    const nameOk  = /^[A-Za-zÀ-ÖØ-öø-ÿ]+(['\-\s][A-Za-zÀ-ÖØ-öø-ÿ]+)*$/
    const mobile  = form.mobile.trim()
    const phone   = form.phone.trim()
    const phoneDigits = phone.replace(/\D/g, '')
    const email   = form.email.trim()

    if (!form.first_name.trim()) errs.first_name = 'First name is required.'
    else if (!nameOk.test(form.first_name.trim())) errs.first_name = 'First name must contain letters only.'

    if (form.middle_name.trim() && !nameOk.test(form.middle_name.trim())) errs.middle_name = 'Middle name must contain letters only.'

    if (!form.last_name.trim()) errs.last_name = 'Last name is required.'
    else if (!nameOk.test(form.last_name.trim())) errs.last_name = 'Last name must contain letters only.'

    if (!mobile || mobile === '+63') errs.mobile = 'Mobile number is required.'
    else if (!/^\+639\d{9}$/.test(mobile)) errs.mobile = 'Enter a valid PH mobile number (+639XXXXXXXXX).'

    // Phone (landline) is optional: only check it when something was typed
    if (phone && (phoneDigits.length < 7 || phoneDigits.length > 11)) errs.phone = 'Enter a valid phone number (e.g. 02 8123 4567), or leave it blank.'

    if (!email) errs.email = 'Email is required.'
    else if (!/^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$/.test(email)) errs.email = 'Enter a valid email address (e.g. name@example.com).'

    if (!form.province) errs.province = 'Province is required.'
    if (!form.city) errs.city = 'City / Municipality is required.'
    if (!form.barangay) errs.barangay = 'Barangay is required.'
    if (!form.house_street.trim()) errs.house_street = 'House No. & Street is required.'
    else if (form.house_street.trim().length < 3) errs.house_street = 'Enter the house number and street.'

    if (Object.keys(errs).length) { setErrors(errs); return }
    setSaving(true)
    try {
      const { province, city, barangay, house_street, ...rest } = form
      const data = await apiPost('/api/contacts/create.php', { ...rest, phone: phone || null, address: buildContactAddress(form) })
      if (!data.success) throw new Error(data.error)
      showToast('Contact created')
      setShowForm(false)
      setForm(EMPTY_FORM)
      load()
    } catch (err) { showToast(err.message || 'Failed to create contact.', 'error') }
    setSaving(false)
  }

  // Turn an account on (Active) or off (Inactive)
  const setActive = async (c, active) => {
    setSwitching(c.id)
    try {
      const d = await apiPost('/api/contacts/update.php', { id: c.id, status_id: active ? 1 : 2 })
      if (!d.success) throw new Error(d.error)
      setContacts(list => list.map(x => x.id === c.id ? { ...x, ...(d.contact || { status: active ? 'Active' : 'Inactive', status_id: active ? 1 : 2 }) } : x))
      showToast(active ? `${c.full_name} can sign in again.` : `${c.full_name} was deactivated.`)
      setConfirmOff(null)
    } catch (e) { showToast(e.message || 'Could not change the account status.', 'error') }
    setSwitching(null)
  }
  const onToggle = c => c.status === 'Active' ? setConfirmOff(c) : setActive(c, true)
  const closeConfirmOff = useCallback(() => { if (!switching) setConfirmOff(null) }, [switching])

  const closeForm = useCallback(() => { setShowForm(false); setErrors({}) }, [])
  const closeDrawer = useCallback(() => setSelected(null), [])

  const rowActions = c => (
    <div className="flex items-center justify-end">
      <button onClick={() => setSelected(c)} className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
        <Eye size={15} {...ICON} /> View
      </button>
    </div>
  )

  return (
    <div className="max-w-7xl space-y-5">
      <style>{styles}</style>
      <Toast toast={toast} />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold text-slate-900 tracking-tight">Contacts</h1>
          <p className="text-sm text-slate-500 mt-1">Clients and organisations you work with.</p>
        </div>
      </div>

      {/* Main card */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-2 border-b border-slate-100">
          <FilterDropdown
            value={typeFilter}
            onChange={setTypeFilter}
            loading={loading}
            options={[
              { value: 'all',          label: 'All contacts',  count: contacts.length,              icon: Users },
              { value: 'client',       label: 'Clients',       count: contacts.length - stats.orgs, icon: User },

            ]}
          />
          <div className="flex flex-1 items-center gap-2 sm:justify-end">
            <div className="relative flex-1 sm:max-w-xs">
              <Search size={16} {...ICON} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                className="w-full h-9 pl-9 pr-9 text-sm border border-slate-200 rounded-lg bg-white shadow-sm placeholder-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors"
                placeholder="Search name, email, mobile or code"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              {search && (
                <button onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700">
                  <X size={14} {...ICON} />
                </button>
              )}
            </div>
            <SelectBox value={statusFilter} onChange={setStatusFilter} className="w-36 flex-shrink-0">
              <option value="all">All statuses</option>
              {statuses.map(s => <option key={s} value={s}>{s}</option>)}
            </SelectBox>
            <div className="hidden sm:inline-flex p-1 rounded-lg bg-slate-100 flex-shrink-0">
              {[{ v: 'table', icon: List, label: 'Table view' }, { v: 'grid', icon: LayoutGrid, label: 'Card view' }].map(o => (
                <button key={o.v} onClick={() => setView(o.v)} title={o.label} aria-label={o.label} aria-pressed={view === o.v}
                  className={`w-7 h-7 inline-flex items-center justify-center rounded-md transition-all ${view === o.v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}>
                  <o.icon size={15} {...ICON} />
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Active filter chips */}
        {hasFilters && !loading && (
          <div className="px-5 py-2.5 flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/50 text-sm">
            <span className="text-slate-500">{filtered.length} result{filtered.length !== 1 ? 's' : ''}</span>
            {search && <Chip onRemove={() => setSearch('')}>“{search}”</Chip>}
            {typeFilter !== 'all' && <Chip onRemove={() => setTypeFilter('all')}><span className="capitalize">{typeFilter}</span></Chip>}
            {statusFilter !== 'all' && <Chip onRemove={() => setStatusFilter('all')}>{statusFilter}</Chip>}
            <button onClick={clearFilters} className="ml-auto text-sm font-medium text-emerald-700 hover:text-emerald-800">Clear all</button>
          </div>
        )}

        {/* Content */}
        {loading ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="px-5 py-3.5 flex items-center gap-3">
                <Skel className="w-9 h-9 rounded-full" />
                <div className="flex-1 space-y-2"><Skel className="h-3 w-40" /><Skel className="h-2.5 w-24" /></div>
                <Skel className="hidden md:block h-3 w-32" />
                <Skel className="h-5 w-16 rounded-md" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          hasFilters ? (
            <EmptyState icon={Search} title="No matching contacts" text="Try a different search or remove a filter."
              action={<button onClick={clearFilters} className={btnSecondary}>Clear filters</button>} />
          ) : (
            <EmptyState icon={Users} title="No contacts yet" text="Clients are added here automatically once their inquiry is marked as Won." />
          )
        ) : (
          <>
            {/* Mobile list */}
            <ul className="sm:hidden divide-y divide-slate-100">
              {pageItems.map((c, i) => (
                <li key={c.id}>
                  <button onClick={() => setSelected(c)} className="sc-rise w-full text-left px-4 py-3.5 flex items-center gap-3 active:bg-slate-50" style={{ animationDelay: `${i * 30}ms` }}>
                    <Avatar first={c.first_name} last={c.last_name} seed={c.id} size="w-10 h-10" text="text-xs" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-900 truncate">{c.full_name}</p>
                        <StatusBadge status={c.status} />
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">{c.contact_code} · {c.mobile || c.email || 'No contact info'}</p>
                    </div>
                    <ChevronRight size={16} {...ICON} className="text-slate-300 flex-shrink-0" />
                  </button>
                </li>
              ))}
            </ul>

            {view === 'table' ? (
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 bg-slate-50/80 border-b border-slate-100">
                      <SortHeader label="Contact"    sortKey="full_name" sort={sort} onSort={onSort} />
                      <SortHeader label="Type"       sortKey="type"      sort={sort} onSort={onSort} />
                      <th className="px-5 py-2.5 font-medium">Mobile / email</th>
                      <SortHeader label="Job orders" sortKey="jobs"      sort={sort} onSort={onSort} />
                      <SortHeader label="Status"     sortKey="status"    sort={sort} onSort={onSort} />
                      <th className="px-5 py-2.5 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pageItems.map((c, i) => (
                      <tr key={c.id} className="sc-rise group hover:bg-slate-50/70 transition-colors" style={{ animationDelay: `${i * 25}ms` }}>
                        <td className="px-5 py-3">
                          <button onClick={() => setSelected(c)} className="flex items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 rounded-md">
                            <Avatar first={c.first_name} last={c.last_name} seed={c.id} size="w-9 h-9" text="text-xs" />
                            <span>
                              <span className="block font-medium text-slate-900 group-hover:text-emerald-700 transition-colors whitespace-nowrap">{c.full_name}</span>
                              <span className="block text-xs text-slate-500 tabular-nums">{c.contact_code}</span>
                            </span>
                          </button>
                        </td>
                        <td className="px-5 py-3"><TypeBadge type={c.type} /></td>
                        <td className="px-5 py-3">
                          <p className="text-slate-700 tabular-nums">{c.mobile || <span className="text-slate-400">—</span>}</p>
                          {c.email && <p className="text-xs text-slate-500 truncate max-w-[220px]">{c.email}</p>}
                        </td>
                        <td className="px-5 py-3">
                          {jobCounts[c.id] ? (
                            <span className="inline-flex items-center gap-1.5 text-slate-700 tabular-nums">
                              <Briefcase size={14} {...ICON} className="text-slate-400" />{jobCounts[c.id]}
                            </span>
                          ) : <span className="text-slate-400">None</span>}
                        </td>
                        <td className="px-5 py-3"><StatusSwitch contact={c} busy={switching === c.id} onToggle={onToggle} /></td>
                        <td className="px-5 py-3">{rowActions(c)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="hidden sm:grid grid-cols-2 lg:grid-cols-3 gap-4 p-5 bg-slate-50/40">
                {pageItems.map((c, i) => (
                  <article key={c.id} className="sc-rise bg-white rounded-xl border border-slate-200 p-4 flex flex-col hover:border-slate-300 hover:shadow-md transition-all" style={{ animationDelay: `${i * 30}ms` }}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar first={c.first_name} last={c.last_name} seed={c.id} size="w-10 h-10" text="text-xs" />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{c.full_name}</p>
                          <p className="text-xs text-slate-500 tabular-nums">{c.contact_code}</p>
                        </div>
                      </div>
                      <StatusBadge status={c.status} />
                    </div>
                    <div className="mt-4 space-y-1.5 text-sm">
                      <p className="flex items-center gap-2 text-slate-600 min-w-0"><Smartphone size={14} {...ICON} className="text-slate-400 flex-shrink-0" /><span className="truncate">{c.mobile || '—'}</span></p>
                      <p className="flex items-center gap-2 text-slate-600 min-w-0"><Mail size={14} {...ICON} className="text-slate-400 flex-shrink-0" /><span className="truncate">{c.email || '—'}</span></p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between">
                      <span className="flex items-center gap-2">
                        <TypeBadge type={c.type} />
                        <span className="text-xs text-slate-500 tabular-nums">{jobCounts[c.id] || 0} job{jobCounts[c.id] === 1 ? '' : 's'}</span>
                      </span>
                      <button onClick={() => setSelected(c)} className="text-sm font-medium text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1">
                        View <ArrowRight size={14} {...ICON} />
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}

            <Pagination page={safePage} total={filtered.length} perPage={perPage} onPage={setPage} onPerPage={setPerPage} />
          </>
        )}
      </section>

      {confirmOff && (
        <ConfirmDeactivate contact={confirmOff} busy={switching === confirmOff.id} onCancel={closeConfirmOff} onConfirm={() => setActive(confirmOff, false)} />
      )}

      {selected && (
        <ContactDrawer
          contact={contacts.find(x => x.id === selected.id) || selected}
          jobOrders={jobsFor(selected)}
          won={wonFor(selected)}
          onContractSent={() => load(true)}
          showToast={showToast}
          onClose={closeDrawer}
          onOpenJobOrders={() => {
            const jos = jobsFor(selected)
            setSelected(null)
            navigate('/admin/job-orders', { state: { highlightClientId: jos[0]?.client_contact_id ?? selected.id, highlightClientName: jos[0]?.client_name ?? selected.full_name } })
          }}
        />
      )}

    </div>
  )
}

function Chip({ children, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 h-6 pl-2 pr-1 rounded-md bg-white border border-slate-200 text-xs font-medium text-slate-700">
      {children}
      <button onClick={onRemove} aria-label="Remove filter" className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={12} {...ICON} /></button>
    </span>
  )
}
// ── Contract tab: one contract per Won inquiry ─────────────────
const FILE_HOST = 'https://saddlebrown-swan-877763.hostingersite.com'
const fileUrl = p => (p ? `${FILE_HOST}/${String(p).replace(/^\/+/, '')}` : null)
const fmtPH = s => { const d = parsePH(s); return d ? fmtDay(d) : '' }

function ContractTab({ won, onSent, showToast }) {
  const [uploadFor, setUploadFor] = useState(null)
  if (!won.length) {
    return <EmptyState icon={FileText} title="No accepted inquiries" text="A contract can be sent once the client accepts the quotation (Won)." />
  }
  return (
    <>
      <ul className="space-y-2.5">
        {won.map((inq, i) => {
          const signed = !!inq.signed_at
          const sent = !!inq.contract_path
          return (
            <li key={inq.id} className="sc-rise rounded-xl border border-slate-200 p-4" style={{ animationDelay: `${i * 30}ms` }}>
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0">
                  <span className="block text-sm font-semibold text-slate-900 tabular-nums">{inq.inquiry_code}</span>
                  <span className="block text-xs text-slate-500 truncate">{inq.reason || 'Inquiry'}</span>
                </span>
                {signed
                  ? <StatusBadge status="Signed" />
                  : sent ? <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md ring-1 ring-inset text-xs font-medium bg-amber-50 text-amber-700 ring-amber-200"><Hourglass size={12} {...ICON} />Waiting for signature</span>
                  : <span className="inline-flex items-center px-2 py-0.5 rounded-md ring-1 ring-inset text-xs font-medium bg-slate-50 text-slate-600 ring-slate-200">No contract yet</span>}
              </div>

              <p className="mt-2.5 text-xs text-slate-500">
                {signed
                  ? <>Signed {inq.signed_method === 'online' ? `online by ${inq.signed_name || 'the client'}` : 'by hand (uploaded)'} on {fmtPH(inq.signed_at)}.{inq.job_order_code ? <> Job order <span className="font-medium text-slate-700">{inq.job_order_code}</span> created.</> : null}</>
                  : sent ? <>Sent {fmtPH(inq.contract_sent_at)}. The client signs it online or uploads a signed copy in My inquiries.</>
                  : <>Upload the contract (PDF). The client gets it by email and SMS.</>}
              </p>

              <div className="mt-3 flex flex-wrap gap-2">
                {sent && (
                  <a href={fileUrl(inq.contract_path)} target="_blank" rel="noreferrer"
                    className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50">
                    <Eye size={14} {...ICON} />Contract
                  </a>
                )}
                {signed && inq.signed_contract_path && (
                  <a href={fileUrl(inq.signed_contract_path)} target="_blank" rel="noreferrer"
                    className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50">
                    <PenLine size={14} {...ICON} />Signed copy
                  </a>
                )}
                {!signed && (
                  <button type="button" onClick={() => setUploadFor(inq)}
                    className={`inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg shadow-sm ${sent ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50' : 'bg-emerald-600 hover:bg-emerald-700 text-white'}`}>
                    <Upload size={14} {...ICON} />{sent ? 'Send a new contract' : 'Upload contract'}
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
      {uploadFor && (
        <ContractUploadModal inquiry={uploadFor} again={!!uploadFor.contract_path}
          onClose={() => setUploadFor(null)}
          onSent={msg => { setUploadFor(null); showToast?.(msg); onSent?.() }} />
      )}
    </>
  )
}

function ContractUploadModal({ inquiry, again, onClose, onSent }) {
  const [file, setFile] = useState(null)
  const [drag, setDrag] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef(null)

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busy, onClose])

  const pick = f => {
    setError(null)
    if (!f) return
    if (f.type !== 'application/pdf' && !/\.pdf$/i.test(f.name)) return setError('Choose a PDF file.')
    if (f.size > 10 * 1024 * 1024) return setError('The file is too big. The limit is 10 MB.')
    setFile(f)
  }
  const send = async () => {
    if (!file) return setError('Choose the contract PDF.')
    setBusy(true); setError(null)
    try {
      const fd = new FormData()
      fd.append('inquiry_id', inquiry.id)
      fd.append('contract', file)
      const res = (await api.post('/api/inquiries/contract.php', fd, { headers: { 'Content-Type': 'multipart/form-data' } })).data
      if (res?.success === false) throw new Error(res.error)
      onSent(res?.message || 'Contract sent.')
    } catch (e) { setError(e?.response?.data?.error || e?.message || 'Could not send the contract.') }
    setBusy(false)
  }

  return createPortal(
    <div className="fixed inset-0 z-[1001] flex items-center justify-center p-4">
      <div className="sc-fade absolute inset-0 bg-slate-900/20 backdrop-blur-[1px]" onClick={() => !busy && onClose()} />
      <div role="dialog" aria-modal="true" aria-labelledby="ctr-title"
        className="sc-pop relative w-full max-w-md bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/5 overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center flex-shrink-0"><FileText size={18} {...ICON} /></span>
            <div>
              <h3 id="ctr-title" className="text-lg font-semibold text-slate-900">{again ? 'Send a new contract' : 'Send contract'}</h3>
              <p className="text-sm text-slate-500 mt-0.5">{inquiry.inquiry_code} · {inquiry.full_name} · {inquiry.reason}</p>
            </div>
          </div>
          <button type="button" onClick={() => !busy && onClose()} aria-label="Close" className={iconBtn}><X size={18} {...ICON} /></button>
        </div>
        <div className="px-6 py-5 space-y-4">
          <div role="button" tabIndex={0}
            onClick={() => inputRef.current?.click()}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inputRef.current?.click() } }}
            onDragOver={e => { e.preventDefault(); setDrag(true) }}
            onDragLeave={() => setDrag(false)}
            onDrop={e => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]) }}
            className={`flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-8 text-center cursor-pointer transition-colors
              ${drag ? 'border-emerald-500 bg-emerald-50' : file ? 'border-emerald-300 bg-emerald-50/40' : 'border-slate-200 bg-slate-50 hover:border-emerald-400'}`}>
            <input ref={inputRef} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={e => { pick(e.target.files?.[0]); e.target.value = '' }} />
            {file ? (
              <>
                <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-800"><FileText size={16} {...ICON} className="text-emerald-600" />{file.name}</span>
                <span className="text-xs text-slate-400">{(file.size / 1024 / 1024).toFixed(2)} MB · click to choose another</span>
              </>
            ) : (
              <>
                <Upload size={22} {...ICON} className="text-slate-400" />
                <span className="text-sm text-slate-700">Drop the contract PDF here or <span className="font-semibold text-emerald-700">browse</span></span>
                <span className="text-xs text-slate-400">PDF only, up to 10 MB</span>
              </>
            )}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            The client gets an email with the contract attached and an SMS. They sign it online or upload a signed copy in My inquiries, and the job order is created then.
            {again && ' This replaces the contract sent earlier.'}
          </p>
          {error && <p className="flex items-center gap-1.5 text-xs text-red-600"><AlertCircle size={13} {...ICON} />{error}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/60 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className={btnSecondary}>Cancel</button>
          <button type="button" onClick={send} disabled={busy || !file} className={btnPrimary}>
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} {...ICON} />}{busy ? 'Sending…' : 'Send to client'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}