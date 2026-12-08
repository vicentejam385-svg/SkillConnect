import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { useLocation, useNavigate as useRouterNavigate } from 'react-router-dom'
import {
  Briefcase, Plus, Search, Pencil, CheckCircle2, AlertCircle, X, AlertTriangle, Filter,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronDown, ArrowUp, ArrowDown,
  ArrowUpDown, Loader2, Clock, CalendarDays, HardHat, User, Mail, Smartphone, MapPin,
  Link2, Info, Check, Lock, Hourglass, Send, UserX, Camera, Flag, ImageIcon, CalendarClock, FileText, Upload, Eye, MoreHorizontal,
} from 'lucide-react'
import api, { apiGet, apiPost, apiPut } from '../../../utils/api'
import { DEMO_MODE } from '../../../utils/demo'
import { downloadJobOrderPdf, makeJobOrderPdfFile } from '../../../utils/jobOrderPdf'
import { createPortal } from 'react-dom'
import { useAutoRefresh } from '../../../utils/useAutoRefresh'

const ICON = { strokeWidth: 1.75 }

// ── Local styles ───────────────────────────────────────────────
const styles = `
  .sc-page, .sc-page h1, .sc-page h2, .sc-page h3, .sc-page h4, .sc-page legend {
    font-family: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  }
  @keyframes sc-shimmer { 100% { transform: translateX(100%); } }
  .sc-skel { position: relative; overflow: hidden; background: #eef2f5; border-radius: 6px; }
  .sc-skel::after {
    content: ''; position: absolute; inset: 0; transform: translateX(-100%);
    background: linear-gradient(90deg, transparent, rgba(255,255,255,.8), transparent);
    animation: sc-shimmer 1.4s infinite;
  }
  @keyframes sc-rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @keyframes sc-fade { from { opacity: 0; } to { opacity: 1; } }
  @keyframes sc-pop  { from { opacity: 0; transform: translateY(10px) scale(.98); } to { opacity: 1; transform: none; } }
  .sc-rise { animation: sc-rise .4s cubic-bezier(.2,.7,.2,1) both; }
  .sc-fade { animation: sc-fade .2s ease both; }
  .sc-pop  { animation: sc-pop .25s cubic-bezier(.2,.7,.2,1) both; }
  .sc-bar  { transition: width .9s cubic-bezier(.2,.7,.2,1); }
  @media (prefers-reduced-motion: reduce) {
    .sc-skel::after, .sc-rise, .sc-fade, .sc-pop { animation: none; }
    .sc-bar { transition: none; }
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

// ── Helpers ────────────────────────────────────────────────────
const parseDay = s => { if (!s) return null; const d = new Date(String(s).slice(0, 10) + 'T00:00'); return isNaN(d) ? null : d }
const fmtDay = (s, opts = { month: 'short', day: 'numeric', year: 'numeric' }) => { const d = parseDay(s); return d ? d.toLocaleDateString(undefined, opts) : '—' }
const DAY = 86400000

function periodInfo(jo, today) {
  const s = parseDay(jo.start_date), e = parseDay(jo.end_date)
  if (!s || !e || !today) return null
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const total = Math.max(1, (e - s) / DAY)
  if (t < s) { const d = Math.round((s - t) / DAY); return { pct: 0, label: d === 0 ? 'Starts today' : `Starts in ${d}d`, tone: 'text-slate-500', bar: 'bg-slate-300' } }
  if (t > e) return { pct: 100, label: 'Ended', tone: 'text-slate-400', bar: 'bg-slate-300' }
  const left = Math.round((e - t) / DAY)
  return { pct: Math.min(100, ((t - s) / DAY / total) * 100), label: left === 0 ? 'Ends today' : `${left}d left`, tone: left <= 3 ? 'text-amber-700' : 'text-emerald-700', bar: left <= 3 ? 'bg-amber-400' : 'bg-emerald-500' }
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
function Avatar({ name, size = 'w-7 h-7', text = 'text-[10px]' }) {
  if (!name) return <div className={`${size} rounded-full border border-dashed border-slate-300 flex-shrink-0`} />
  const ini = name.split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase()
  return <div className={`${size} ${text} rounded-full ring-1 flex items-center justify-center font-semibold flex-shrink-0 ${AVATAR_TONES[(name.charCodeAt(0) || 0) % AVATAR_TONES.length]}`}>{ini}</div>
}

const STATUS = {
  'Pending':      ['bg-yellow-50 text-yellow-800 ring-yellow-200',    'bg-yellow-500',  '#eab308'],
  'Under Review': ['bg-violet-50 text-violet-700 ring-violet-200',    'bg-violet-500',  '#8b5cf6'],
  'On Hold':      ['bg-orange-50 text-orange-700 ring-orange-200',    'bg-orange-500',  '#f97316'],
  'Active':       ['bg-emerald-50 text-emerald-700 ring-emerald-200', 'bg-emerald-500', '#10b981'],
  'Scheduled':    ['bg-cyan-50 text-cyan-700 ring-cyan-200',          'bg-cyan-500',    '#06b6d4'],
  'In Progress':  ['bg-amber-50 text-amber-700 ring-amber-200',       'bg-amber-500',   '#f59e0b'],
  'Complete':     ['bg-blue-50 text-blue-700 ring-blue-200',          'bg-blue-500',    '#3b82f6'],
  'Completed':    ['bg-blue-50 text-blue-700 ring-blue-200',          'bg-blue-500',    '#3b82f6'],
  'Cancelled':    ['bg-red-50 text-red-700 ring-red-200',             'bg-red-500',     '#ef4444'],
}

function StatusBadge({ status }) {
  const [cls, dot] = STATUS[status] || ['bg-gray-50 text-gray-600 ring-gray-200', 'bg-gray-400']
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ring-1 ring-inset text-xs font-medium whitespace-nowrap ${cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />{status || '—'}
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

function Notice({ tone = 'info', icon: Icon = Info, children, action }) {
  const tones = {
    info:    'bg-sky-50 border-sky-200 text-sky-800 [&>svg]:text-sky-500',
    success: 'bg-emerald-50 border-emerald-200 text-emerald-800 [&>svg]:text-emerald-500',
    warning: 'bg-amber-50 border-amber-200 text-amber-800 [&>svg]:text-amber-500',
    error:   'bg-red-50 border-red-200 text-red-700 [&>svg]:text-red-500',
  }
  return (
    <div className={`flex items-start gap-2.5 px-3.5 py-3 rounded-lg border text-sm ${tones[tone]}`}>
      <Icon size={16} {...ICON} className="flex-shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  )
}

const btnPrimary = 'inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-60'
const btnSecondary = 'inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-60'
const iconBtn = 'inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500'

// ── Job offers: a job with no worker is sent to every matching worker; the first to accept gets it
const parseServerTime = s => (s ? new Date(String(s).replace(' ', 'T') + '+08:00') : null)

function offerView(jo) {
  if (!jo || jo.worker_name || !jo.offer_state) return null
  const sent = Number(jo.offers_sent || 0)
  const declined = Number(jo.offers_declined || 0)
  switch (jo.offer_state) {
    case 'waiting': {
      const ms = (parseServerTime(jo.offer_expires_at)?.getTime() || 0) - Date.now()
      const h = Math.max(0, Math.ceil(ms / 3600000))
      return {
        key: 'waiting', icon: Hourglass, tone: 'text-emerald-600',
        short: h <= 1 ? 'Waiting · under 1h left' : `Waiting · ${h}h left`,
        text: `Sent to ${sent} matching worker${sent === 1 ? '' : 's'}${declined ? ` (${declined} not interested)` : ''}. The first to accept gets the job. Open for ${h <= 1 ? 'less than an hour' : `${h} more hours`}.`,
      }
    }
    case 'expired':
      return { key: 'expired', icon: Clock, tone: 'text-slate-500', short: 'No one accepted',
        text: `No worker accepted within 24 hours${sent ? ` (sent to ${sent})` : ''}. You can pick a worker now.` }
    case 'all_declined':
      return { key: 'all_declined', icon: UserX, tone: 'text-slate-500', short: 'All not interested',
        text: `All ${sent} matching worker${sent === 1 ? '' : 's'} said Not interested. You can pick a worker now.` }
    case 'no_match':
      return { key: 'no_match', icon: UserX, tone: 'text-slate-500', short: 'No matching worker',
        text: 'No worker matches this job right now (same specialization, Active, valid license and free on these dates). You can pick a worker now.' }
    case 'not_sent':
      return { key: 'not_sent', icon: Send, tone: 'text-slate-500', short: 'Not sent yet',
        text: 'Pick a start date and save. The job will be sent to every matching worker, and the first to accept gets it. To choose the worker yourself, pick the start date first, then the worker.' }
    default:
      return null
  }
}

function OfferPanel({ offer, willSend, resend }) {
  const box = 'mt-3 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-700'

  if (willSend) {
    return (
      <div className={box}>
        <Send size={16} {...ICON} className="text-emerald-600 flex-shrink-0 mt-0.5" />
        <p className="flex-1 min-w-0">
          {resend ? 'Saving sends this job again with the new terms. ' : 'Saving sends this job to every matching worker. '}
          <span className="text-slate-500">Workers match when they have the same specialization, an Active account, a valid license and no other job on these dates. The first to accept gets it.</span>
        </p>
      </div>
    )
  }
  if (!offer) return null
  const Icon = offer.icon
  return (
    <div className={box}>
      <Icon size={16} {...ICON} className={`${offer.tone} flex-shrink-0 mt-0.5`} />
      <div className="flex-1 min-w-0">
        <p>{offer.text}</p>
      </div>
    </div>
  )
}

function Toast({ toast }) {
  if (!toast) return null
  const ok = toast.type === 'success'
  return (
    <div className="sc-pop fixed top-6 right-6 z-[1000] flex items-center gap-2.5 pl-3 pr-4 py-3 rounded-xl bg-white border border-slate-200 shadow-lg text-sm text-slate-700 max-w-sm">
      <span className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${ok ? 'bg-emerald-50 text-emerald-600' : 'bg-red-50 text-red-600'}`}>
        {ok ? <CheckCircle2 size={16} {...ICON} /> : <AlertCircle size={16} {...ICON} />}
      </span>
      {toast.msg}
    </div>
  )
}


function SelectBox({ value, onChange, children, className = '' }) {
  return (
    <div className={`relative ${className}`}>
      <select value={value} onChange={e => onChange(e.target.value)}
        className="appearance-none w-full h-9 pl-3 pr-8 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 shadow-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 cursor-pointer">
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
    <th className={`px-3 py-2.5 font-medium ${className}`}>
      <button onClick={() => onSort(sortKey)} className={`inline-flex items-center gap-1 rounded hover:text-slate-900 ${active ? 'text-slate-900' : ''}`}>
        {label}<Icon size={12} {...ICON} className={active ? 'text-emerald-600' : 'text-slate-300'} />
      </button>
    </th>
  )
}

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
        <span className="tabular-nums"><span className="font-medium text-slate-800">{from}–{to}</span> of <span className="font-medium text-slate-800">{total}</span></span>
      </div>
      <nav aria-label="Pagination" className="inline-flex rounded-lg border border-slate-200 bg-white shadow-sm overflow-hidden divide-x divide-slate-200">
        <button className={`${cell} text-slate-500 hover:bg-slate-50`} onClick={() => onPage(1)} disabled={page === 1} aria-label="First page"><ChevronsLeft size={16} {...ICON} /></button>
        <button className={`${cell} text-slate-500 hover:bg-slate-50`} onClick={() => onPage(page - 1)} disabled={page === 1} aria-label="Previous page"><ChevronLeft size={16} {...ICON} /></button>
        <span className={`${cell} sm:hidden text-slate-600 px-3`}>Page {page} of {totalPages}</span>
        {pages.map((p, i) => p === '…'
          ? <span key={`e${i}`} className={`${cell} hidden sm:inline-flex text-slate-400`}>…</span>
          : <button key={p} onClick={() => onPage(p)} aria-current={p === page ? 'page' : undefined}
              className={`${cell} hidden sm:inline-flex tabular-nums ${p === page ? 'bg-emerald-50 text-emerald-700 font-semibold' : 'text-slate-600 hover:bg-slate-50'}`}>{p}</button>
        )}
        <button className={`${cell} text-slate-500 hover:bg-slate-50`} onClick={() => onPage(page + 1)} disabled={page === totalPages} aria-label="Next page"><ChevronRight size={16} {...ICON} /></button>
        <button className={`${cell} text-slate-500 hover:bg-slate-50`} onClick={() => onPage(totalPages)} disabled={page === totalPages} aria-label="Last page"><ChevronsRight size={16} {...ICON} /></button>
      </nav>
    </div>
  )
}


