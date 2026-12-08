import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import {
  Search, FileText, Eye, X, CheckCircle2, AlertCircle, AlertTriangle, ShieldCheck, ShieldAlert, ShieldX,
  Shield, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronDown, ArrowUp, ArrowDown, ArrowUpDown,
  Sparkles, Loader2, ExternalLink, CalendarClock, FileImage, Check,
} from 'lucide-react'
import { apiGet } from '../../../utils/api'
import { createPortal } from 'react-dom'
import { useAutoRefresh } from '../../../utils/useAutoRefresh'

const ICON = { strokeWidth: 1.75 }
const API = 'https://saddlebrown-swan-877763.hostingersite.com/backend/api'

// ── Auth headers / fetch ───────────────────────────────────────
const authHeaders = () => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${JSON.parse(localStorage.getItem('sc_user') || 'null')?.token}`,
})
const authFetch = (url, opts = {}) => fetch(url, { ...opts, headers: { ...authHeaders(), ...(opts.headers || {}) } })

// Loads a license file through fetch-image.php and returns a temporary link to it
async function loadLicenseFile(path) {
  const res  = await authFetch(`${API}/licenses/fetch-image.php?path=${encodeURIComponent(path)}`)
  const data = await res.json()
  if (!data.success) throw new Error(data.error || 'Could not load file')
  const bytes = Uint8Array.from(atob(data.base64), c => c.charCodeAt(0))
  return { url: URL.createObjectURL(new Blob([bytes], { type: data.media_type })), type: data.media_type, base64: data.base64 }
}

// Each license FILE is scanned only once: the result is saved with the file it came from
const SCANNABLE = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']

// Gemini check result saved in ai_scan_result (null for old Groq scans / never checked)
function aiOf(l) {
  if (!l?.ai_scan_result) return null
  try {
    const r = typeof l.ai_scan_result === 'string' ? JSON.parse(l.ai_scan_result) : l.ai_scan_result
    return r && r.status ? r : null
  } catch { return null }
}
// Old Groq scans count as "not scanned", so they get checked once with Gemini
function scannedAlready(l) {
  const r = aiOf(l)
  if (!r || r.status === 'unavailable') return false
  return r.file_path ? r.file_path === l.file_path : true
}

const AI_STATE = {
  verified:    { label: 'AI verified', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', icon: ShieldCheck },
  review:      { label: 'For review',  cls: 'bg-amber-50 text-amber-700 ring-amber-200',       icon: ShieldAlert },
  rejected:    { label: 'Rejected',    cls: 'bg-red-50 text-red-700 ring-red-200',             icon: ShieldX },
  unavailable: { label: 'Not checked', cls: 'bg-slate-50 text-slate-600 ring-slate-200',       icon: Shield },
}
function AiBadge({ status }) {
  const a = AI_STATE[status]
  if (!a) return null
  return (
    <span title="Gemini license check" className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ring-1 ring-inset text-xs font-medium whitespace-nowrap ${a.cls}`}>
      <a.icon size={12} {...ICON} />{a.label}
    </span>
  )
}

