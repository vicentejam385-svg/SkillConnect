import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import {
  Plus, X, CheckCircle2, AlertCircle, Search, FileSignature, Wrench, Tags, Loader2, Lock,
  Users, HardHat, UserCog, Briefcase, CalendarClock, Inbox, Hash, ChevronDown, Check,
} from 'lucide-react'
import { apiGet, apiPost } from '../../../utils/api'
import { createPortal } from 'react-dom'
import { useAutoRefresh } from '../../../utils/useAutoRefresh'

const ICON = { strokeWidth: 1.75 }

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
  @media (prefers-reduced-motion: reduce) { .sc-skel::after, .sc-rise, .sc-fade, .sc-pop { animation: none; } }
`

// ── Shared bits (same as the other pages) ──────────────────────
const Skel = ({ className = '' }) => <div className={`sc-skel ${className}`} />

const btnPrimary = 'inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-60'
const btnSecondary = 'inline-flex items-center justify-center gap-2 h-9 px-4 text-sm font-medium bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2'
const iconBtn = 'inline-flex items-center justify-center w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500'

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

function EmptyState({ icon: Icon, title, text, action }) {
  return (
    <div className="py-14 flex flex-col items-center justify-center text-center px-6">
      <div className="w-12 h-12 rounded-xl bg-slate-50 ring-1 ring-slate-100 text-slate-400 flex items-center justify-center"><Icon size={22} {...ICON} /></div>
      <p className="mt-3 text-sm font-semibold text-slate-800">{title}</p>
      {text && <p className="text-sm text-slate-500 mt-1 max-w-[300px]">{text}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}


// ── Status data (matches the statuses table) ───────────────────
const STATUSES = [
  { id: 1,  entity: 'user',      label: 'Active'       },
  { id: 2,  entity: 'user',      label: 'Inactive'     },
  { id: 3,  entity: 'user',      label: 'Suspended'    },
  { id: 4,  entity: 'user',      label: 'Pending'      },
  { id: 5,  entity: 'user',      label: 'Under Review' },
  { id: 6,  entity: 'user',      label: 'Blacklisted'  },
  { id: 7,  entity: 'user',      label: 'On Leave'     },
  { id: 8,  entity: 'inquiry',   label: 'New'          },
  { id: 9,  entity: 'inquiry',   label: 'Won'          },
  { id: 10, entity: 'inquiry',   label: 'Lost'         },
  { id: 11, entity: 'schedule',  label: 'Pending'      },
  { id: 12, entity: 'schedule',  label: 'Scheduled'    },
  { id: 13, entity: 'schedule',  label: 'In Progress'  },
  { id: 14, entity: 'schedule',  label: 'Complete'     },
  { id: 15, entity: 'schedule',  label: 'Cancelled'    },
  { id: 16, entity: 'job_order', label: 'Pending'      },
  { id: 17, entity: 'job_order', label: 'Active'       },
  { id: 18, entity: 'job_order', label: 'Complete'     },
  { id: 19, entity: 'job_order', label: 'On Hold'      },
  { id: 20, entity: 'job_order', label: 'Under Review' },
  { id: 21, entity: 'job_order', label: 'Scheduled'    },
  { id: 22, entity: 'job_order', label: 'In Progress'  },
  { id: 23, entity: 'job_order', label: 'Cancelled'    },
]

const ENTITIES = [
  { key: 'user',      label: 'Accounts',   icon: Users,         text: 'Clients, workers and admins' },
  { key: 'inquiry',   label: 'Inquiries',  icon: Inbox,         text: 'Incoming project requests' },
  { key: 'schedule',  label: 'Schedules',  icon: CalendarClock, text: 'Site visits' },
  { key: 'job_order', label: 'Job orders', icon: Briefcase,     text: 'From review to completion' },
]

const toneFor = label =>
  ['Active', 'Complete', 'Won'].includes(label)                              ? ['bg-emerald-50 text-emerald-700 ring-emerald-200', 'bg-emerald-500']
  : ['Scheduled'].includes(label)                                            ? ['bg-cyan-50 text-cyan-700 ring-cyan-200', 'bg-cyan-500']
  : ['Blacklisted', 'Suspended', 'Cancelled', 'Lost'].includes(label)        ? ['bg-red-50 text-red-700 ring-red-200', 'bg-red-500']
  : ['Pending'].includes(label)                                              ? ['bg-yellow-50 text-yellow-800 ring-yellow-200', 'bg-yellow-500']
  : ['New'].includes(label)                                                  ? ['bg-sky-50 text-sky-700 ring-sky-200', 'bg-sky-500']
  : ['Under Review'].includes(label)                                         ? ['bg-violet-50 text-violet-700 ring-violet-200', 'bg-violet-500']
  : ['In Progress'].includes(label)                                          ? ['bg-amber-50 text-amber-700 ring-amber-200', 'bg-amber-500']
  : ['On Hold', 'On Leave'].includes(label)                                  ? ['bg-orange-50 text-orange-700 ring-orange-200', 'bg-orange-500']
  : ['bg-gray-50 text-gray-600 ring-gray-200', 'bg-gray-400']

// ── Sections ───────────────────────────────────────────────────
const SECTIONS = [
  { key: 'org_types',       label: 'Contract types',  icon: FileSignature, title: 'Contract types',  text: 'How long a job order runs. Used to work out end dates and visit counts.', single: 'contract type',  placeholder: 'e.g. 2 Months', hint: 'A length of time, e.g. 2 Weeks, 3 Months or 1 Year.', endpoint: '/api/config/contract-types.php' },
  { key: 'specializations', label: 'Specializations', icon: Wrench,        title: 'Specializations', text: 'Trades your workers are skilled in. Used to match workers to job orders.',     single: 'specialization', placeholder: 'Electrician', hint: 'Letters only, e.g. Electrician or Masonry & Concrete.',     endpoint: '/api/config/specializations.php' },
  { key: 'statuses',        label: 'Statuses',        icon: Tags,          title: 'Statuses',        text: 'Stages each record can be in. These are built into the system.' },
]

// ── Choices for the Add popup (no typing) ──────────────────────
const plural = (n, unit) => `${n} ${unit}${n > 1 ? 's' : ''}`
const CONTRACT_CHOICES = [
  { group: 'Days',   items: [1, 2, 3, 4, 5, 6].map(n => plural(n, 'Day')) },
  { group: 'Weeks',  items: [1, 2, 3].map(n => plural(n, 'Week')) },
  { group: 'Months', items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(n => plural(n, 'Month')) },
  { group: 'Years',  items: [1, 2, 3, 4, 5].map(n => plural(n, 'Year')).concat('5 Years ++') },
]
const SPECIALIZATION_CHOICES = [
  { group: 'Building', items: ['New Construction', 'Renovation & Remodeling', 'Repair & Maintenance', 'Demolition', 'Project Management'] },
  { group: 'Structure', items: ['Masonry', 'Concrete Works', 'Steel Works', 'Welding & Fabrication', 'Roofing', 'Waterproofing'] },
  { group: 'Utilities', items: ['Electrical Installation', 'Plumbing Services', 'HVAC / Aircon Installation', 'Solar Panel Installation', 'CCTV & Security Systems'] },
  { group: 'Finishing', items: ['Carpentry', 'Cabinet Making', 'Painting & Finishing', 'Tile Installation', 'Flooring', 'Ceiling & Drywall', 'Glass & Aluminum Works', 'Interior Design'] },
  { group: 'Outdoor', items: ['Landscaping', 'Fencing & Gates'] },
]

// Searchable dropdown; options already added are shown but can't be picked
function ChoicePicker({ groups, value, onChange, taken, placeholder }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [pos, setPos] = useState(null)
  const btnRef = useRef(null), panelRef = useRef(null), searchRef = useRef(null)
  const isTaken = n => taken.has(n.toLowerCase())

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect(); if (!r) return
    const below = window.innerHeight - r.bottom - 8
    const h = Math.min(300, Math.max(below, r.top - 8))
    setPos({ left: r.left, width: r.width, maxH: h, ...(below >= 220 || below >= r.top ? { top: r.bottom + 4 } : { bottom: window.innerHeight - r.top + 4 }) })
  }
  useEffect(() => {
    if (!open) return
    place(); setTimeout(() => searchRef.current?.focus(), 0)
    const onDown = e => { if (!panelRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) setOpen(false) }
    const onKey = e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btnRef.current?.focus() } }
    window.addEventListener('resize', place); window.addEventListener('scroll', place, true)
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true)
      document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true)
    }
  }, [open])

  const term = q.trim().toLowerCase()
  const shown = groups.map(g => ({ ...g, items: g.items.filter(i => !term || i.toLowerCase().includes(term)) })).filter(g => g.items.length)
  const left = groups.reduce((n, g) => n + g.items.filter(i => !isTaken(i)).length, 0)

  return (
    <>
      <button ref={btnRef} type="button" onClick={() => { setQ(''); setOpen(o => !o) }} aria-haspopup="listbox" aria-expanded={open}
        className={`w-full h-10 px-3 flex items-center justify-between gap-2 text-sm rounded-lg bg-white shadow-sm border transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/20 ${open ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200 hover:border-slate-300'}`}>
        <span className={value ? 'text-slate-900' : 'text-slate-400'}>{value || placeholder}</span>
        <ChevronDown size={16} {...ICON} className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && pos && createPortal(
        <div ref={panelRef} style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}
          className="sc-fade fixed z-[1000] flex flex-col bg-white border border-slate-200 rounded-xl shadow-xl ring-1 ring-slate-900/5 overflow-hidden">
          <div className="p-2 border-b border-slate-100">
            <div className="relative">
              <Search size={14} {...ICON} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input ref={searchRef} value={q} onChange={e => setQ(e.target.value)} placeholder="Search…"
                className="w-full h-8 pl-8 pr-2 text-sm rounded-md bg-slate-50 border border-slate-200 focus:outline-none focus:border-emerald-500 focus:bg-white" />
            </div>
          </div>
          <ul role="listbox" className="flex-1 overflow-y-auto overscroll-contain py-1">
            {left === 0 && !term && <li className="px-3 py-6 text-center text-sm text-slate-500">Everything in this list is already added.</li>}
            {shown.length === 0 && <li className="px-3 py-6 text-center text-sm text-slate-500">No match.</li>}
            {shown.map(g => (
              <li key={g.group}>
                <p className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{g.group}</p>
                <ul>
                  {g.items.map(i => {
                    const used = isTaken(i), on = value === i
                    return (
                      <li key={i}>
                        <button type="button" role="option" aria-selected={on} disabled={used}
                          onClick={() => { onChange(i); setOpen(false); btnRef.current?.focus() }}
                          className={`w-full px-3 py-1.5 flex items-center justify-between gap-2 text-sm text-left transition-colors ${
                            used ? 'text-slate-300 cursor-not-allowed' : on ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700 hover:bg-slate-50'}`}>
                          {i}
                          {used ? <span className="text-[11px] text-slate-400">Added</span> : on && <Check size={14} {...ICON} className="text-emerald-600" />}
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ))}
          </ul>
        </div>,
        document.body
      )}
    </>
  )
}

// ── Add modal ──────────────────────────────────────────────────
function AddModal({ section, existing, saving, onClose, onSave }) {
  const [name, setName] = useState('')
  useEffect(() => {
    const onKey = e => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [onClose])

  const isContract = section.key === 'org_types'
  const groups = isContract ? CONTRACT_CHOICES : SPECIALIZATION_CHOICES
  const taken = useMemo(() => new Set(existing.map(i => (i.name || '').trim().toLowerCase())), [existing])
  const submit = () => { if (name && !taken.has(name.toLowerCase()) && !saving) onSave(name) }

  return createPortal(
    <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
      <div className="sc-fade absolute inset-0 bg-slate-900/20 backdrop-blur-[1px]" onClick={onClose} />
      <div role="dialog" aria-modal="true" className="sc-pop relative w-full max-w-md bg-white rounded-2xl shadow-2xl ring-1 ring-slate-900/5 overflow-hidden">
        <div className="flex items-start justify-between gap-3 px-6 pt-6 pb-5 border-b border-slate-100">
          <div className="flex items-start gap-4">
            <span className="w-11 h-11 rounded-xl bg-emerald-50 ring-1 ring-emerald-100 text-emerald-600 flex items-center justify-center flex-shrink-0"><section.icon size={20} {...ICON} /></span>
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Add {section.single}</h3>
              <p className="text-sm text-slate-500 mt-0.5">It’ll be available everywhere right away.</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close" className={iconBtn}><X size={18} {...ICON} /></button>
        </div>
        <div className="px-6 py-5">
          <label className="block text-sm font-medium text-slate-700 mb-1.5">{isContract ? 'Length' : 'Specialization'}<span className="text-red-500 ml-0.5">*</span></label>
          <ChoicePicker groups={groups} value={name} onChange={setName} taken={taken}
            placeholder={isContract ? 'Select a length of time' : 'Select a specialization'} />
          <p className="text-xs text-slate-500 mt-1.5">Ones already added are greyed out.</p>
        </div>
        <div className="flex justify-end gap-2 px-6 py-4 border-t border-slate-100 bg-slate-50/60">
          <button onClick={onClose} className={btnSecondary}>Cancel</button>
          <button onClick={submit} disabled={!name || saving} className={btnPrimary}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} {...ICON} />}
            {saving ? 'Adding…' : `Add ${section.single}`}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// ── Section dropdown ───────────────────────────────────────────
function SectionDropdown({ sections, value, onChange, counts, loading }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const current = sections.find(s => s.key === value)

  useEffect(() => {
    const onDown = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const onKey = e => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [])

  const countOf = key => (loading && key !== 'statuses' ? '·' : counts[key])

  return (
    <div className="relative w-full sm:w-72" ref={ref}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className={`w-full h-11 pl-2 pr-3 flex items-center gap-3 rounded-lg border bg-white shadow-sm text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500
          ${open ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200 hover:border-slate-300'}`}
      >
        <span className="w-7 h-7 rounded-md bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0">
          <current.icon size={15} {...ICON} />
        </span>
        <span className="flex-1 min-w-0 text-sm font-medium text-slate-900 truncate">{current.label}</span>
        <span className="text-xs tabular-nums px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">{countOf(current.key)}</span>
        <ChevronDown size={16} {...ICON} className={`text-slate-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <ul role="listbox" aria-label="Configuration sections"
          className="sc-pop absolute right-0 left-0 sm:left-auto sm:w-80 top-full mt-2 z-30 bg-white rounded-xl border border-slate-200 shadow-xl ring-1 ring-slate-900/5 p-1.5">
          {sections.map(s => {
            const on = s.key === value
            return (
              <li key={s.key}>
                <button
                  type="button"
                  role="option"
                  aria-selected={on}
                  onClick={() => { onChange(s.key); setOpen(false) }}
                  className={`w-full flex items-start gap-3 px-2.5 py-2.5 rounded-lg text-left transition-colors ${on ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}
                >
                  <span className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${on ? 'bg-white text-emerald-600 ring-1 ring-emerald-200' : 'bg-slate-50 text-slate-500 ring-1 ring-slate-200'}`}>
                    <s.icon size={15} {...ICON} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2">
                      <span className={`text-sm font-medium ${on ? 'text-emerald-800' : 'text-slate-900'}`}>{s.label}</span>
                      <span className="text-xs tabular-nums text-slate-400">{countOf(s.key)}</span>
                    </span>
                    <span className="block text-xs text-slate-500 mt-0.5 line-clamp-2">{s.text}</span>
                  </span>
                  {on && <Check size={16} strokeWidth={2.25} className="text-emerald-600 mt-1.5 flex-shrink-0" />}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

// ── Config Page ────────────────────────────────────────────────
export default function ConfigPage() {
  const [activeTab,       setActiveTab]       = useState('org_types')
  const [orgTypes,        setOrgTypes]        = useState([])
  const [specializations, setSpecializations] = useState([])
  const [workers,         setWorkers]         = useState([])
  const [jobOrders,       setJobOrders]       = useState([])
  const [loading,         setLoading]         = useState(true)
  const [toast,           setToast]           = useState(null)
  const [showModal,       setShowModal]       = useState(false)
  const [saving,          setSaving]          = useState(false)
  const [query,           setQuery]           = useState('')

  const showToast = (msg, type = 'success') => { setToast({ msg, type }); setTimeout(() => setToast(null), 3000) }

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true)
    try {
      const [sData, oData, wData, joData] = await Promise.all([
        apiGet('/api/config/specializations.php'),
        apiGet('/api/config/contract-types.php'),
        apiGet('/api/workers/list.php', { per_page: 500 }).catch(() => ({})),
        apiGet('/api/job-orders/list.php', { per_page: 500 }).catch(() => ({})),
      ])
      setSpecializations(sData.data || sData.specializations || [])
      setOrgTypes(oData.contract_types || oData.data || oData.org_types || [])
      setWorkers(wData.workers || [])
      setJobOrders(joData.job_orders || [])
    } catch { if (!quiet) showToast('Failed to load configuration.', 'error') }
    setLoading(false)
  }, [])

  useEffect(() => { load() }, [load])
  useAutoRefresh(() => load(true))   // new data shows up without refreshing the tab
  useEffect(() => { setQuery('') }, [activeTab])

  const section = SECTIONS.find(s => s.key === activeTab)
  const items = activeTab === 'org_types' ? orgTypes : activeTab === 'specializations' ? specializations : []

  // How many records use each entry (helps admins see what matters)
  const usage = useMemo(() => {
    const m = {}
    if (activeTab === 'specializations') workers.forEach(w => { if (w.specialization) m[w.specialization] = (m[w.specialization] || 0) + 1 })
    if (activeTab === 'org_types') jobOrders.forEach(j => { if (j.contract_type) m[j.contract_type] = (m[j.contract_type] || 0) + 1 })
    return m
  }, [activeTab, workers, jobOrders])
  const maxUse = Math.max(1, ...Object.values(usage))
  const usageNoun = activeTab === 'specializations' ? 'worker' : 'job order'

  const visible = items.filter(i => !query.trim() || (i.name || '').toLowerCase().includes(query.trim().toLowerCase()))

  const handleAdd = async (name) => {
    setSaving(true)
    try {
      const data = await apiPost(section.endpoint, { name })
      if (!data.success) throw new Error(data.error)
      showToast(`${section.single[0].toUpperCase() + section.single.slice(1)} added`)
      setShowModal(false)
      load()
    } catch (err) {
      showToast(err.message || 'Failed to add.', 'error')
    }
    setSaving(false)
  }

  const closeModal = useCallback(() => { if (!saving) setShowModal(false) }, [saving])
  const counts = { org_types: orgTypes.length, specializations: specializations.length, statuses: STATUSES.length }

  return (
    <div className="sc-page max-w-6xl space-y-5">
      <style>{styles}</style>
      <Toast toast={toast} />

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-[28px] font-semibold text-slate-900 tracking-tight">Configuration</h1>
          <p className="text-sm text-slate-500 mt-1">The lists your team picks from across SkillConnect.</p>
        </div>
        <SectionDropdown sections={SECTIONS} value={activeTab} onChange={setActiveTab} counts={counts} loading={loading} />
      </div>

      <div>
        {/* Content */}
        <section key={activeTab} className="sc-rise bg-white rounded-xl border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          <header className="px-5 sm:px-6 pt-5 pb-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 border-b border-slate-100">
            <div className="flex items-start gap-3.5">
              <span className="w-10 h-10 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center flex-shrink-0"><section.icon size={18} {...ICON} /></span>
              <div>
                <h2 className="text-[17px] font-semibold text-slate-900">{section.title}</h2>
                <p className="text-sm text-slate-500 mt-0.5 max-w-md">{section.text}</p>
              </div>
            </div>
            {activeTab !== 'statuses' && (
              <button onClick={() => setShowModal(true)} className={`${btnPrimary} self-start flex-shrink-0`}><Plus size={16} {...ICON} /> Add {section.single}</button>
            )}
          </header>

          {activeTab !== 'statuses' ? (
            <>
              {/* Toolbar */}
              <div className="px-5 sm:px-6 py-3 flex items-center justify-between gap-3 border-b border-slate-100">
                <div className="relative flex-1 max-w-xs">
                  <Search size={16} {...ICON} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input className="w-full h-9 pl-9 pr-9 text-sm border border-slate-200 rounded-lg bg-white shadow-sm placeholder-slate-400 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
                    placeholder={`Search ${section.label.toLowerCase()}`} value={query} onChange={e => setQuery(e.target.value)} />
                  {query && <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded text-slate-400 hover:text-slate-700"><X size={14} {...ICON} /></button>}
                </div>
                {!loading && <span className="text-sm text-slate-500 tabular-nums">{visible.length} of {items.length}</span>}
              </div>

              {loading ? (
                <div className="divide-y divide-slate-100">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="px-6 py-3.5 flex items-center gap-3"><Skel className="w-8 h-8 rounded-lg" /><Skel className="h-3 w-40" /><Skel className="h-2 w-32 ml-auto rounded-full" /></div>
                  ))}
                </div>
              ) : items.length === 0 ? (
                <EmptyState icon={section.icon} title={`Add your first ${section.single}`} text={section.text}
                  action={<button onClick={() => setShowModal(true)} className={btnPrimary}><Plus size={16} {...ICON} /> Add {section.single}</button>} />
              ) : visible.length === 0 ? (
                <EmptyState icon={Search} title="Nothing matches" text={`No ${section.label.toLowerCase()} match “${query}”.`}
                  action={<button onClick={() => setQuery('')} className={btnSecondary}>Clear search</button>} />
              ) : (
                <>
                  <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_200px_72px] gap-4 px-6 py-2.5 bg-slate-50/80 border-b border-slate-100 text-xs font-medium text-slate-500">
                    <span>Name</span><span>Used by</span><span className="text-right">ID</span>
                  </div>
                  <ul className="divide-y divide-slate-100">
                    {visible.map((item, i) => {
                      const n = usage[item.name] || 0
                      return (
                        <li key={item.id} className="sc-rise grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_200px_72px] items-center gap-4 px-5 sm:px-6 py-3 hover:bg-slate-50/70 transition-colors" style={{ animationDelay: `${Math.min(i, 12) * 20}ms` }}>
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-8 h-8 rounded-lg bg-slate-50 ring-1 ring-slate-200 text-slate-500 flex items-center justify-center flex-shrink-0"><section.icon size={15} {...ICON} /></span>
                            <span className="text-sm font-medium text-slate-900 truncate">{item.name}</span>
                          </div>
                          <div className="hidden sm:flex items-center gap-3">
                            <div className="flex-1 h-1.5 rounded-full bg-slate-100 overflow-hidden">
                              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(n / maxUse) * 100}%` }} />
                            </div>
                            <span className={`text-xs tabular-nums whitespace-nowrap w-20 ${n ? 'text-slate-700' : 'text-slate-400'}`}>{n ? `${n} ${usageNoun}${n === 1 ? '' : 's'}` : 'Not used'}</span>
                          </div>
                          <span className="inline-flex items-center justify-end gap-0.5 text-xs text-slate-400 tabular-nums"><Hash size={11} {...ICON} />{item.id}</span>
                        </li>
                      )
                    })}
                  </ul>
                </>
              )}
            </>
          ) : (
            <div className="p-5 sm:p-6 space-y-4">
              <div className="flex items-start gap-2.5 px-3.5 py-3 rounded-lg border border-slate-200 bg-slate-50 text-sm text-slate-600">
                <Lock size={16} {...ICON} className="text-slate-400 flex-shrink-0 mt-0.5" />
                <p>Statuses drive how records move through SkillConnect, so they can’t be edited here.</p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {ENTITIES.map((e, idx) => {
                  const list = STATUSES.filter(s => s.entity === e.key)
                  return (
                    <div key={e.key} className="sc-rise rounded-xl border border-slate-200 overflow-hidden" style={{ animationDelay: `${idx * 40}ms` }}>
                      <div className="px-4 py-3 flex items-center gap-3 border-b border-slate-100 bg-slate-50/60">
                        <span className="w-8 h-8 rounded-lg bg-white ring-1 ring-slate-200 text-slate-500 flex items-center justify-center"><e.icon size={15} {...ICON} /></span>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold text-slate-900">{e.label}</p>
                          <p className="text-xs text-slate-500">{e.text}</p>
                        </div>
                        <span className="text-xs text-slate-500 tabular-nums">{list.length}</span>
                      </div>
                      <ul className="divide-y divide-slate-100">
                        {list.map(s => {
                          const [cls, dot] = toneFor(s.label)
                          return (
                            <li key={s.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                              <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md ring-1 ring-inset text-xs font-medium ${cls}`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${dot}`} />{s.label}
                              </span>
                              <span className="inline-flex items-center gap-0.5 text-xs text-slate-400 tabular-nums"><Hash size={11} {...ICON} />{s.id}</span>
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </section>
      </div>

      {showModal && section && activeTab !== 'statuses' && (
        <AddModal section={section} existing={items} saving={saving} onClose={closeModal} onSave={handleAdd} />
      )}
    </div>
  )
}