function StatusDropdown({ options, value, onChange, loading }) {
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
        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${current.dot || 'bg-slate-300'}`} />
        <span className="flex-1 min-w-0 font-medium text-slate-800 truncate">{current.label}</span>
        <span className="text-xs tabular-nums px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{loading ? '·' : current.count}</span>
        <ChevronDown size={15} {...ICON} className={`text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul role="listbox" className="sc-pop absolute left-0 right-0 top-full mt-1.5 z-30 bg-white rounded-xl border border-slate-200 shadow-xl ring-1 ring-slate-900/5 p-1">
          {options.map(o => {
            const on = o.value === value
            return (
              <li key={o.value || 'all'}>
                <button
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => { onChange(o.value); setOpen(false) }}
                  className={`w-full h-9 px-2.5 flex items-center gap-2.5 rounded-lg text-sm text-left transition-colors ${on ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700 hover:bg-slate-50'}`}
                >
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${o.dot || 'bg-slate-300'}`} />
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

function Chip({ children, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 h-6 pl-2 pr-1 rounded-md bg-white border border-slate-200 text-xs font-medium text-slate-700">
      {children}
      <button onClick={onRemove} aria-label="Remove filter" className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={12} {...ICON} /></button>
    </span>
  )
}

function PeriodCell({ jo, today }) {
  if (!jo.start_date || !jo.end_date) return <span className="text-slate-400">No dates</span>
  const info = ['Complete', 'Completed', 'Cancelled'].includes(jo.status) ? null : periodInfo(jo, today)
  return (
    <div className="min-w-0">
      <p className="text-slate-700 tabular-nums text-[13px] leading-tight">{fmtDay(jo.start_date, { month: 'short', day: 'numeric' })} – {fmtDay(jo.end_date)}</p>
      {info && (
        <div className="mt-1.5 flex items-center gap-2">
          <div className="flex-1 h-1 rounded-full bg-slate-100 overflow-hidden"><div className={`sc-bar h-full rounded-full ${info.bar}`} style={{ width: `${info.pct}%` }} /></div>
          <span className={`text-[11px] font-medium whitespace-nowrap ${info.tone}`}>{info.label}</span>
        </div>
      )}
    </div>
  )
}

// ── Status groups for the tabs ─────────────────────────────────
const GROUPS = {
  review:    ['Pending', 'Under Review'],
  hold:      ['On Hold'],
  running:   ['Active', 'Scheduled', 'In Progress'],
  done:      ['Complete', 'Completed'],
  cancelled: ['Cancelled'],
}

// ── Job statuses & flow (unchanged) ────────────────────────────
// Scheduled is set automatically when a worker is assigned, and In Progress on the
// worker's first photo. Active is an old status kept only for existing job orders.
const JO_STATUSES = [
  { id: 16, l: 'Pending',      next: [20, 23] },
  { id: 20, l: 'Under Review', next: [19, 23] },
  { id: 19, l: 'On Hold',      next: [20, 23] },
  { id: 17, l: 'Active',       next: [21, 23] },
  { id: 21, l: 'Scheduled',    next: [22, 19, 23] },
  { id: 22, l: 'In Progress',  next: [18, 19, 23] },
  { id: 18, l: 'Complete',     next: [] },
  { id: 23, l: 'Cancelled',    next: [] },
]

const API_HOST = 'https://saddlebrown-swan-877763.hostingersite.com'

// What needs attention on a job order (flags come from list.php)
const FLAG = {
  past_end:         { label: 'Past end date',         cls: 'bg-red-50 text-red-700 ring-red-200' },
  awaiting_confirm: { label: 'Finished · to confirm', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200' },
  issue:            { label: 'Not finished yet',      cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  visit_pick_date:  { label: 'Pick visit date',       cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
}
function FlagBadges({ jo }) {
  const flags = (jo.flags || []).filter(k => FLAG[k])
  if (!flags.length) return null
  return (
    <span className="flex flex-wrap gap-1 mt-1">
      {flags.map(k => (
        <span key={k}
          className={`inline-flex items-center h-5 px-1.5 rounded text-[11px] font-medium ring-1 ring-inset whitespace-nowrap ${FLAG[k].cls}`}>
          {FLAG[k].label}{k === 'awaiting_confirm' && (jo.flags || []).includes('customer_slow') ? ' · 3+ days' : ''}
        </span>
      ))}
    </span>
  )
}

// ── Job Orders Page ────────────────────────────────────────────
export default function JobOrdersPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const highlightInquiryCode = location.state?.highlightInquiryCode || null
  const highlightClientName  = location.state?.highlightClientName  || null
  const highlightClientId    = location.state?.highlightClientId    || null

  const [jobOrders,      setJobOrders]      = useState([])
  const [contacts,       setContacts]       = useState([])
  const [contracts,      setContracts]      = useState([])
  const [inquiries,      setInquiries]      = useState([])
  const [serviceDefaults, setServiceDefaults] = useState([]) // [{ service, default_contract_type_id, default_contract_type }]
  const [qualified,      setQualified]      = useState({})  // { 'electrical': { workerId: 'TESDA NC II …' } } related licenses / certificates
  const [search,        setSearch]         = useState('')
  const [filterStatus,   setFilterStatus]   = useState('')
  const [filterContract, setFilterContract] = useState('')
  const [sort,           setSort]           = useState({ key: 'job_order_code', dir: 'desc' })
  const [loading,        setLoading]        = useState(true)
  const [showForm,       setShowForm]       = useState(false)
  const [editTarget,     setEditTarget]     = useState(null)
  const [saving,         setSaving]         = useState(false)
  const [toast,          setToast]          = useState(null)
  const [page,           setPage]           = useState(1)
  const [perPage,        setPerPage]        = useState(10)
  const [today,          setToday]          = useState(null)
  const emptyForm = { worker_contact_id: '', client_contact_id: '', inquiry_id: '', contract_type_id: '', description: '', start_date: '', end_date: '', status_id: '16', _usedStatuses: [16] }
  const [form, setForm] = useState(emptyForm)
  const drafts  = useRef({})     // unsaved changes per job order ('new' for a new one)
  const initial = useRef(null)   // the form as it was when the popup opened
  const [hasDraft, setHasDraft] = useState(false)

  const showToast = (msg, type = 'success') => { setToast({ msg, type }); setTimeout(() => setToast(null), 3500) }
  const [reportFor, setReportFor] = useState(null)   // Complete job order to send the completion report for
  const f = (key, val) => setForm(p => ({ ...p, [key]: val }))

  // ── Availability helpers (unchanged)
  const ACTIVE = ['Pending', 'Under Review', 'Active', 'Scheduled', 'In Progress']

  const isWorkerAvailable = (workerId, startDate, endDate, excludeJobOrderId = null) => {
    if (!workerId || !startDate || !endDate) return true
    const newStart = new Date(startDate), newEnd = new Date(endDate)
    return !jobOrders.some(jo => {
      if (excludeJobOrderId && jo.id === excludeJobOrderId) return false
      if (!ACTIVE.includes(jo.status)) return false
      if (String(jo.worker_contact_id) !== String(workerId)) return false
      if (!jo.start_date || !jo.end_date) return false
      return newStart <= new Date(jo.end_date) && newEnd >= new Date(jo.start_date)
    })
  }

  const getConflictingJobOrder = (workerId, startDate, endDate, excludeJobOrderId = null) => {
    if (!workerId || !startDate || !endDate) return null
    const newStart = new Date(startDate), newEnd = new Date(endDate)
    return jobOrders.find(jo => {
      if (excludeJobOrderId && jo.id === excludeJobOrderId) return false
      if (!ACTIVE.includes(jo.status)) return false
      if (String(jo.worker_contact_id) !== String(workerId)) return false
      if (!jo.start_date || !jo.end_date) return false
      return newStart <= new Date(jo.end_date) && newEnd >= new Date(jo.start_date)
    })
  }

  const getWorkerBusyRanges = (workerId, excludeJobOrderId = null) =>
    jobOrders
      .filter(jo => {
        if (excludeJobOrderId && jo.id === excludeJobOrderId) return false
        if (!ACTIVE.includes(jo.status)) return false
        if (String(jo.worker_contact_id) !== String(workerId)) return false
        return !!(jo.start_date && jo.end_date)
      })
      .map(jo => ({ start: jo.start_date, end: jo.end_date, code: jo.job_order_code }))

  const getWorkerNextAvailable = (workerId, excludeJobOrderId = null) => {
    const ranges = getWorkerBusyRanges(workerId, excludeJobOrderId)
    if (ranges.length === 0) return null
    const sorted = [...ranges].sort((a, b) => new Date(a.end) - new Date(b.end))
    const next = new Date(sorted[sorted.length - 1].end)
    next.setDate(next.getDate() + 1)
    return next.toISOString().slice(0, 10)
  }

  // ── Load (all job orders, so conflict checks see every worker booking)
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const [joData, cData, ctData, inqData, qData] = await Promise.all([
        apiGet('/api/job-orders/list.php', { per_page: 500 }),
        apiGet('/api/contacts/list.php',   { per_page: 500 }),
        apiGet('/api/config/contract-types.php'),
        apiGet('/api/inquiries/list.php',  { per_page: 500 }),
        apiGet('/api/licenses/qualified-workers.php').catch(() => ({ services: {} })),
      ])
      setQualified(qData?.services || {})
      setJobOrders(joData.job_orders     || [])
      setServiceDefaults(joData.service_defaults || [])
      setContacts(cData.contacts         || [])
      setContracts(ctData.contract_types || [])
      setInquiries(inqData.inquiries     || [])
    } catch { if (!quiet) showToast('Failed to load job orders.', 'error') }
    setLoading(false)
  }, [])

  useEffect(() => {
    fetch('https://saddlebrown-swan-877763.hostingersite.com/backend/api/time/now.php')
      .then(r => r.json())
      .then(data => { if (data?.datetime) setToday(new Date(data.datetime)); else throw new Error('No datetime') })
      .catch(() => setToday(new Date()))
  }, [])

  useEffect(() => { load() }, [load])
  useAutoRefresh(() => load(true))   // new data shows up without refreshing the tab

  // Opened from the notification bell -> open that job order's edit popup
  const openJobOrderId = location.state?.openJobOrderId
  useEffect(() => {
    if (!openJobOrderId || loading) return
    const jo = jobOrders.find(j => String(j.id) === String(openJobOrderId))
    if (jo) openEdit(jo)
    else showToast('That job order could not be found.', 'error')
    navigate('/admin/job-orders', { replace: true, state: {} })
  }, [openJobOrderId, location.key, loading, jobOrders]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setPage(1) }, [search, filterStatus, filterContract, perPage])

  const workers = contacts.filter(c => c.type === 'worker')
  const clients = contacts.filter(c => c.type === 'client' || c.type === 'organisation')

  // ── Derived list
  const scoped = useMemo(() => highlightInquiryCode
    ? jobOrders.filter(jo => jo.inquiry_code === highlightInquiryCode)
    : highlightClientName
      ? jobOrders.filter(jo => jo.client_name === highlightClientName || String(jo.client_contact_id) === String(highlightClientId))
      : jobOrders,
  [jobOrders, highlightInquiryCode, highlightClientName, highlightClientId])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = scoped.filter(jo =>
      (!filterStatus || GROUPS[filterStatus]?.includes(jo.status)) &&
      (!filterContract || jo.contract_type === filterContract) &&
      (!q || [jo.job_order_code, jo.worker_name, jo.client_name, jo.description, jo.contract_type, jo.inquiry_code].some(v => String(v || '').toLowerCase().includes(q)))
    )
    const val = jo => sort.key === 'start_date' ? (parseDay(jo.start_date)?.getTime() || 0) : String(jo[sort.key] || '').toLowerCase()
    return [...list].sort((a, b) => {
      const A = val(a), B = val(b)
      const r = typeof A === 'number' ? A - B : A.localeCompare(B, undefined, { numeric: true })
      return sort.dir === 'asc' ? r : -r
    })
  }, [scoped, search, filterStatus, filterContract, sort])

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage))
  const safePage = Math.min(page, totalPages)
  const pageItems = filtered.slice((safePage - 1) * perPage, safePage * perPage)
  const onSort = key => setSort(s => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))
  const hasFilters = search || filterStatus || filterContract
  const clearFilters = () => { setSearch(''); setFilterStatus(''); setFilterContract('') }

  // ── Suggested contract per service (set in specializations.default_contract_type_id)
  // Estimated contract range of a service: { min, max } contract rows, or null
  const contractRange = (service) => {
    const row = service && serviceDefaults.find(s => String(s.service).toLowerCase() === String(service).toLowerCase())
    if (!row?.min_contract_type_id || !row?.max_contract_type_id) return null
    return { minId: Number(row.min_contract_type_id), maxId: Number(row.max_contract_type_id), minName: row.min_contract_type, maxName: row.max_contract_type }
  }
  // Service of a job order (same rule as the edit form)
  const jobService = jo => jo.service || inquiries.find(inq => String(inq.id) === String(jo.inquiry_id))?.reason || jo.description || ''
  const jobRangeText = jo => { const r = contractRange(jobService(jo)); return r ? `${r.minName} – ${r.maxName}` : '' }

  const suggestedContractId = (service) => {
    if (!service || contractRange(service)) return ''   // services with an estimate: the end date decides the contract
    const row = serviceDefaults.find(s => String(s.service).toLowerCase() === String(service).toLowerCase())
    return row?.default_contract_type_id ? String(row.default_contract_type_id) : ''
  }

  // ── Form helpers (unchanged logic)
  const handleClientChange = (clientId) => {
    f('client_contact_id', clientId)
    if (!clientId) { f('description', ''); f('_client_mobile', ''); f('_client_email', ''); f('_client_address', ''); return }
    const client = clients.find(c => String(c.id) === String(clientId))
    if (client) {
      const linked = inquiries.find(inq => String(inq.contact_id) === String(clientId) && inq.status === 'Won')
      f('description', (linked?.reason === 'Other' ? linked?.description : linked?.reason) || linked?.description || '')
      f('inquiry_id',  linked?.id || '')
      f('_client_mobile',  client.mobile  || '')
      f('_client_email',   client.email   || '')
      f('_client_address', client.address || '')

      // Pre-select the suggested contract for this service (only if none picked yet)
      const service   = linked?.reason || ''
      const suggested = suggestedContractId(service)
      setForm(p => {
        if (p.contract_type_id || !suggested) return p
        const ct  = contracts.find(c => String(c.id) === suggested)
        const end = ct && p.start_date ? calcEndDate(p.start_date, ct.name) : ''
        return { ...p, contract_type_id: suggested, _contract_suggested: true, _service: service, ...(end ? { end_date: end } : {}) }
      })
    }
  }

  // Contracts count working days only (Mon–Fri, no holidays), so a 1-month job still gets its full working days:
  // 1 Day = 1, 1 Week = 5, 1 Month = 22, 1 Year = 264 working days. The end date is that many working days after the start.
  const calcEndDate = (startDate, contractName) => {
    if (!startDate || !contractName) return ''
    const m = String(contractName).match(/^\s*(\d+)\s*(day|week|month|year)s?\s*(\+\+)?\s*$/i)
    if (!m) return ''
    const n = Number(m[1]) * ({ day: 1, week: 5, month: 22, year: 264 })[m[2].toLowerCase()]
    const d = new Date(String(startDate).slice(0, 10) + 'T00:00:00')
    if (isNaN(d)) return ''
    const hol = HOLIDAY_CACHE || {}
    for (let count = 0, guard = 0; count < n && guard < 4000; guard++) {
      d.setDate(d.getDate() + 1)
      const k = ymd(d)
      if (d.getDay() !== 0 && d.getDay() !== 6 && !hol[k]) count++
    }
    return ymd(d)
  }

  // What is saved in the database right now (used to tell if anything was changed)
  const saved = useRef(null)
  const openWith = (key, fresh, savedValues = fresh) => {
    initial.current = fresh
    saved.current = savedValues
    const draft = drafts.current[key]
    setForm(draft || fresh)
    setHasDraft(!!draft)
    setShowForm(true)
  }


  const openEdit = (jo) => {
    setEditTarget(jo)
    const worker   = contacts.find(c => c.type === 'worker' && (c.full_name === jo.worker_name || c.contact_code === jo.worker_contact_code))
    const client   = clients.find(c => (c.full_name === jo.client_name || c.contact_code === jo.client_contact_code))
    const contract = contracts.find(ct => ct.name === jo.contract_type)
    const status   = JO_STATUSES.find(s => s.l === jo.status)
    const linkedInquiry = inquiries.find(inq => String(inq.id) === String(jo.inquiry_id))
    // No contract yet -> pre-select the suggested contract for this service
    const service   = jo.service || linkedInquiry?.reason || jo.description || ''
    const suggested = contract?.id || contractRange(service) ? '' : (jo.default_contract_type_id ? String(jo.default_contract_type_id) : suggestedContractId(service))
    const fresh = {
      worker_contact_id: worker?.id    || '',
      client_contact_id: client?.id    || '',
      inquiry_id:        jo.inquiry_id  || '',
      contract_type_id:  contract?.id   || suggested || '',
      _contract_suggested: !contract?.id && !!suggested,
      _service:          service,
      description: jo.description || (linkedInquiry?.reason === 'Other' ? linkedInquiry?.description : linkedInquiry?.reason) || linkedInquiry?.description || '',
      start_date:        jo.start_date  || '',
      end_date:          jo.end_date    || '',
      status_id:         status?.id     || '16',
      _client_mobile:    client?.mobile  || '',
      _client_email:     client?.email   || '',
      _client_address:   client?.address || '',
      _inquiry_code:     linkedInquiry?.inquiry_code || '',
      _inquiry_reason:   linkedInquiry?.reason || '',
      _inquiry_description: linkedInquiry?.reason === 'Other' ? (linkedInquiry?.description || '') : '',
    }
    openWith(jo.id, fresh, { ...fresh, contract_type_id: contract?.id || '' })
  }

  const closeForm = useCallback(() => {
    if (saving) return
    const key = editTarget?.id ?? 'new'
    if (JSON.stringify(form) !== JSON.stringify(initial.current)) drafts.current[key] = form
    else delete drafts.current[key]
    setShowForm(false); setEditTarget(null)
  }, [saving, editTarget, form])

  const discardDraft = () => {
    delete drafts.current[editTarget?.id ?? 'new']
    setForm(initial.current)
    setHasDraft(false)
  }

  const handleSave = async () => {
    if (form.worker_contact_id && form.start_date && form.end_date) {
      if (!isWorkerAvailable(form.worker_contact_id, form.start_date, form.end_date, editTarget?.id)) {
        const conflict = getConflictingJobOrder(form.worker_contact_id, form.start_date, form.end_date, editTarget?.id)
        showToast(`Worker is not available. Conflict with ${conflict?.job_order_code || 'another job order'}`, 'error')
        return
      }
    }

    setSaving(true)
    try {
      const res = editTarget
        ? await apiPut('/api/job-orders/update.php', { id: editTarget.id, ...form })
        : await apiPost('/api/job-orders/create.php', form)
      if (!res.success) throw new Error(res.error)
      delete drafts.current[editTarget?.id ?? 'new']
      const movedToScheduled = res.job_order?.status === 'Scheduled' && editTarget?.status !== 'Scheduled'
      const done = (editTarget ? 'Job order updated' : 'Job order created') + (movedToScheduled ? ' and moved to Scheduled' : '')
      const sentTo = res.offer?.sent
      showToast(
        typeof sentTo === 'number'
          ? (sentTo > 0
              ? `Saved and sent to ${sentTo} matching worker${sentTo === 1 ? '' : 's'}.`
              : 'Saved. No worker matches this job right now, so you can pick one yourself.')
          : (res.offer?.assigned || (!editTarget && form.worker_contact_id))
            ? `${done}. The worker has been notified.${res.visit?.ok ? ' The site visit date was sent to the customer.' : res.visit?.reason === 'no_free_day' ? ' No free weekday for the site visit, so please plan it yourself.' : ''}`
            : done
      )
      setSaving(false); setShowForm(false); setEditTarget(null); setForm(emptyForm); load()
    } catch (err) { showToast(err.message || 'Failed to save job order.', 'error'); setSaving(false) }
  }

  // Confirm the worker's "Mark as finished" (or say it is not done yet)
  const confirmJob = async (jo, action, note = '') => {
    try {
      const res = await apiPost('/api/job-orders/confirm.php', { id: jo.id, action, note })
      if (res?.success === false) throw new Error(res.error)
      showToast(res?.message || (action === 'confirm' ? 'Job order is complete.' : 'The worker has been told.'))
      delete drafts.current[jo.id]
      setShowForm(false); setEditTarget(null); setForm(emptyForm); load()
      return true
    } catch (err) {
      showToast(err.message || 'Could not update the job order.', 'error')
      return false
    }
  }

  const groupCount = g => scoped.filter(jo => GROUPS[g].includes(jo.status)).length
  const groupLabel = { review: 'Needs review', hold: 'On hold', running: 'Running', done: 'Completed', cancelled: 'Cancelled' }

  return (
    <div className="sc-page max-w-7xl space-y-5">
      <style>{styles}</style>
      <Toast toast={toast} />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold text-slate-900 tracking-tight">Job orders</h1>
          <p className="text-sm text-slate-500 mt-1">Assign workers to client projects and track each job from review to completion.</p>
        </div>
      </div>

      {(highlightInquiryCode || highlightClientName) && (
        <Notice tone="info" icon={Filter}
          action={<button onClick={() => navigate('/admin/job-orders', { replace: true, state: {} })} className="text-sm font-medium text-sky-800 hover:underline underline-offset-2 whitespace-nowrap">Show all</button>}>
          {highlightInquiryCode
            ? <>Showing the job order for inquiry <span className="font-semibold">{highlightInquiryCode}</span>.</>
            : <>Showing job orders for <span className="font-semibold">{highlightClientName}</span>.</>}
        </Notice>
      )}

      {/* Table card */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        {/* Toolbar */}
        <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-2 border-b border-slate-100">
          <StatusDropdown
            value={filterStatus}
            onChange={setFilterStatus}
            loading={loading}
            options={[
              { value: '',          label: 'All statuses', count: scoped.length },
              { value: 'review',    label: 'Needs review', count: groupCount('review'),    dot: 'bg-violet-500' },
              { value: 'running',   label: 'Running',      count: groupCount('running'),   dot: 'bg-amber-500' },
              { value: 'hold',      label: 'On hold',      count: groupCount('hold'),      dot: 'bg-orange-500' },
              { value: 'done',      label: 'Completed',    count: groupCount('done'),      dot: 'bg-blue-500' },
              { value: 'cancelled', label: 'Cancelled',    count: groupCount('cancelled'), dot: 'bg-red-500' },
            ]}
          />
          <div className="flex flex-1 items-center gap-2 sm:justify-end">
            <div className="relative flex-1 sm:max-w-xs">
              <Search size={16} {...ICON} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                className="w-full h-9 pl-9 pr-9 text-sm border border-slate-200 rounded-lg bg-white shadow-sm placeholder-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                placeholder="Search code, client, worker or project"
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
              {search && <button onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700"><X size={14} {...ICON} /></button>}
            </div>
            <SelectBox value={filterContract} onChange={setFilterContract} className="w-40 flex-shrink-0">
              <option value="">All contracts</option>
              {contracts.map(ct => <option key={ct.id} value={ct.name}>{ct.name}</option>)}
            </SelectBox>
          </div>
        </div>

        {hasFilters && !loading && (
          <div className="px-5 py-2.5 flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/50 text-sm">
            <span className="text-slate-500">{filtered.length} result{filtered.length !== 1 ? 's' : ''}</span>
            {search && <Chip onRemove={() => setSearch('')}>“{search}”</Chip>}
            {filterStatus && <Chip onRemove={() => setFilterStatus('')}>{groupLabel[filterStatus]}</Chip>}
            {filterContract && <Chip onRemove={() => setFilterContract('')}>{filterContract}</Chip>}
            <button onClick={clearFilters} className="ml-auto text-sm font-medium text-emerald-700 hover:text-emerald-800">Clear all</button>
          </div>
        )}

        {loading ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="px-5 py-3.5 flex items-center gap-3">
                <Skel className="w-9 h-9 rounded-lg" />
                <div className="w-40 space-y-2"><Skel className="h-3 w-20" /><Skel className="h-2.5 w-28" /></div>
                <Skel className="w-7 h-7 rounded-full" /><Skel className="h-3 w-24" />
                <Skel className="hidden md:block h-3 w-28 ml-auto" /><Skel className="h-5 w-20 rounded-md" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          hasFilters
            ? <EmptyState icon={Search} title="No matching job orders" text="Try a different search or remove a filter." action={<button onClick={clearFilters} className={btnSecondary}>Clear filters</button>} />
            : <EmptyState icon={Briefcase}
                title={highlightInquiryCode ? 'No job order for this inquiry yet' : highlightClientName ? `No job orders for ${highlightClientName}` : 'No job orders yet'}
                text="A job order is created when you mark an inquiry as won on the Inquiries page." />
        ) : (
          <>
            {/* Mobile list */}
            <ul className="lg:hidden divide-y divide-slate-100">
              {pageItems.map((jo, i) => (
                <li key={jo.id}>
                  <button onClick={() => openEdit(jo)} className="sc-rise w-full text-left px-4 py-3.5 flex items-start gap-3 active:bg-slate-50" style={{ animationDelay: `${i * 30}ms` }}>
                    <span className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100 flex items-center justify-center flex-shrink-0"><Briefcase size={17} {...ICON} /></span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-slate-900">{jo.job_order_code}</p>
                        <StatusBadge status={jo.status} />
                      </div>
                      <FlagBadges jo={jo} />
                      <p className="text-xs text-slate-600 truncate mt-0.5">{jo.description || 'No description'} · {jo.client_name || '—'}</p>
                      <p className="text-xs text-slate-400 mt-0.5">{jo.worker_name || offerView(jo)?.short || 'No worker yet'} · {jo.start_date && jo.end_date ? `${fmtDay(jo.start_date, { month: 'short', day: 'numeric' })} – ${fmtDay(jo.end_date)}` : 'Not scheduled'}</p>
                    </div>
                    <ChevronRight size={16} {...ICON} className="text-slate-300 mt-3 flex-shrink-0" />
                  </button>
                </li>
              ))}
            </ul>

                        {/* Desktop table — fits the screen, no side scrolling */}
            <div className="hidden lg:block">
              <table className="w-full table-fixed text-sm">
                <colgroup>
                  <col className="w-[32%] xl:w-[24%]" />
                  <col className="w-[22%] xl:w-[18%]" />
                  <col className="w-[22%] xl:w-[18%]" />
                  <col className="hidden xl:table-column xl:w-[18%]" />
                  <col />
                  <col className="w-[56px] xl:w-[104px]" />
                </colgroup>
                <thead>
                  <tr className="text-left text-xs text-slate-500 bg-slate-50/80 border-b border-slate-100">
                    <SortHeader label="Job order" sortKey="job_order_code" sort={sort} onSort={onSort} className="pl-5" />
                    <SortHeader label="Client"    sortKey="client_name"    sort={sort} onSort={onSort} />
                    <SortHeader label="Worker"    sortKey="worker_name"    sort={sort} onSort={onSort} />
                    <SortHeader label="Contract"  sortKey="contract_type"  sort={sort} onSort={onSort} className="hidden xl:table-cell" />

                    <SortHeader label="Status"    sortKey="status"         sort={sort} onSort={onSort} />
                    <th className="px-3 py-2.5 pr-4 font-medium text-right"><span className="sr-only xl:not-sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageItems.map((jo, i) => (
                    <tr key={jo.id} className="sc-rise group hover:bg-slate-50/70 transition-colors" style={{ animationDelay: `${i * 25}ms` }}>
                      <td className="pl-5 pr-3 py-3">
                        <button onClick={() => openEdit(jo)} className="flex w-full min-w-0 items-center gap-3 text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                          <span className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100 flex items-center justify-center flex-shrink-0"><Briefcase size={16} {...ICON} /></span>
                          <span className="min-w-0 flex-1">
                            <span className="block font-medium text-slate-900 group-hover:text-emerald-700 transition-colors tabular-nums truncate">{jo.job_order_code}</span>
                            <span className="block text-xs text-slate-500 truncate" title={jo.description}>{jo.description || 'No description'}</span>
                            {(jobRangeText(jo) || jo.contract_type) && <span className="block text-xs text-slate-400 truncate xl:hidden">{jobRangeText(jo) || jo.contract_type}</span>}
                          </span>
                        </button>
                      </td>
                      <td className="px-3 py-3">
                        {jo.client_name ? (
                          <span className="flex items-center gap-2.5 min-w-0" title={jo.client_name}>
                            <span className="hidden xl:block flex-shrink-0"><Avatar name={jo.client_name} size="w-8 h-8" text="text-[11px]" /></span>
                            <span className="text-slate-900 font-medium truncate">{jo.client_name}</span>
                          </span>
                        ) : <span className="text-slate-400">—</span>}
                      </td>
                      <td className="px-3 py-3">
                        {jo.worker_name ? (
                          <span className="flex items-center gap-2.5 min-w-0" title={jo.worker_name}>
                            <span className="hidden xl:block flex-shrink-0"><Avatar name={jo.worker_name} size="w-8 h-8" text="text-[11px]" /></span>
                            <span className="text-slate-700 truncate">{jo.worker_name}</span>
                          </span>
                        ) : (
                          <button onClick={() => openEdit(jo)} className="inline-flex max-w-full items-center gap-1.5 h-7 px-2.5 rounded-md border border-dashed border-slate-300 text-xs font-medium text-slate-500 hover:border-emerald-400 hover:text-emerald-700 hover:bg-emerald-50/50 transition-colors">
                                                        {(() => {
                              const v = offerView(jo)
                              if (!v || v.key === 'not_sent') return <><Plus size={13} {...ICON} /> Assign worker</>
                              const I = v.icon
                              return <><I size={13} {...ICON} className={v.tone} /> {v.short}</>
                            })()}
                          </button>
                        )}
                      </td>
                      <td className="hidden xl:table-cell px-3 py-3 align-middle whitespace-nowrap">
                        {jobRangeText(jo) || jo.contract_type
                          ? <span className="text-slate-700" title={jobRangeText(jo) ? `Estimated contract: ${jobRangeText(jo)}` : undefined}>{jobRangeText(jo) || jo.contract_type}</span>
                          : <span className="text-slate-400">—</span>}
                      </td>

                      <td className="px-3 py-3"><StatusBadge status={jo.status} /><FlagBadges jo={jo} /></td>
                      <td className="px-3 pr-4 py-3">
                        <div className="flex items-center justify-end">
                          {jo.status === 'Complete' ? (
                            /* Complete: "…" menu with Edit and the completion report */
                            <CompleteActions jo={jo} onEdit={() => openEdit(jo)} onSendReport={() => setReportFor(jo)}
                              onError={msg => showToast(msg, 'error')} />
                          ) : (
                          <button onClick={() => openEdit(jo)} aria-label={`Edit ${jo.job_order_code}`} title="Edit"
                            className="inline-flex items-center justify-center gap-1.5 h-8 w-8 xl:w-auto xl:px-2.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                            <Pencil size={14} {...ICON} /> <span className="hidden xl:inline">Edit</span>
                          </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination page={safePage} total={filtered.length} perPage={perPage} onPage={setPage} onPerPage={setPerPage} />
          </>
        )}
      </section>

      {reportFor && (
        <SendReportConfirm jo={reportFor} onClose={() => setReportFor(null)}
          onSent={msg => { setReportFor(null); showToast(msg); load(true) }} />
      )}

      {showForm && (
        <JobOrderModal
          {...{ form, f, editTarget, saving, contacts, clients, contracts, inquiries, today, closeForm, handleSave, handleClientChange, calcEndDate,
                isWorkerAvailable, getWorkerBusyRanges, getWorkerNextAvailable, showToast, hasDraft, onDiscardDraft: discardDraft, confirmJob, savedForm: saved.current, contractRange, qualified,
                onPlanVisit: jo => { closeForm(); navigate('/admin/scheduling', { state: { planVisitFor: jo.id } }) } }}
        />
      )}
    </div>
  )
}

// ── Philippine holidays (from the server, cached for the session) ──
let HOLIDAY_CACHE = null
function useHolidays() {
  const [map, setMap] = useState(HOLIDAY_CACHE || {})
  useEffect(() => {
    if (HOLIDAY_CACHE) return
    const y = new Date().getFullYear()
    apiGet('/api/holidays/list.php', { from: y, to: y + 2 })
      .then(d => { HOLIDAY_CACHE = Object.fromEntries((d.holidays || []).map(h => [h.date, h.name])); setMap(HOLIDAY_CACHE) })
      .catch(() => {})
  }, [])
  return map
}
const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const isOneDayContract = name => /^\s*1\s*day\s*$/i.test(String(name || ''))

/* Calendar for the start date: Saturdays, Sundays, holidays, past days and the worker's busy days are greyed out */
function StartDatePicker({ value, onChange, blockReason, disabled, invalid, placeholder = 'Pick a start date', openAt }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const base = value ? new Date(value + 'T00:00:00') : new Date()
  const [month, setMonth] = useState(new Date(base.getFullYear(), base.getMonth(), 1))
  const btnRef = useRef(null), popRef = useRef(null)

  useEffect(() => {
    if (!open) return
    // open on the chosen date, or on the first date that can be picked
    const at = value || openAt
    if (at) { const d = new Date(at + 'T00:00:00'); setMonth(new Date(d.getFullYear(), d.getMonth(), 1)) }
    const r = btnRef.current.getBoundingClientRect()
    const W = 296, H = 352
    const below = window.innerHeight - r.bottom > H + 8
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - W - 8)), top: below ? r.bottom + 6 : Math.max(8, r.top - H - 6), width: W })
    const away = e => { if (!popRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setOpen(false) }
    const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', away)
    window.addEventListener('keydown', esc, true)
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('keydown', esc, true) }
  }, [open])

  const first = new Date(month.getFullYear(), month.getMonth(), 1)
  const days = []
  for (let i = 0; i < first.getDay(); i++) days.push(null)
  for (let d = 1; d <= new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate(); d++) days.push(new Date(month.getFullYear(), month.getMonth(), d))
  const todayStr = ymd(new Date())

  return (
    <>
      <button ref={btnRef} type="button" disabled={disabled} onClick={() => setOpen(o => !o)}
        className={`w-full h-10 px-3 flex items-center justify-between gap-2 text-sm border rounded-lg shadow-sm transition-colors text-left
          ${invalid ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white hover:border-slate-300'}
          ${open ? 'border-emerald-500 ring-2 ring-emerald-500/20' : ''}
          disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed`}>
        <span className={value ? 'text-slate-900 tabular-nums' : 'text-slate-400'}>
          {value ? new Date(value + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : placeholder}
        </span>
        <CalendarDays size={15} {...ICON} className="text-slate-400 flex-shrink-0" />
      </button>
      {open && pos && createPortal(
        <div ref={popRef} style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width }}
          className="sc-pop z-[1000] bg-white rounded-xl shadow-xl ring-1 ring-slate-900/10 p-3 select-none">
          <div className="flex items-center justify-between mb-2">
            <button type="button" aria-label="Previous month" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() - 1, 1))} className={iconBtn}><ChevronLeft size={16} {...ICON} /></button>
            <p className="text-sm font-semibold text-slate-900">{month.toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })}</p>
            <button type="button" aria-label="Next month" onClick={() => setMonth(m => new Date(m.getFullYear(), m.getMonth() + 1, 1))} className={iconBtn}><ChevronRight size={16} {...ICON} /></button>
          </div>
          <div className="grid grid-cols-7 text-center text-[11px] font-medium text-slate-400 mb-1">
            {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map(d => <span key={d} className="py-1">{d}</span>)}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {days.map((d, i) => {
              if (!d) return <span key={i} />
              const s = ymd(d)
              const why = blockReason(s)
              const sel = s === value
              return (
                <button key={s} type="button" disabled={!!why} title={why || undefined}
                  onClick={() => { onChange(s); setOpen(false) }}
                  className={`relative h-9 rounded-md text-sm tabular-nums transition-colors
                    ${sel ? 'bg-emerald-600 text-white font-semibold'
                      : why ? 'text-slate-300 bg-slate-50 cursor-not-allowed'
                      : 'text-slate-700 hover:bg-emerald-50 hover:text-emerald-700'}
                    ${s === todayStr && !sel ? 'ring-1 ring-inset ring-emerald-300' : ''}`}>
                  {d.getDate()}
                  {why && (why.startsWith('Holiday') || why.startsWith('Worker')) && <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-red-300" />}
                </button>
              )
            })}
          </div>
          <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5"><span className="w-3 h-3 rounded bg-slate-100" />Weekend / past</span>
            <span className="flex items-center gap-1.5"><span className="w-1.5 h-1.5 rounded-full bg-red-300" />Holiday or worker busy</span>
          </div>
        </div>,
        document.body
      )}
    </>
  )
}

/* Small (i) icon: the details show only while the mouse is on it (or it has keyboard focus) */
function InfoTip({ children, tone = 'slate', label = 'More info' }) {
  const [pos, setPos] = useState(null)
  const ref = useRef(null)
  const show = () => {
    const r = ref.current.getBoundingClientRect()
    const W = 280
    setPos({ left: Math.max(8, Math.min(r.left + r.width / 2 - W / 2, window.innerWidth - W - 8)), top: r.bottom + 8, width: W })
  }
  const color = { slate: 'text-slate-400 hover:text-slate-600', amber: 'text-amber-500 hover:text-amber-600', red: 'text-red-500 hover:text-red-600', emerald: 'text-emerald-600 hover:text-emerald-700' }[tone]
  return (
    <>
      <button ref={ref} type="button" aria-label={label} onMouseEnter={show} onMouseLeave={() => setPos(null)} onFocus={show} onBlur={() => setPos(null)}
        className={`inline-flex items-center justify-center w-5 h-5 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${color}`}>
        <Info size={15} {...ICON} />
      </button>
      {pos && createPortal(
        <div role="tooltip" style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width }}
          className="sc-pop z-[1000] pointer-events-none rounded-lg bg-slate-900 text-white text-xs leading-relaxed shadow-xl px-3 py-2.5">
          {children}
        </div>,
        document.body
      )}
    </>
  )
}

// ── Create / edit modal ────────────────────────────────────────
function JobOrderModal({
  form, f, editTarget, saving, contacts, clients, contracts, inquiries, today, closeForm, handleSave, handleClientChange,
  calcEndDate, isWorkerAvailable, getWorkerBusyRanges, getWorkerNextAvailable,
  showToast, hasDraft, onDiscardDraft, confirmJob, onPlanVisit, savedForm, contractRange, qualified = {},
}) {
  useEffect(() => {
    const onKey = e => e.key === 'Escape' && closeForm()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [closeForm])
  const [tried, setTried] = useState(false)
  const holidays = useHolidays()

  const inputCls = 'w-full h-10 px-3 text-sm border border-slate-200 rounded-lg bg-white text-slate-900 placeholder-slate-400 shadow-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition-colors'
  const selectCls = `${inputCls} appearance-none pr-9 cursor-pointer`
  const labelCls = 'block text-sm font-medium text-slate-700 mb-1.5'
  const Chev = () => <ChevronDown size={16} {...ICON} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />

  // Worker list (unchanged matching logic)
  const linked = inquiries.find(inq =>
    String(inq.id) === String(form.inquiry_id) ||
    (form.client_contact_id && String(inq.contact_id) === String(form.client_contact_id) && inq.status === 'Won')
  )
  const inquiryReason = linked?.reason === 'Other' ? (linked?.description || 'Other') : (linked?.reason || '')
  const allWorkers = contacts.filter(c => c.type === 'worker')
  // When editing, only workers with the same specialization can be picked.
  const currentWorker = editTarget
    ? allWorkers.find(w => w.full_name === editTarget.worker_name || w.contact_code === editTarget.worker_contact_code)
    : null
  const requiredSpec = inquiryReason || (editTarget ? currentWorker?.specialization : '') || ''
  // Only workers with the same specialization as the inquiry (spacing and capital letters ignored)
  const sameSpec = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
  // Workers with a valid license / certificate related to the service (e.g. TESDA NC II), even with another specialization
  const credentialOf = w => (qualified[String(requiredSpec || '').trim().toLowerCase()] || {})[w.id] || null
  const matched = requiredSpec
    ? allWorkers.filter(w => sameSpec(w.specialization, requiredSpec) || credentialOf(w) || (currentWorker && w.id === currentWorker.id))
    : []
  const hasDates = !!(form.start_date && form.end_date)
  // Once the dates are picked, only workers who are free on those dates are listed
  const freeOnDates = w => !hasDates || isWorkerAvailable(w.id, form.start_date, form.end_date, editTarget?.id)
    || (currentWorker && w.id === currentWorker.id) || String(w.id) === String(form.worker_contact_id)
  const renderOption = (w) => {
    const available = !hasDates || isWorkerAvailable(w.id, form.start_date, form.end_date, editTarget?.id)
    const nextAvail = getWorkerNextAvailable(w.id, editTarget?.id)
    return (
      <option key={w.id} value={w.id} disabled={hasDates && !available}>
        {w.full_name}{w.specialization ? ` — ${w.specialization}` : ''}
        {requiredSpec && !sameSpec(w.specialization, requiredSpec) && credentialOf(w) ? ` · has ${credentialOf(w)}` : ''}
        {hasDates && !available ? ` (Busy until ${nextAvail || '?'})` : ''}
      </option>
    )
  }

  // Worker availability
  const busyRanges = form.worker_contact_id ? getWorkerBusyRanges(form.worker_contact_id, editTarget?.id) : []
  const nextAvail = form.worker_contact_id ? getWorkerNextAvailable(form.worker_contact_id, editTarget?.id) : null
  const hasConflict = hasDates && form.worker_contact_id && !isWorkerAvailable(form.worker_contact_id, form.start_date, form.end_date, editTarget?.id)
  const busyDates = new Set()
  busyRanges.forEach(r => {
    const cur = new Date(r.start), end = new Date(r.end)
    while (cur <= end) { busyDates.add(cur.toISOString().slice(0, 10)); cur.setDate(cur.getDate() + 1) }
  })
  const startBusy = form.start_date && busyDates.has(form.start_date)
  // Start date rules: a working day (no Saturday, Sunday or holiday), not in the past, worker free
  // The start date is at least 3 days from today (time for the ocular visit). Example: today Dec 1 -> Dec 4 at the earliest.
  // Demo mode: only past dates are blocked
  const in3 = (() => { const d = today ? new Date(today) : new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + (DEMO_MODE ? 0 : 3)); return ymd(d) })()
  const minStart = nextAvail && nextAvail > in3 ? nextAvail : in3
  const startBlock = s => {
    const d = new Date(s + 'T00:00:00')
    if (s < minStart) return s < in3 ? 'At least 3 days from today' : 'Past date'
    if (!DEMO_MODE && (d.getDay() === 0 || d.getDay() === 6)) return 'Weekend'
    if (!DEMO_MODE && holidays[s]) return `Holiday: ${holidays[s]}`
    if (busyDates.has(s)) return 'Worker is busy'
    return null
  }
  const endBusy   = form.end_date && busyDates.has(form.end_date)

  // Status options (unchanged rules)
  const savedStatus = editTarget ? JO_STATUSES.find(s => s.l === editTarget.status) : JO_STATUSES.find(s => s.id === 16)
  const savedId = savedStatus?.id ?? 16
  const statusOptions = JO_STATUSES.filter(s => s.id === savedId || (savedStatus?.next || []).includes(s.id))
  const selectedContract = contracts.find(c => String(c.id) === String(form.contract_type_id))
  // Estimated contract of the customer's service (locked). The admin picks the end date inside it.
  const range = contractRange(form._service)
  const rangeText = range ? `${range.minName} – ${range.maxName}` : ''
  const openEnded = range && /\+\+/.test(range.maxName)
  const endLo = range && form.start_date ? calcEndDate(form.start_date, range.minName) : ''
  const endHi = range && form.start_date && !openEnded ? calcEndDate(form.start_date, range.maxName) : ''
  const endBlock = s => {
    if (!form.start_date) return 'Pick the start date first'
    if (s < endLo) return `Shorter than the estimate (${rangeText})`
    if (endHi && s > endHi) return `Longer than the estimate (${rangeText})`
    if (busyDates.has(s)) return 'Worker is busy'
    return null
  }
  // The contract follows the dates: the shortest contract in the estimate that covers them
  const contractFor = (start, end) => {
    if (!range || !start || !end) return ''
    const inRange = contracts.filter(c => Number(c.id) >= range.minId && Number(c.id) <= range.maxId).sort((a, b) => Number(a.id) - Number(b.id))
    const hit = inRange.find(c => /\+\+/.test(c.name) || calcEndDate(start, c.name) >= end) || inRange[inRange.length - 1]
    return hit ? String(hit.id) : ''
  }

  // Requirements: a worker, contract and dates are needed before the status can move forward
  const locked = !form.worker_contact_id

  // Without a worker, a job can only go to Under Review, On Hold or Cancelled.
  // Contract and dates are agreed with the customer during Under Review.
  const NO_WORKER_OK = [20, 19, 23]
  const statusNum   = Number(form.status_id)
  // The admin can pick the start date right away, even while Pending
  const datesLocked = false

  // Job offers: while workers still have time to accept, the worker picker is locked
  // (unless the admin chooses "Assign now anyway")
  const offer    = editTarget && !editTarget.worker_name ? offerView(editTarget) : null
  // The worker is fixed once someone accepted (or was assigned). The admin picks a worker
  // ONLY when no one accepted: the offer ended, everyone said not interested, or no worker matched.
  const workerFixed = !!editTarget?.worker_name
  // The admin can pick a worker unless the job offer is still open to workers ('waiting')
  const NOBODY_ACCEPTED = ['expired', 'all_declined', 'no_match', 'not_sent']
  const canPick  = !workerFixed && (!editTarget?.offer_state || NOBODY_ACCEPTED.includes(editTarget.offer_state))
  const termsChanged = !!editTarget && (
    String(form.contract_type_id || '') !== String(editTarget.contract_type_id || '') ||
    String(form.start_date || '')       !== String(editTarget.start_date || '') ||
    String(form.end_date || '')         !== String(editTarget.end_date || ''))
  // Offers go out only from Under Review, once the contract and dates are set
  const willSend = !!editTarget && !form.worker_contact_id && statusNum === 20 &&
    !!(form.contract_type_id && form.start_date && form.end_date) &&
    (!editTarget.offered_at || termsChanged || !!editTarget.worker_name || savedId !== 20)

  // Requirements
  const statusChanged = statusNum !== savedId
  const anyTerm  = !!(form.contract_type_id || form.start_date || form.end_date)
  const needTerms = !datesLocked && (!editTarget || !!form.worker_contact_id || anyTerm || !NO_WORKER_OK.includes(statusNum))
  const missing = {}
  if (!editTarget && !form.client_contact_id) missing.client = 'Select a client.'
  if ((!editTarget || (statusChanged && !NO_WORKER_OK.includes(statusNum))) && !form.worker_contact_id) missing.worker = 'Assign a worker.'
  if (needTerms) {
    if (!form.contract_type_id && !range) missing.contract = 'Choose a contract type.'
    if (!form.start_date)        missing.start    = 'Pick a start date.'
    else if (form.start_date !== editTarget?.start_date && ['Weekend'].includes(startBlock(form.start_date)) ) missing.start = 'The start date can’t be a Saturday or Sunday.'
    else if (form.start_date !== editTarget?.start_date && String(startBlock(form.start_date) || '').startsWith('Holiday')) missing.start = `The start date can’t be a holiday (${holidays[form.start_date]}).`
    if (!form.end_date)          missing.end      = 'Pick an end date.'
    else if (form.start_date && form.end_date <= form.start_date) missing.end = 'End date must be after the start date.'
    else if (range && form.end_date !== savedForm?.end_date && endBlock(form.end_date)) missing.end = `Pick an end date within the estimate (${rangeText}).`
  }
  const err = key => (tried ? missing[key] : null)
  const errCls = '!border-red-300 bg-red-50'
  const fieldError = msg => msg ? <p className="text-xs text-red-600 mt-1.5 flex items-center gap-1"><AlertCircle size={12} {...ICON} />{msg}</p> : null

  // Pending job, start date picked and no worker chosen: saving moves it to Under Review
  // and sends the job to every matching worker (no need to change the status by hand)
  useEffect(() => {
    if (!editTarget || savedId !== 16) return
    const ready = !form.worker_contact_id && !!form.start_date && !!form.end_date
    if (ready && Number(form.status_id) === 16) f('status_id', 20)
    if (!ready && !form.start_date && Number(form.status_id) === 20) f('status_id', 16)
  }, [form.start_date, form.end_date, form.worker_contact_id]) // eslint-disable-line react-hooks/exhaustive-deps

  // If the worker is removed after picking a new status, put the status back
  useEffect(() => {
    if (locked && Number(form.status_id) !== savedId && !NO_WORKER_OK.includes(Number(form.status_id))) f('status_id', savedId)
  }, [locked]) // eslint-disable-line react-hooks/exhaustive-deps

  // Nothing changed since the last save? Then there is nothing to save (no duplicate saves / logs)
  const changed = !editTarget || !savedForm || willSend ||
    Object.keys(form).some(k => !k.startsWith('_') && String(form[k] ?? '') !== String(savedForm[k] ?? ''))

  const trySave = () => {
    if (!changed) { showToast('No changes to save.', 'error'); return }
    setTried(true)
    const labels = { client: 'client', worker: 'worker', contract: 'contract type', start: 'start date', end: 'end date' }
    const keys = Object.keys(missing)
    if (keys.length) {
      showToast(`Fill in the required fields first: ${keys.map(k => labels[k]).join(', ')}.`, 'error')
      return
    }
    handleSave()
  }

  return createPortal(
    <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
      <div className="sc-fade absolute inset-0 bg-slate-900/20 backdrop-blur-[1px]" />
      <div role="dialog" aria-modal="true" className="sc-pop relative w-full max-w-2xl bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/5 max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-5 border-b border-slate-100 flex-shrink-0">
          <div className="flex items-start gap-4 min-w-0">
            <span className="w-11 h-11 rounded-xl bg-emerald-50 ring-1 ring-emerald-100 text-emerald-600 flex items-center justify-center flex-shrink-0">
              {editTarget ? <Pencil size={20} {...ICON} /> : <Briefcase size={20} {...ICON} />}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg font-semibold text-slate-900">{editTarget ? `Edit ${editTarget.job_order_code}` : 'New job order'}</h3>
                {editTarget && <StatusBadge status={editTarget.status} />}
              </div>
              {editTarget?.inquiry_code
                ? <p className="text-sm text-slate-500 mt-0.5 flex items-center gap-1"><Link2 size={14} {...ICON} />Linked to inquiry <span className="font-medium text-slate-700">{editTarget.inquiry_code}</span></p>
                : <p className="text-sm text-slate-500 mt-0.5">Assign a worker to a client project.</p>}
            </div>
          </div>
          <button onClick={closeForm} aria-label="Close" className={iconBtn}><X size={18} {...ICON} /></button>
        </div>

        <div className="px-6 py-6 overflow-y-auto flex-1 custom-scroll space-y-6">
          {hasDraft && (
            <Notice tone="info" icon={Info}
              action={<button type="button" onClick={onDiscardDraft} className="text-sm font-medium text-sky-800 hover:underline underline-offset-2 whitespace-nowrap">Discard</button>}>
              Your unsaved changes were restored.
            </Notice>
          )}
          {/* Client */}
          <fieldset>
            <legend className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-3"><User size={16} {...ICON} className="text-slate-400" />Client</legend>
            <label className={labelCls}>Client or subcontractor</label>
            {editTarget ? (
              <>
                <div className="flex items-center gap-3 h-11 px-3 rounded-lg border border-slate-200 bg-slate-50 cursor-not-allowed">
                  <Avatar name={editTarget.client_name} size="w-7 h-7" />
                  <span className="flex-1 min-w-0 truncate text-sm font-medium text-slate-900">{editTarget.client_name || '—'}</span>
                  <span className="inline-flex items-center gap-1 text-xs text-slate-500"><Lock size={12} {...ICON} />Fixed</span>
                </div>
                <p className="text-xs text-slate-500 mt-1.5">The client can’t be changed after the job order is created.</p>
              </>
            ) : (
              <>
                <div className="relative">
                  <select className={`${selectCls} ${err('client') ? errCls : ''}`} value={form.client_contact_id} onChange={e => handleClientChange(e.target.value)}>
                    <option value="">Select a client</option>
                    {clients.map(c => <option key={c.id} value={c.id}>{c.full_name}</option>)}
                  </select>
                  <Chev />
                </div>
                {fieldError(err('client'))}
              </>
            )}

            {(form.client_contact_id || editTarget) && (
              <div className="sc-pop mt-3 grid grid-cols-1 sm:grid-cols-3 gap-px rounded-lg border border-slate-200 bg-slate-200 overflow-hidden text-sm">
                {[{ icon: Smartphone, label: 'Mobile', value: form._client_mobile }, { icon: Mail, label: 'Email', value: form._client_email }, { icon: MapPin, label: 'Address', value: form._client_address }].map(({ icon: Icon, label, value }) => (
                  <div key={label} className="bg-slate-50/80 px-3 py-2.5 min-w-0">
                    <p className="text-xs text-slate-500 flex items-center gap-1.5"><Icon size={12} {...ICON} />{label}</p>
                    <p className="text-slate-900 mt-0.5 truncate" title={value}>{value || '—'}</p>
                  </div>
                ))}
              </div>
            )}

          </fieldset>

          <div className="h-px bg-slate-100" />

          {/* Worker */}
          <fieldset>
            <legend className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-3"><HardHat size={16} {...ICON} className="text-slate-400" />Worker</legend>
            <div className="flex items-center gap-1.5 mb-1.5">
              <label className="text-sm font-medium text-slate-700">Assigned worker</label>
              {form.worker_contact_id && (
                <InfoTip label="Worker's other job orders" tone={busyRanges.length === 0 ? 'emerald' : hasConflict ? 'red' : 'amber'}>
                  {busyRanges.length === 0 ? (
                    <p>This worker is free, with no other active job orders.</p>
                  ) : (
                    <>
                      <p className="font-semibold">{hasConflict ? 'This worker is busy on the dates you picked' : 'This worker has other active job orders'}</p>
                      <ul className="mt-1.5 space-y-0.5">
                        {busyRanges.map((r, i) => (
                          <li key={i} className="flex items-center gap-2">
                            <span className={`w-1.5 h-1.5 rounded-full ${hasConflict ? 'bg-red-400' : 'bg-amber-400'}`} />
                            <span className="font-semibold tabular-nums">{r.code}</span>
                            <span className="tabular-nums text-slate-300">{fmtDay(r.start, { month: 'short', day: 'numeric' })} – {fmtDay(r.end)}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-1.5 text-slate-300">Next free from <span className="font-semibold text-white">{nextAvail ? fmtDay(nextAvail) : 'unknown'}</span></p>
                    </>
                  )}
                </InfoTip>
              )}
            </div>
            {workerFixed ? (
              <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
                <span className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center flex-shrink-0"><HardHat size={15} {...ICON} /></span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-slate-900 truncate">{editTarget.worker_name}</p>
                  <p className="text-xs text-slate-500">{editTarget.assigned_by === 'admin' ? 'Assigned by the admin' : 'Accepted the job offer'}</p>
                </div>
                <Lock size={14} {...ICON} className="text-slate-400 flex-shrink-0" aria-label="Fixed" />
              </div>
            ) : canPick ? (
              <>
                <div className="relative">
                  <select disabled={!form.start_date}
                    className={`${selectCls} ${err('worker') ? errCls : ''} disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed`}
                    value={form.worker_contact_id} onChange={e => f('worker_contact_id', e.target.value)}>
                    <option value="">{!form.start_date ? 'Pick a start date first'
                      : (requiredSpec ? matched : allWorkers).filter(freeOnDates).length === 0
                        ? `No free worker${requiredSpec ? ` with ${requiredSpec} specialization` : ''} on these dates`
                        : 'Select a worker'}</option>
                    {form.start_date && (requiredSpec ? matched : allWorkers).filter(freeOnDates).map(renderOption)}
                  </select>
                  <Chev />
                </div>
                {fieldError(err('worker'))}
              </>
            ) : (
              <div className="flex items-center gap-3 rounded-lg border border-dashed border-slate-200 px-3.5 py-2.5 text-sm text-slate-500">
                <Hourglass size={15} {...ICON} className="text-slate-400 flex-shrink-0" />
                No worker yet. The first matching worker to accept the job offer will be assigned here.
              </div>
            )}
            {!workerFixed && (
              <OfferPanel
                key={editTarget?.id ?? 'new'}
                offer={offer}
                willSend={willSend}
                resend={!!editTarget?.offered_at}
              />
            )}
            {canPick && requiredSpec && (
              <p className="text-xs text-slate-500 mt-1.5">
                {matched.length
                  ? <>Showing workers who specialise in <span className="font-medium text-slate-700">{requiredSpec}</span> or have a related license or certificate (e.g. NC II).</>
                  : <span className="text-amber-700">No workers specialise in “{requiredSpec}” or have a related license yet. Add one in Workers first.</span>}
                {hasDates ? ' Only workers who are free on these dates are listed.' : ' Pick a start date to see who is free.'}
              </p>
            )}

          </fieldset>

          <div className="h-px bg-slate-100" />

          {/* Contract & dates */}
          <fieldset>
            <legend className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-3">
              <CalendarDays size={16} {...ICON} className="text-slate-400" />Contract period
              <InfoTip label="About the contract period">
                <ul className="space-y-1.5 list-disc pl-4 marker:text-slate-400">
                  {form._contract_suggested && selectedContract && (
                    <li>Suggested contract for {form._service || 'this service'}: <span className="font-semibold">{selectedContract.name}</span>. You can change it.</li>
                  )}
                  {range ? <>
                    <li>The estimated contract for <span className="font-semibold">{form._service}</span> is <span className="font-semibold">{rangeText}</span>. It’s set from the customer’s service and can’t be changed.</li>
                    <li>Pick only the start date. The end date is set to the <span className="font-semibold">longest</span> estimate ({range.maxName}) and can’t be changed.</li>
                    <li>The job can finish as early as the <span className="font-semibold">shortest</span> estimate ({range.minName}){endLo ? <>: {fmtDay(endLo)}</> : ''}.</li>
                  </> : (
                    <li>The end date is set automatically from {selectedContract ? <>the <span className="font-semibold">{selectedContract.name}</span> contract</> : 'the contract type'} and can’t be changed.</li>
                  )}
                  <li>The start date can’t be a Saturday, Sunday or holiday. Those days are greyed out.</li>
                  {selectedContract && isOneDayContract(selectedContract.name)
                    ? <li>1-day contracts have no site visits. Site visits start from 2-day contracts.</li>
                    : <li>Site visits are available from 2-day contracts.</li>}
                  {nextAvail && form.worker_contact_id && (
                    <li>Earliest start for this worker: <span className="font-semibold text-emerald-300">{fmtDay(nextAvail)}</span></li>
                  )}
                </ul>
              </InfoTip>
            </legend>
            {datesLocked && (
              <p className="-mt-1.5 mb-3 text-xs text-slate-500 flex items-center gap-1.5">
                <Lock size={12} {...ICON} className="text-slate-400 flex-shrink-0" />
                Move this job to Under Review first, then set the dates you agreed with the customer.
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {range ? (
                <div>
                  <label className={labelCls}>Estimated contract</label>
                  <div className="w-full h-10 px-3 flex items-center justify-between gap-2 text-sm rounded-lg border border-slate-200 bg-slate-50 cursor-not-allowed"
                    title={`Set automatically from the service (${form._service})`}>
                    <span className="text-slate-700 truncate">{rangeText}</span>
                    <Lock size={14} {...ICON} className="text-slate-400 flex-shrink-0" />
                  </div>
                </div>
              ) : (
              <div>
                <label className={labelCls}>Contract type</label>
                <div className="relative">
                  <select disabled={datesLocked} className={`${selectCls} ${err('contract') ? errCls : ''} disabled:bg-slate-50 disabled:text-slate-400 disabled:cursor-not-allowed`} value={form.contract_type_id} onChange={e => {
                    const id = e.target.value
                    f('contract_type_id', id)
                    f('_contract_suggested', false)
                    const ct = contracts.find(c => String(c.id) === String(id))
                    if (ct && form.start_date) { const end = calcEndDate(form.start_date, ct.name); if (end) f('end_date', end) }
                  }}>
                    <option value="">Select</option>
                    {contracts.map(ct => <option key={ct.id} value={ct.id}>{ct.name}</option>)}
                  </select>
                  <Chev />
                </div>
                {fieldError(err('contract'))}
              </div>
              )}
              <div>
                <label className={labelCls}>Start date</label>
                <StartDatePicker
                  value={form.start_date}
                  disabled={datesLocked}
                  invalid={!!(startBusy || err('start') || (form.start_date && startBlock(form.start_date) && form.start_date !== editTarget?.start_date))}
                  blockReason={startBlock}
                  onChange={v => {
                    f('start_date', v)
                    if (range) {
                      // Estimated job: the end date is the LONGEST contract of the estimate
                      f('end_date', calcEndDate(v, range.maxName))
                      f('contract_type_id', String(range.maxId))
                      return
                    }
                    const ct = contracts.find(c => String(c.id) === String(form.contract_type_id))
                    if (ct) { const end = calcEndDate(v, ct.name); if (end) f('end_date', end) }
                  }} />
                {startBusy && <p className="text-xs text-red-600 mt-1.5">Worker is busy on this date.</p>}
                {!startBusy && fieldError(err('start'))}
              </div>
              <div>
                <label className={labelCls}>End date</label>
                {(
                <div className={`w-full h-10 px-3 flex items-center justify-between gap-2 text-sm rounded-lg border bg-slate-50 cursor-not-allowed ${endBusy || err('end') ? 'border-red-300' : 'border-slate-200'}`}
                  title="Set automatically from the start date and the contract type">
                  <span className={form.end_date ? 'text-slate-700 tabular-nums' : 'text-slate-400'}>
                    {form.end_date ? new Date(form.end_date + 'T00:00:00').toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Automatic'}
                  </span>
                  <Lock size={14} {...ICON} className="text-slate-400 flex-shrink-0" />
                </div>
                )}
                {range && endLo && !endBusy && !err('end') && (
                  <p className="text-xs text-slate-500 mt-1.5">Earliest finish: <span className="font-medium text-slate-700">{fmtDay(endLo, { month: 'short', day: 'numeric', year: 'numeric' })}</span></p>
                )}
                {endBusy && <p className="text-xs text-red-600 mt-1.5">Worker is busy on this date.</p>}
                {!endBusy && fieldError(err('end'))}
              </div>
            </div>
          </fieldset>

          <div className="h-px bg-slate-100" />

          {editTarget && (
            <>
              <ContractPanel jo={editTarget} showToast={showToast} />
              <div className="h-px bg-slate-100" />
            </>
          )}

          {editTarget && [21, 22].includes(savedId) && (
            <>
              <CompletionPanel jo={editTarget} confirmJob={confirmJob} />
              <div className="h-px bg-slate-100" />
            </>
          )}

          {/* Status */}
          <fieldset>
            <legend className="text-sm font-semibold text-slate-900 mb-1">Status</legend>
            <p className="text-xs text-slate-500 mb-3 flex flex-wrap items-center gap-1.5">
              {locked && statusOptions.length > 1 && <Lock size={12} {...ICON} className="text-slate-400 flex-shrink-0" />}
              {statusOptions.length <= 1 ? 'This job is at its final stage.'
                : locked && savedId === 16 ? 'Pick a start date to send this job to matching workers.'
                : locked ? 'Assign a worker to unlock Active and later stages.'
                : 'Move this job to its next stage.'}
              {editTarget && [16, 20, 17].includes(savedId) && form.worker_contact_id && form.start_date && form.end_date
                && ' Saving moves this job to Scheduled automatically.'}
              {savedId === 21 && ' It moves to In Progress when the worker uploads the first photo.'}
            </p>

            <div className="flex flex-wrap gap-2">
              {statusOptions.map(s => {
                const on = Number(form.status_id) === s.id
                const current = s.id === savedId
                return (
                  <button key={s.id} type="button" onClick={() => f('status_id', s.id)} aria-pressed={on}
                    disabled={locked && !current && !NO_WORKER_OK.includes(s.id)}
                    title={locked && !current && !NO_WORKER_OK.includes(s.id) ? 'Assign a worker first' : undefined}
                    className={`inline-flex items-center gap-2 h-9 px-3.5 rounded-lg text-sm font-medium border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-50 disabled:cursor-not-allowed
                      ${on ? 'border-emerald-600 bg-emerald-50 text-emerald-800 ring-1 ring-emerald-600' : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50 disabled:hover:bg-white disabled:hover:border-slate-200'}`}>
                    <span className={`w-2 h-2 rounded-full ${STATUS[s.l]?.[1]}`} />
                    {s.l}
                    {current && <span className="text-[11px] font-normal text-slate-500">(current)</span>}
                    {on && <Check size={14} strokeWidth={2.5} className="text-emerald-600" />}
                  </button>
                )
              })}
            </div>
          </fieldset>

          {/* Description */}
          <div>
            <label className={labelCls}>Project description</label>
            {editTarget ? (
              <textarea className={`${inputCls} h-auto py-2.5 resize-none bg-slate-50 text-slate-600 cursor-not-allowed`} rows={3} value={form.description} readOnly />
            ) : (
              <textarea className={`${inputCls} h-auto py-2.5 resize-none`} rows={3} value={form.description} onChange={e => f('description', e.target.value)} placeholder="What work will be done?" />
            )}
            {editTarget && <p className="text-xs text-slate-500 mt-1.5">The description can’t be changed after the job order is created.</p>}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-slate-100 bg-slate-50/60 flex-shrink-0">
          {hasConflict
            ? <p className="hidden sm:flex items-center gap-1.5 text-xs text-red-600"><AlertTriangle size={14} {...ICON} />Fix the date conflict to save.</p>
            : tried && Object.keys(missing).length
              ? <p className="hidden sm:flex items-center gap-1.5 text-xs text-red-600"><AlertCircle size={14} {...ICON} />Fill in the required fields to save.</p>
              : editTarget && [20, 21, 22, 17].includes(savedId) && !isOneDayContract(selectedContract?.name)
                ? <button type="button" onClick={() => onPlanVisit(editTarget)} className={`${btnSecondary} w-full sm:w-auto !border-emerald-200 !text-emerald-700 hover:!bg-emerald-50`}>
                    <CalendarClock size={16} {...ICON} />{savedId === 20 ? 'Plan ocular visit' : 'Plan site visit'}
                  </button>
                : <span className="hidden sm:block" />}
          <div className="flex gap-2 w-full sm:w-auto">
            <button onClick={closeForm} disabled={saving} className={`${btnSecondary} flex-1 sm:flex-none`}>Cancel</button>
            <button onClick={trySave} disabled={saving || !changed} title={!changed ? 'Change something first' : undefined}
              className={`${btnPrimary} flex-1 sm:flex-none disabled:opacity-50 disabled:cursor-not-allowed`}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} {...ICON} />}
              {saving ? 'Saving…' : willSend ? 'Save and send to workers' : editTarget ? 'Save changes' : 'Create job order'}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