// ── Local styles ───────────────────────────────────────────────
const styles = `
  .sc-page, .sc-page h1, .sc-page h2, .sc-page h3, .sc-page h4 {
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

function useEscapeAndLock(onClose) {
  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])
}

// ── Expiry helpers (same rules as before) ──────────────────────
const isExpired = d => !!d && new Date(d) < new Date()
const isExpiringSoon = d => { if (!d) return false; const diff = new Date(d) - new Date(); return diff > 0 && diff < 30 * 86400000 }
const stateOf = l => !l.expiry_date ? 'none' : isExpired(l.expiry_date) ? 'expired' : isExpiringSoon(l.expiry_date) ? 'expiring' : 'valid'

const STATE = {
  valid:    { label: 'Valid',         cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', icon: ShieldCheck, text: 'text-slate-700' },
  expiring: { label: 'Expiring soon', cls: 'bg-amber-50 text-amber-700 ring-amber-200',       icon: ShieldAlert, text: 'text-amber-700' },
  expired:  { label: 'Expired',       cls: 'bg-red-50 text-red-700 ring-red-200',             icon: ShieldX,     text: 'text-red-600' },
  none:     { label: 'Perk · no expiry', cls: 'bg-violet-50 text-violet-700 ring-violet-200', icon: Sparkles,    text: 'text-violet-600' },
}

const fmtDate = s => { if (!s) return '—'; const d = new Date(String(s).slice(0, 10) + 'T00:00'); return isNaN(d) ? s : d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) }
function relExpiry(s) {
  if (!s) return ''
  const days = Math.round((new Date(String(s).slice(0, 10) + 'T00:00') - new Date(new Date().toDateString())) / 86400000)
  if (days === 0) return 'Expires today'
  if (days > 0) return days < 60 ? `In ${days} day${days === 1 ? '' : 's'}` : days < 365 ? `In ${Math.round(days / 30)} months` : `In ${(days / 365).toFixed(1).replace('.0', '')} years`
  const ago = -days
  return ago < 60 ? `${ago} day${ago === 1 ? '' : 's'} ago` : ago < 365 ? `${Math.round(ago / 30)} months ago` : `${(ago / 365).toFixed(1).replace('.0', '')} years ago`
}

// ── Shared bits (same as the other pages) ──────────────────────
const Skel = ({ className = '' }) => <div className={`sc-skel ${className}`} />

const AVATAR_TONES = [
  'bg-emerald-50 text-emerald-700 ring-emerald-100',
  'bg-sky-50 text-sky-700 ring-sky-100',
  'bg-violet-50 text-violet-700 ring-violet-100',
  'bg-amber-50 text-amber-700 ring-amber-100',
  'bg-rose-50 text-rose-700 ring-rose-100',
]
function Avatar({ name, size = 'w-8 h-8', text = 'text-[11px]' }) {
  const ini = (name || '?').split(' ').filter(Boolean).map(n => n[0]).join('').slice(0, 2).toUpperCase()
  return <div className={`${size} ${text} rounded-full ring-1 flex items-center justify-center font-semibold flex-shrink-0 ${AVATAR_TONES[((name || '?').charCodeAt(0) || 0) % AVATAR_TONES.length]}`}>{ini}</div>
}

function StateBadge({ state }) {
  const s = STATE[state]
  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ring-1 ring-inset text-xs font-medium whitespace-nowrap ${s.cls}`}>
      <s.icon size={12} {...ICON} />{s.label}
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

const btnPrimary = 'inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-60'
const btnSecondary = 'inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2'
const iconBtn = 'inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-40 disabled:pointer-events-none'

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