// ── Finish / confirm panel (inside the job order popup) ────────
function CompletionPanel({ jo, confirmJob }) {
  const [mode, setMode] = useState(null)   // 'confirm' | 'issue'
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const flags = jo.flags || []
  const finished = !!jo.finished_at
  const pastEnd = flags.includes('past_end')
  const noPhoto = flags.includes('no_photo_yet')

  if (!finished && !pastEnd && !noPhoto && !jo.issue_note) return null

  const run = async (action) => {
    setBusy(true)
    const ok = await confirmJob(jo, action, note.trim())
    setBusy(false)
    if (!ok) return
    setMode(null); setNote('')
  }
  const box = 'rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 text-sm text-slate-700'
  const link = 'text-sm font-medium text-emerald-700 hover:underline underline-offset-2'

  return (
    <section>
      <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900 mb-3"><Flag size={16} {...ICON} className="text-slate-400" />Progress</h4>
      <div className="space-y-3">
        {noPhoto && (
          <div className={`${box} flex items-start gap-2.5`}>
            <Camera size={16} {...ICON} className="text-slate-400 flex-shrink-0 mt-0.5" />
            <p>No photo yet. This job should have started on <span className="font-medium">{fmtDay(jo.start_date)}</span>. Call the worker to check, or set it to In Progress yourself.</p>
          </div>
        )}
        {!finished && jo.issue_note && (
          <div className={`${box} flex items-start gap-2.5`}>
            <AlertTriangle size={16} {...ICON} className="text-amber-500 flex-shrink-0 mt-0.5" />
            <p><span className="font-medium">Not finished yet:</span> {jo.issue_note}</p>
          </div>
        )}
        {finished ? (
          <div className={box}>
            <div className="flex items-start gap-2.5">
              <CheckCircle2 size={16} {...ICON} className="text-emerald-600 flex-shrink-0 mt-0.5" />
              <div className="min-w-0 flex-1">
                <p><span className="font-medium">{jo.worker_name || 'The worker'}</span> marked this job as finished on {fmtDay(jo.finished_at)}
                  {jo.end_date && String(jo.finished_at).slice(0, 10) < jo.end_date ? ' (before the end date)' : ''}.</p>
                {jo.finish_note && <p className="mt-1 text-slate-600">“{jo.finish_note}”</p>}
                <p className="mt-1 text-slate-500">
                  Waiting for the customer to confirm{flags.includes('customer_slow') ? ' for more than 3 days. You can call them and confirm it yourself.' : '.'}
                </p>
                {jo.finish_photo_path && (
                  <a href={`${API_HOST}/${jo.finish_photo_path}`} target="_blank" rel="noreferrer" className="mt-2.5 inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700 hover:underline underline-offset-2">
                    <ImageIcon size={14} {...ICON} />View final photo
                  </a>
                )}
              </div>
            </div>
          </div>
        ) : pastEnd && (
          <div className={`${box} flex items-start gap-2.5`}>
            <Clock size={16} {...ICON} className="text-red-500 flex-shrink-0 mt-0.5" />
            <p>The end date (<span className="font-medium">{fmtDay(jo.end_date)}</span>) has passed and the worker hasn't marked this job as finished. Call the worker, change the end date, or confirm it complete yourself.</p>
          </div>
        )}

        {(finished || pastEnd) && (
          mode === 'issue' ? (
            <div className="sc-pop space-y-2">
              <textarea rows={2} value={note} onChange={e => setNote(e.target.value)} maxLength={500}
                placeholder="What still needs to be done? The worker will see this."
                className="w-full px-3 py-2.5 text-sm border border-slate-200 rounded-lg bg-white shadow-sm resize-none focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20" />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => run('issue')} disabled={busy || !note.trim()} className={btnPrimary}>
                  {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} {...ICON} />}Send to worker
                </button>
                <button type="button" onClick={() => { setMode(null); setNote('') }} disabled={busy} className={btnSecondary}>Cancel</button>
              </div>
            </div>
          ) : mode === 'confirm' ? (
            <div className="sc-pop flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="text-sm text-slate-700">Mark this job as complete?</span>
              <button type="button" onClick={() => run('confirm')} disabled={busy} className={btnPrimary}>
                {busy ? <Loader2 size={16} className="animate-spin" /> : <CheckCircle2 size={16} {...ICON} />}Yes, it's complete
              </button>
              <button type="button" onClick={() => setMode(null)} disabled={busy} className="text-sm font-medium text-slate-500 hover:text-slate-700">Cancel</button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <button type="button" onClick={() => setMode('confirm')} className={btnSecondary}><CheckCircle2 size={16} {...ICON} />Confirm complete</button>
              {finished && <button type="button" onClick={() => setMode('issue')} className={link}>Not finished yet</button>}
            </div>
          )
        )}
      </div>
    </section>
  )
}
// ── Contract: the admin uploads it, the client signs and uploads it back ──
function ContractPanel({ jo, showToast }) {
  const [c, setC] = useState({
    contract_path: jo.contract_path, contract_name: jo.contract_name, contract_sent_at: jo.contract_sent_at,
    signed_contract_path: jo.signed_contract_path, signed_contract_name: jo.signed_contract_name, signed_at: jo.signed_at,
  })
  const [uploading, setUploading] = useState(false)   // the upload window is open
  const closed = ['Complete', 'Cancelled'].includes(jo.status)
  const fmt = v => v ? new Date(String(v).replace(' ', 'T') + '+08:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : ''

  const state = c.signed_at ? 'signed' : c.contract_path ? 'sent' : 'none'
  return (
    <fieldset>
      <legend className="text-sm font-semibold text-slate-900 mb-1">Contract</legend>
      <p className="text-xs text-slate-500 mb-3">
        {state === 'none' ? 'Upload the contract (PDF). The client gets it by email and in their account, signs it, and uploads it back. A Pending job order moves on after that.'
          : state === 'sent' ? `Sent ${fmt(c.contract_sent_at)}. Waiting for the client to upload the signed copy.`
          : `Signed copy received ${fmt(c.signed_at)}.`}
      </p>
      <div className={`rounded-lg border px-3.5 py-3 flex flex-col sm:flex-row sm:items-center gap-3 ${state === 'signed' ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-200 bg-slate-50'}`}>
        <span className={`w-9 h-9 rounded-lg bg-white ring-1 flex items-center justify-center flex-shrink-0 ${state === 'signed' ? 'ring-emerald-200 text-emerald-600' : 'ring-slate-200 text-slate-500'}`}>
          {state === 'signed' ? <CheckCircle2 size={17} {...ICON} /> : state === 'sent' ? <Hourglass size={17} {...ICON} /> : <FileText size={17} {...ICON} />}
        </span>
        <div className="flex-1 min-w-0 flex flex-wrap gap-2">
          {c.contract_path && (
            <a href={`${API_HOST}/${c.contract_path}`} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50">
              <Eye size={14} {...ICON} />Contract
            </a>
          )}
          {c.signed_contract_path && (
            <a href={`${API_HOST}/${c.signed_contract_path}`} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-medium rounded-lg border border-emerald-200 bg-white text-emerald-700 hover:bg-emerald-50">
              <Eye size={14} {...ICON} />Signed copy
            </a>
          )}
          {!c.contract_path && <span className="text-sm text-slate-500 self-center">No contract yet</span>}
        </div>
        {!closed && (
          <button type="button" onClick={() => setUploading(true)}
            className={`inline-flex items-center justify-center gap-2 h-9 px-3.5 text-sm font-medium rounded-lg shadow-sm
              ${state === 'none' ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'}`}>
            <Upload size={15} {...ICON} />{state === 'none' ? 'Upload contract' : 'Send a new contract'}
          </button>
        )}
      </div>
      {state !== 'none' && !closed && <p className="text-[11px] text-slate-400 mt-1.5">Sending a new contract asks the client to sign again.</p>}

      {uploading && (
        <ContractUploadModal jo={jo} again={state !== 'none'} onClose={() => setUploading(false)}
          onSent={(contract, msg) => {
            setC({ ...contract, signed_contract_path: null, signed_contract_name: null, signed_at: null })
            setUploading(false); showToast?.(msg)
          }} />
      )}
    </fieldset>
  )
}

/* Upload window: drop the PDF here (or click to choose), check it, then send */
const UPLOAD_KIND = {
  contract: {
    endpoint: '/api/job-orders/contract.php', field: 'contract', title: 'Send contract', titleAgain: 'Send a new contract',
    what: 'contract', note: 'The client gets an email with the contract attached and an SMS. They download it, sign it, and upload the signed copy in their account.',
    noteAgain: ' The earlier signed copy will be replaced.',
  },
  report: {
    endpoint: '/api/job-orders/completion-report.php', field: 'report', title: 'Send completion report', titleAgain: 'Send a new completion report',
    what: 'completion report', note: 'The client gets an email with the report attached and an SMS, and can download it any time in My job orders.',
    noteAgain: ' It replaces the report sent earlier.',
  },
}

function ContractUploadModal({ jo, again, onClose, onSent, kind = 'contract' }) {
  const K = UPLOAD_KIND[kind]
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
    if (!file) return setError(`Choose the ${K.what} PDF.`)
    setBusy(true); setError(null)
    try {
      const fd = new FormData()
      fd.append('job_order_id', jo.id)
      fd.append(K.field, file)
      const res = (await api.post(K.endpoint, fd, { headers: { 'Content-Type': 'multipart/form-data' } })).data
      if (res?.success === false) throw new Error(res.error)
      onSent(res.contract || res.report, res?.message || 'Sent.')
    } catch (e) { setError(e?.response?.data?.error || e?.message || `Could not send the ${K.what}.`) }
    setBusy(false)
  }

  return createPortal(
    <div className="fixed inset-0 z-[1001] flex items-center justify-center p-4">
      <div className="sc-fade absolute inset-0 bg-slate-900/20 backdrop-blur-[1px]" onClick={() => !busy && onClose()} />
      <div role="dialog" aria-modal="true" aria-labelledby="contract-title"
        className="sc-pop relative w-full max-w-md bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/5 overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-3.5">
            <span className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center flex-shrink-0"><FileText size={18} {...ICON} /></span>
            <div>
              <h3 id="contract-title" className="text-lg font-semibold text-slate-900">{again ? K.titleAgain : K.title}</h3>
              <p className="text-sm text-slate-500 mt-0.5">{jo.job_order_code}{jo.client_name ? ` · ${jo.client_name}` : ''}</p>
            </div>
          </div>
          <button type="button" onClick={() => !busy && onClose()} aria-label="Close"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"><X size={18} {...ICON} /></button>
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
                <span className="text-sm text-slate-700">Drop the {K.what} PDF here or <span className="font-semibold text-emerald-700">browse</span></span>
                <span className="text-xs text-slate-400">PDF only, up to 10 MB</span>
              </>
            )}
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            {K.note}
            {again && K.noteAgain}
          </p>
          {error && <p className="flex items-center gap-1.5 text-xs text-red-600"><AlertCircle size={13} {...ICON} />{error}</p>}
        </div>
        <div className="px-6 py-4 border-t border-slate-100 bg-slate-50/60 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy}
            className="inline-flex items-center justify-center h-9 px-4 text-sm font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg shadow-sm disabled:opacity-60">Cancel</button>
          <button type="button" onClick={send} disabled={busy || !file}
            className="inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-sm disabled:opacity-60">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} {...ICON} />}{busy ? 'Sending…' : 'Send to client'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ── Complete job orders: "…" menu with Edit and the completion report ──
function CompleteActions({ jo, onEdit, onSendReport, onError }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const [making, setMaking] = useState(false)
  const btnRef = useRef(null), menuRef = useRef(null)
  const sent = !!jo.report_path

  useEffect(() => {
    if (!open) return
    const r = btnRef.current?.getBoundingClientRect()
    if (r) {
      const W = 230, H = 136
      const below = window.innerHeight - r.bottom > H + 12
      setPos({ left: Math.max(8, Math.min(r.right - W, window.innerWidth - W - 8)), top: below ? r.bottom + 6 : r.top - H - 6, width: W })
    }
    const close = e => {
      if (e.type === 'keydown' && e.key !== 'Escape') return
      if (e.type === 'mousedown' && (menuRef.current?.contains(e.target) || btnRef.current?.contains(e.target))) return
      setOpen(false)
    }
    const shut = () => setOpen(false)
    document.addEventListener('mousedown', close); document.addEventListener('keydown', close)
    window.addEventListener('scroll', shut, true); window.addEventListener('resize', shut)
    return () => {
      document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close)
      window.removeEventListener('scroll', shut, true); window.removeEventListener('resize', shut)
    }
  }, [open, sent])

  const pick = fn => () => { setOpen(false); fn() }
  const makePdf = async () => {
    setMaking(true)
    try { await downloadJobOrderPdf(jo) }
    catch (e) { onError?.(e?.response?.data?.error || e?.message || 'Could not make the PDF.') }
    setMaking(false)
  }
  const item = 'w-full flex items-center gap-2.5 px-3 py-2 text-sm rounded-md text-left whitespace-nowrap transition-colors'

  return (
    <>
      <button ref={btnRef} onClick={() => setOpen(o => !o)} aria-label={`Actions for ${jo.job_order_code}`} aria-haspopup="menu" aria-expanded={open}
        className={`relative inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${open ? 'bg-slate-100 text-slate-900' : ''}`}>
        {making ? <Loader2 size={15} className="animate-spin" /> : <MoreHorizontal size={16} {...ICON} />}
        {!sent && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white" title="Completion report not sent yet" />}
      </button>
      {open && pos && createPortal(
        <div ref={menuRef} role="menu" style={{ position: 'fixed', top: pos.top, left: pos.left, width: pos.width }}
          className="sc-pop z-[1000] p-1 bg-white rounded-lg shadow-lg ring-1 ring-slate-900/10">
          <button role="menuitem" onClick={pick(onEdit)} className={`${item} text-slate-700 hover:bg-slate-50`}>
            <Pencil size={15} {...ICON} className="text-slate-400" /> Edit
          </button>
          <div className="my-1 h-px bg-slate-100" />
          {/* Sent once: it is already in the client's email and account, so no "send again" */}
          {!sent && (
            <button role="menuitem" onClick={pick(onSendReport)} className={`${item} text-emerald-700 hover:bg-emerald-50`}>
              <Send size={15} {...ICON} /> Send report to client
            </button>
          )}
          {sent && (
            <a role="menuitem" href={`${API_HOST}/${jo.report_path}`} target="_blank" rel="noreferrer" onClick={() => setOpen(false)}
              className={`${item} text-slate-700 hover:bg-slate-50`}>
              <Eye size={15} {...ICON} className="text-slate-400" /> View sent report
            </a>
          )}
          <button role="menuitem" onClick={pick(makePdf)} className={`${item} text-slate-700 hover:bg-slate-50`}>
            <FileText size={15} {...ICON} className="text-slate-400" /> Download system report
          </button>
        </div>,
        document.body
      )}
    </>
  )
}

/* "Send report to client": the system makes the report PDF and sends it. No upload needed. */
function SendReportConfirm({ jo, onClose, onSent }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const again = !!jo.report_path

  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape' && !busy) onClose() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const send = async () => {
    setBusy(true); setError(null)
    try {
      const file = await makeJobOrderPdfFile(jo)          // same PDF as "Download system report"
      const fd = new FormData()
      fd.append('job_order_id', jo.id)
      fd.append('report', file)
      const res = (await api.post('/api/job-orders/completion-report.php', fd, { headers: { 'Content-Type': 'multipart/form-data' } })).data
      if (res?.success === false) throw new Error(res.error)
      onSent(res?.message || 'Completion report sent.')
    } catch (e) { setError(e?.response?.data?.error || e?.message || 'Could not send the report.') }
    setBusy(false)
  }

  return createPortal(
    <div className="fixed inset-0 z-[1001] flex items-center justify-center p-4">
      <div className="sc-fade absolute inset-0 bg-slate-900/20 backdrop-blur-[1px]" onClick={() => !busy && onClose()} />
      <div role="alertdialog" aria-modal="true" aria-labelledby="report-title"
        className="sc-pop relative w-full max-w-sm bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/5 p-6">
        <span className="w-11 h-11 rounded-full flex items-center justify-center bg-emerald-50 text-emerald-600"><FileText size={20} {...ICON} /></span>
        <h3 id="report-title" className="mt-4 text-base font-semibold text-slate-900">{again ? 'Send the report again?' : 'Send the completion report?'}</h3>
        <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
          SkillConnect makes the report of <span className="font-medium text-slate-900">{jo.job_order_code}</span> (details, visits and photos)
          and emails it to <span className="font-medium text-slate-900">{jo.client_name || 'the client'}</span> with an SMS.
          {again && ' It replaces the report sent earlier.'}
        </p>
        {error && <p className="mt-3 flex items-center gap-1.5 text-xs text-red-600"><AlertCircle size={13} {...ICON} />{error}</p>}
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onClose} disabled={busy}
            className="flex-1 inline-flex items-center justify-center h-9 px-4 text-sm font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg shadow-sm disabled:opacity-60">Cancel</button>
          <button type="button" onClick={send} disabled={busy}
            className="flex-1 inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-sm disabled:opacity-60">
            {busy ? <Loader2 size={16} className="animate-spin" /> : <Send size={15} {...ICON} />}{busy ? 'Sending…' : 'Send'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}