function SortHeader({ label, sortKey, sort, onSort }) {
  const active = sort.key === sortKey
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <th className="px-5 py-2.5 font-medium whitespace-nowrap">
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

function Chip({ children, onRemove }) {
  return (
    <span className="inline-flex items-center gap-1 h-6 pl-2 pr-1 rounded-md bg-white border border-slate-200 text-xs font-medium text-slate-700">
      {children}
      <button onClick={onRemove} aria-label="Remove filter" className="p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"><X size={12} {...ICON} /></button>
    </span>
  )
}

// ── File viewer ────────────────────────────────────────────────
/* Shown at the top of the viewer: the automatic scan and its result */
function ScanBar({ scan, onRetry }) {
  if (!scan) return null
  const box = 'flex items-center gap-3 px-5 py-3 border-b text-sm'
  if (scan.state === 'scanning') return (
    <div className={`${box} border-violet-100 bg-violet-50/60 text-violet-800`}>
      <Loader2 size={16} className="animate-spin flex-shrink-0" />
      <span>Checking the license with AI (ID, name and expiry date)…</span>
    </div>
  )
  if (scan.state === 'unsupported') return (
    <div className={`${box} border-slate-100 bg-slate-50 text-slate-600`}>
      <FileText size={16} {...ICON} className="text-slate-400 flex-shrink-0" />
      <span>Only JPG, PNG, WEBP or PDF files can be checked. Check this file yourself.</span>
    </div>
  )
  if (scan.state === 'failed') return (
    <div className={`${box} border-amber-100 bg-amber-50/70 text-amber-800`}>
      <AlertTriangle size={16} {...ICON} className="flex-shrink-0" />
      <span className="flex-1 min-w-0">{scan.error || 'The scan couldn’t read an expiry date.'} Nothing was changed.</span>
      <button onClick={onRetry} className="font-medium text-amber-900 underline underline-offset-2 hover:no-underline whitespace-nowrap">Try again</button>
    </div>
  )
  const st = scan.expiry ? (isExpired(scan.expiry) ? 'expired' : isExpiringSoon(scan.expiry) ? 'expiring' : 'valid') : 'none'
  const v = scan.v
  return (
    <div className="border-b border-slate-100 bg-white">
      <div className="flex items-center gap-3 px-5 py-3 text-sm">
        <span className="w-8 h-8 rounded-lg bg-violet-50 ring-1 ring-violet-100 text-violet-600 flex items-center justify-center flex-shrink-0"><Sparkles size={15} {...ICON} /></span>
        <div className="flex-1 min-w-0">
          <p className="text-slate-900"><span className="text-slate-500">Expiry date:</span> <span className="font-semibold">{fmtDate(scan.expiry)}</span> {scan.expiry && <span className="text-slate-500">· {relExpiry(scan.expiry)}</span>}</p>
          <p className="text-xs text-slate-500">
            {scan.fresh ? 'Checked just now and saved.' : 'Checked earlier.'}{' '}
            <button onClick={onRetry} className="font-medium text-violet-700 underline underline-offset-2 hover:no-underline">Check again</button>
          </p>
        </div>
        <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1.5">
          <StateBadge state={st} />
          {v && <AiBadge status={v.status} />}
        </div>
      </div>
      {v && (
        <div className="px-5 pb-3 text-xs text-slate-600 space-y-1">
          <p>
            <span className="text-slate-500">Name on ID:</span> <span className="font-medium text-slate-800">{v.read?.name || '—'}</span>
            {v.document_type && <span className="text-slate-500"> · {v.document_type}</span>}
          </p>
          {v.problems?.length > 0 && (
            <ul className="list-disc pl-4 space-y-0.5 text-amber-800">
              {v.problems.map((p, i) => <li key={i}>{p}</li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

function FileViewer({ file, onClose, onRetryScan }) {
  useEscapeAndLock(onClose)
  return createPortal(
    <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
      <div className="sc-fade absolute inset-0 bg-slate-900/30 backdrop-blur-[1px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" className="sc-pop relative w-full max-w-3xl bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/5 flex flex-col overflow-hidden max-h-[92vh]">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-10 h-10 rounded-xl bg-emerald-50 ring-1 ring-emerald-100 text-emerald-600 flex items-center justify-center flex-shrink-0"><FileImage size={18} {...ICON} /></span>
            <div className="min-w-0">
              <p className="text-[15px] font-semibold text-slate-900 truncate">{file.name}</p>
              <p className="text-sm text-slate-500 truncate">{file.worker}</p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {file.url && <a href={file.url} target="_blank" rel="noreferrer" className={iconBtn} title="Open in new tab" aria-label="Open in new tab"><ExternalLink size={16} {...ICON} /></a>}
            <button onClick={onClose} aria-label="Close" className={iconBtn}><X size={18} {...ICON} /></button>
          </div>
        </div>
        {!file.loading && <ScanBar scan={file.scan} onRetry={onRetryScan} />}
        <div className="flex-1 overflow-auto bg-slate-100 min-h-[320px] sm:min-h-[440px] flex">
          {file.loading ? (
            <div className="m-auto flex flex-col items-center gap-3 py-20">
              <Loader2 size={22} className="animate-spin text-emerald-600" />
              <p className="text-sm text-slate-500">Loading file…</p>
            </div>
          ) : file.type?.startsWith('image/') ? (
            <div className="m-auto p-4 sm:p-6"><img src={file.url} alt={file.name} className="max-w-full max-h-[72vh] object-contain rounded-lg shadow-sm bg-white" /></div>
          ) : file.type === 'application/pdf' ? (
            <iframe src={file.url} title={file.name} className="w-full min-h-[520px] border-0" />
          ) : (
            <div className="m-auto flex flex-col items-center gap-3 py-16">
              <FileText size={28} {...ICON} className="text-slate-400" />
              <p className="text-sm text-slate-500">Preview isn’t available for this file type.</p>
              {file.url && <a href={file.url} target="_blank" rel="noreferrer" className={btnSecondary}><ExternalLink size={15} {...ICON} /> Open file</a>}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

// ── Licenses Page ──────────────────────────────────────────────
export default function LicensesPage() {
  const [licenses,     setLicenses]     = useState([])
  const [search,       setSearch]       = useState('')
  const [filterStatus, setFilterStatus] = useState('')
  const [filterDoc,    setFilterDoc]    = useState('')
  const [sort,         setSort]         = useState({ key: 'expiry_date', dir: 'asc' })
  const [loading,      setLoading]      = useState(true)
  const [toast,        setToast]        = useState(null)
  const [viewFile,     setViewFile]     = useState(null)
  const viewingId = useRef(null)   // license shown in the viewer (so a late scan result isn't shown on another one)
  const [page,         setPage]         = useState(1)
  const [perPage,      setPerPage]      = useState(10)

  const showToast = (msg, type = 'success') => { setToast({ msg, type }); setTimeout(() => setToast(null), 3500) }

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const lData = await apiGet('/api/licenses/list.php', { per_page: 500 })
      setLicenses(lData.licenses || [])
    } catch { if (!quiet) showToast('Failed to load licenses.', 'error') }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])
  useAutoRefresh(() => load(true))   // new data shows up without refreshing the tab
  useEffect(() => { setPage(1) }, [search, filterStatus, filterDoc, perPage])

  // View = open the file AND (the first time) read its expiry date automatically
  const openFile = async (l) => {
    const worker = l.worker_name || l.contact_name
    viewingId.current = l.id
    setViewFile({ loading: true, name: l.document_name, worker })
    let file
    try {
      file = await loadLicenseFile(l.file_path)
    } catch (err) {
      setViewFile(null)
      showToast('Could not open file: ' + err.message, 'error')
      return
    }
    if (viewingId.current !== l.id) return
    const canScan = SCANNABLE.includes(file.type)
    const done = scannedAlready(l)
    setViewFile({ ...file, name: l.document_name, worker, license: l,
      scan: done ? { state: 'done', expiry: l.expiry_date, v: aiOf(l) } : canScan ? { state: 'scanning' } : { state: 'unsupported' } })
    if (!done && canScan) runScan(l, file.base64, file.type)
  }

  const runScan = async (license, base64, mime) => {
    const setScan = scan => setViewFile(v => (v && viewingId.current === license.id ? { ...v, scan } : v))
    setScan({ state: 'scanning' })
    try {
      const scanResp = await authFetch(`${API}/licenses/scan.php`, {
        method: 'POST',
        body: JSON.stringify({
          image: base64,
          mime_type: mime || 'image/jpeg',
          user_id: license.user_id ?? license.contact_id,   // compare the ID with this worker's record
          expiry_date: license.expiry_date,
        }),
      })
      const scanData = await scanResp.json()
      const v = scanData.verification
      // Rejected / no expiry still has a result worth saving; only "unavailable" is a real failure
      if (!v || v.status === 'unavailable') throw new Error(scanData.error || 'Scan failed')

      const newExpiry = v.read?.expiry_date || ''
      await authFetch(`${API}/licenses/update.php`, {
        method: 'PUT',
        body: JSON.stringify({
          id: license.id,
          ai_scan_result: JSON.stringify({ ...v, file_path: license.file_path }),
          ...(newExpiry ? { expiry_date: newExpiry } : {}),
        }),
      })
      setScan({ state: 'done', expiry: newExpiry || license.expiry_date, fresh: true, v })
      load(true)
    } catch (err) {
      setScan({ state: 'failed', error: `The AI check didn’t work (${err.message || 'unknown error'}).` })
    }
  }

  useEffect(() => () => { if (viewFile?.url?.startsWith('blob:')) URL.revokeObjectURL(viewFile.url) }, [viewFile?.url])

  // ── Derived
  const rows = useMemo(() => licenses.map(l => ({ ...l, _state: stateOf(l), _name: l.worker_name || l.contact_name || '—' })), [licenses])

  const counts = useMemo(() => {
    const c = { all: rows.length, valid: 0, expiring: 0, expired: 0, none: 0 }
    rows.forEach(r => c[r._state]++)
    return c
  }, [rows])

  const docTypes = useMemo(() => [...new Set(rows.map(r => r.document_name).filter(Boolean))].sort(), [rows])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    const list = rows.filter(r =>
      (!filterStatus || r._state === filterStatus) &&
      (!filterDoc || r.document_name === filterDoc) &&
      (!q || [r._name, r.document_name, String(r.id)].some(v => String(v || '').toLowerCase().includes(q)))
    )
    const val = r => sort.key === 'expiry_date' ? (r.expiry_date ? new Date(r.expiry_date).getTime() : Infinity)
      : sort.key === '_name' ? r._name.toLowerCase() : String(r[sort.key] || '').toLowerCase()
    return [...list].sort((a, b) => {
      const A = val(a), B = val(b)
      const r = typeof A === 'number' ? A - B : A.localeCompare(B)
      return sort.dir === 'asc' ? r : -r
    })
  }, [rows, search, filterStatus, filterDoc, sort])

  const totalPages = Math.max(1, Math.ceil(filtered.length / perPage))
  const safePage = Math.min(page, totalPages)
  const pageItems = filtered.slice((safePage - 1) * perPage, safePage * perPage)
  const onSort = key => setSort(s => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }))
  const hasFilters = search || filterStatus || filterDoc
  const clearFilters = () => { setSearch(''); setFilterStatus(''); setFilterDoc('') }
  const statusLabel = { valid: 'Valid', expiring: 'Expiring soon', expired: 'Expired', none: 'Perks' }

  const closeViewer = useCallback(() => { viewingId.current = null; setViewFile(null) }, [])

  const rowBtn = 'inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-slate-200 text-sm font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 disabled:opacity-40 disabled:pointer-events-none'

  const actions = l => (
    <div className="flex items-center justify-end gap-1.5">
      <button onClick={() => openFile(l)} disabled={!l.file_path} title={l.file_path ? 'View the license (its expiry date is read automatically)' : 'No file attached'} className={rowBtn}>
        <Eye size={15} {...ICON} /><span className="hidden md:inline">View</span>
      </button>
    </div>
  )

  return (
    <div className="sc-page max-w-7xl space-y-5">
      <style>{styles}</style>
      <Toast toast={toast} />

      {/* Header */}
      <div>
        <h1 className="text-2xl sm:text-[28px] font-semibold text-slate-900 tracking-tight">Licenses</h1>
        <p className="text-sm text-slate-500 mt-1">Worker licenses and certifications. Keep them current before assigning jobs.</p>
      </div>

      {/* Table card */}
      <section className="bg-white rounded-xl border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center gap-2 border-b border-slate-100">
          <StatusDropdown
            value={filterStatus}
            onChange={setFilterStatus}
            loading={loading}
            options={[
              { value: '',         label: 'All statuses',  count: counts.all },
              { value: 'valid',    label: 'Valid',         count: counts.valid,    dot: 'bg-emerald-500' },
              { value: 'expiring', label: 'Expiring soon', count: counts.expiring, dot: 'bg-amber-400' },
              { value: 'expired',  label: 'Expired',       count: counts.expired,  dot: 'bg-red-500' },
              { value: 'none',     label: 'Perks',         count: counts.none,     dot: 'bg-violet-500' },
            ]}
          />
          <div className="flex flex-1 items-center gap-2 sm:justify-end">
            <div className="relative flex-1 sm:max-w-xs">
              <Search size={16} {...ICON} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input className="w-full h-9 pl-9 pr-9 text-sm border border-slate-200 rounded-lg bg-white shadow-sm placeholder-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                placeholder="Search worker or document" value={search} onChange={e => setSearch(e.target.value)} />
              {search && <button onClick={() => setSearch('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700"><X size={14} {...ICON} /></button>}
            </div>
            <SelectBox value={filterDoc} onChange={setFilterDoc} className="w-44 flex-shrink-0">
              <option value="">All documents</option>
              {docTypes.map(d => <option key={d} value={d}>{d}</option>)}
            </SelectBox>
          </div>
        </div>

        {hasFilters && !loading && (
          <div className="px-5 py-2.5 flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50/50 text-sm">
            <span className="text-slate-500">{filtered.length} result{filtered.length !== 1 ? 's' : ''}</span>
            {search && <Chip onRemove={() => setSearch('')}>“{search}”</Chip>}
            {filterStatus && <Chip onRemove={() => setFilterStatus('')}>{statusLabel[filterStatus]}</Chip>}
            {filterDoc && <Chip onRemove={() => setFilterDoc('')}>{filterDoc}</Chip>}
            <button onClick={clearFilters} className="ml-auto text-sm font-medium text-emerald-700 hover:text-emerald-800">Clear all</button>
          </div>
        )}

        {loading ? (
          <div className="divide-y divide-slate-100">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="px-5 py-3.5 flex items-center gap-3">
                <Skel className="w-9 h-9 rounded-full" />
                <div className="flex-1 space-y-2"><Skel className="h-3 w-40" /><Skel className="h-2.5 w-24" /></div>
                <Skel className="hidden md:block h-3 w-28" />
                <Skel className="h-5 w-20 rounded-md" />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          hasFilters
            ? <EmptyState icon={Search} title="No matching licenses" text="Try a different search or remove a filter." action={<button onClick={clearFilters} className={btnSecondary}>Clear filters</button>} />
            : <EmptyState icon={FileText} title="No licenses yet" text="Licenses that workers upload will appear here." />
        ) : (
          <>
            <ul className="sm:hidden divide-y divide-slate-100">
              {pageItems.map((l, i) => (
                <li key={l.id} className="sc-rise px-4 py-3.5 flex items-start gap-3" style={{ animationDelay: `${i * 30}ms` }}>
                  <Avatar name={l._name} size="w-10 h-10" text="text-xs" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium text-slate-900 truncate">{l._name}</p>
                      <StateBadge state={l._state} />
                    </div>
                    <p className="text-xs text-slate-600 truncate mt-0.5">{l.document_name}</p>
                    {aiOf(l) && <div className="mt-1"><AiBadge status={aiOf(l).status} /></div>}
                    <p className={`text-xs mt-0.5 ${STATE[l._state].text}`}>{l.expiry_date ? `${fmtDate(l.expiry_date)} · ${relExpiry(l.expiry_date)}` : 'No expiry date'}</p>
                  </div>
                  {actions(l)}
                </li>
              ))}
            </ul>

            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-slate-500 bg-slate-50/80 border-b border-slate-100">
                    <SortHeader label="Worker"   sortKey="_name"         sort={sort} onSort={onSort} />
                    <SortHeader label="Document" sortKey="document_name" sort={sort} onSort={onSort} />
                    <SortHeader label="Expires"  sortKey="expiry_date"   sort={sort} onSort={onSort} />
                    <th className="px-5 py-2.5 font-medium">Status</th>
                    <th className="px-5 py-2.5 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pageItems.map((l, i) => (
                    <tr key={l.id} className="sc-rise group hover:bg-slate-50/70 transition-colors" style={{ animationDelay: `${i * 25}ms` }}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={l._name} size="w-9 h-9" text="text-xs" />
                          <span>
                            <span className="block font-medium text-slate-900 whitespace-nowrap">{l._name}</span>
                            <span className="block text-xs text-slate-500 tabular-nums">License #{l.id}</span>
                          </span>
                        </div>
                      </td>
                      <td className="px-5 py-3">
                        <button onClick={() => l.file_path && openFile(l)} disabled={!l.file_path}
                          className="flex items-center gap-3 text-left rounded-md disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500">
                          <span className="w-9 h-9 rounded-lg bg-slate-50 ring-1 ring-slate-200 text-slate-500 flex items-center justify-center flex-shrink-0"><FileText size={16} {...ICON} /></span>
                          <span className="min-w-0">
                            <span className={`block font-medium text-slate-900 truncate max-w-[220px] ${l.file_path ? 'group-hover:text-emerald-700' : ''}`}>{l.document_name}</span>
                            <span className="block text-xs text-slate-500">{l.file_path ? 'File attached' : 'No file'}</span>
                          </span>
                        </button>
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <p className="text-slate-900 tabular-nums">{fmtDate(l.expiry_date)}</p>
                        <p className={`text-xs ${STATE[l._state].text}`}>{relExpiry(l.expiry_date) || 'No expiry date'}</p>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <StateBadge state={l._state} />
                          {aiOf(l) && <AiBadge status={aiOf(l).status} />}
                        </div>
                      </td>
                      <td className="px-5 py-3">{actions(l)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination page={safePage} total={filtered.length} perPage={perPage} onPage={setPage} onPerPage={setPerPage} />
          </>
        )}
      </section>

      {viewFile && <FileViewer file={viewFile} onClose={closeViewer}
        onRetryScan={() => viewFile.license && runScan(viewFile.license, viewFile.base64, viewFile.type)} />}
    </div>
  )
}