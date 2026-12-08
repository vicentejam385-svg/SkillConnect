import { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useLocation } from 'react-router-dom'
import { getAllProvinces, getMunicipalitiesByProvince, getBarangaysByMunicipality } from '../../../utils/phAddress'
import {
  RefreshCw, CheckCircle2, AlertCircle, User, Eye, EyeOff, FileText, Upload, X, Check,
  Mail, Phone, MapPin, Wrench, Lock, ShieldCheck, Trash2, Sparkles, Pencil, Camera,
  KeyRound, BadgeCheck, CalendarDays, Clock, Hash, Circle, HardHat, ShieldAlert, ShieldX, Shield, ChevronDown,
} from 'lucide-react'
import { useAuth } from '../../../context/AuthContext'
import { apiGet, apiPut, apiPost } from '../../../utils/api'

const ICON = { strokeWidth: 1.75 }
const HOST = 'https://saddlebrown-swan-877763.hostingersite.com'
const API  = `${HOST}/backend/api`
// Backend endpoint that receives the profile photo (multipart: photo, user_id)
const PHOTO_ENDPOINT = 'workers/upload-photo.php'
const MAX_PHOTO_MB = 5
const NCR_CODE = '1300000000'

// ── Local styles ───────────────────────────────────────────────
const styles = `
  .sp-page, .sp-page h1, .sp-page h2, .sp-page h3 {
    font-family: 'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  }
  .sp-page :focus-visible { outline: 2px solid #059669; outline-offset: 2px; border-radius: 8px; }
  @keyframes sp-shimmer { 100% { transform: translateX(100%); } }
  .sp-skel { position: relative; overflow: hidden; background: #e8edf2; border-radius: 8px; }
  .sp-skel::after {
    content: ''; position: absolute; inset: 0; transform: translateX(-100%);
    background: linear-gradient(90deg, transparent, rgba(255,255,255,.85), transparent);
    animation: sp-shimmer 1.2s infinite;
  }
  @keyframes sp-in     { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: none; } }
  @keyframes sp-slide  { from { opacity: 0; transform: translateX(24px); } to { opacity: 1; transform: none; } }
  @keyframes sp-fadein { from { opacity: 0; } to { opacity: 1; } }
  @keyframes sp-modal  { from { opacity: 0; transform: translateY(18px) scale(.95); } to { opacity: 1; transform: none; } }
  @keyframes sp-scan   { 0% { top: 8%; } 100% { top: 88%; } }
  @keyframes sp-toast-bar { from { transform: scaleX(1); } to { transform: scaleX(0); } }
  @keyframes sp-ring { 0% { box-shadow: 0 0 0 0 rgba(16,185,129,.55); } 100% { box-shadow: 0 0 0 12px rgba(16,185,129,0); } }
  .sp-rise   { animation: sp-in .6s cubic-bezier(.16,1,.3,1) both; }
  .sp-slide  { animation: sp-slide .55s cubic-bezier(.16,1,.3,1) both; }
  .sp-fadein { animation: sp-fadein .3s ease both; }
  .sp-modal  { animation: sp-modal .4s cubic-bezier(.16,1,.3,1) both; }
  .sp-toast-bar { transform-origin: left; animation: sp-toast-bar 3.5s linear forwards; }
  .sp-ring   { animation: sp-ring 1.6s ease-out infinite; }
  .sp-beam { position: absolute; left: 10%; right: 10%; height: 2px; border-radius: 2px;
    background: linear-gradient(90deg, transparent, #10b981, transparent); animation: sp-scan 1.1s ease-in-out infinite alternate; }
  .sp-row { transition: transform .3s cubic-bezier(.16,1,.3,1), box-shadow .3s, border-color .3s; }
  .sp-row:hover { transform: translateY(-2px); border-color: #cbd5e1; box-shadow: 0 14px 26px -18px rgba(16,24,40,.28); }
  @media (prefers-reduced-motion: reduce) {
    .sp-skel::after, .sp-rise, .sp-slide, .sp-fadein, .sp-modal, .sp-beam, .sp-toast-bar, .sp-ring { animation: none; }
    .sp-row { transition: none; }
  }
`

const Skel = ({ className = '' }) => <div className={`sp-skel ${className}`} />

// ── Helpers ────────────────────────────────────────────────────
function Toast({ toast }) {
  if (!toast) return null
  const ok = toast.type === 'success'
  return (
    <div role="status" className={`sp-slide fixed bottom-5 right-5 z-[60] overflow-hidden flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm font-medium shadow-[0_16px_40px_-10px_rgba(16,24,40,0.3)] bg-white
      ${ok ? 'border-emerald-200 text-emerald-800' : 'border-red-200 text-red-700'}`}>
      {ok ? <CheckCircle2 size={18} {...ICON} className="text-emerald-600" /> : <AlertCircle size={18} {...ICON} className="text-red-500" />}
      {toast.msg}
      <span className={`sp-toast-bar absolute left-0 bottom-0 h-0.5 w-full ${ok ? 'bg-emerald-500' : 'bg-red-500'}`} />
    </div>
  )
}

// Expiry state for a license
function expiryInfo(s) {
  if (!s) return { label: 'No expiry date', short: 'No date', cls: 'bg-slate-50 text-slate-500 ring-slate-200', dot: 'bg-slate-300' }
  const d = new Date(String(s).slice(0, 10) + 'T00:00:00')
  if (isNaN(d)) return { label: s, short: s, cls: 'bg-slate-50 text-slate-500 ring-slate-200', dot: 'bg-slate-300' }
  const days = Math.ceil((d - new Date().setHours(0, 0, 0, 0)) / 86400000)
  if (days < 0)   return { label: 'Expired', short: 'Expired', cls: 'bg-red-50 text-red-700 ring-red-200', dot: 'bg-red-500' }
  if (days <= 30) return { label: `Expires in ${days} day${days === 1 ? '' : 's'}`, short: 'Expiring', cls: 'bg-amber-50 text-amber-700 ring-amber-200', dot: 'bg-amber-500' }
  return { label: 'Valid', short: 'Valid', cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', dot: 'bg-emerald-500' }
}
const fmtDate = s => {
  if (!s) return '—'
  const d = new Date(String(s).slice(0, 10) + 'T00:00:00')
  return isNaN(d) ? s : d.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
}

// ── AI license check (Gemini) ──────────────────────────────────
const LIC_TYPES = ['image/jpeg', 'image/png', 'application/pdf']
const AI_STATE = {
  verified:    { label: 'AI verified',  cls: 'bg-emerald-50 text-emerald-700 ring-emerald-200', box: 'border-emerald-200 bg-emerald-50/50', icon: ShieldCheck },
  review:      { label: 'For review',   cls: 'bg-amber-50 text-amber-700 ring-amber-200',       box: 'border-amber-200 bg-amber-50/50',     icon: ShieldAlert },
  rejected:    { label: 'Not accepted', cls: 'bg-red-50 text-red-700 ring-red-200',             box: 'border-red-200 bg-red-50/50',         icon: ShieldX },
  unavailable: { label: 'Not checked',  cls: 'bg-slate-50 text-slate-600 ring-slate-200',       box: 'border-slate-200 bg-slate-50',        icon: Shield },
}
const aiOf = l => {
  if (!l?.ai_scan_result) return null
  try {
    const r = typeof l.ai_scan_result === 'string' ? JSON.parse(l.ai_scan_result) : l.ai_scan_result
    return r && r.status ? r : null
  } catch { return null }
}
function AiBadge({ status }) {
  const a = AI_STATE[status]
  if (!a) return null
  return (
    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full ring-1 ring-inset text-[10px] font-medium ${a.cls}`}>
      <a.icon size={11} {...ICON} />{a.label}
    </span>
  )
}

// Everything the AI read from the card, as label/value rows (empty ones are skipped)
function licDetails(v) {
  const r = v?.read || {}
  const sex = r.sex ? r.sex[0].toUpperCase() + r.sex.slice(1) : ''
  return [
    ['Document',       r.document_type || v?.document_type],
    ['Issued by',      r.issuing_agency],
    ['ID / license no.', r.id_number],
    ['Name',           r.name],
    ['Birthdate',      r.birthdate && fmtDate(r.birthdate)],
    ['Sex',            sex],
    ['Nationality',    r.nationality],
    ['Address',        r.address],
    ['Issued on',      r.issue_date && fmtDate(r.issue_date)],
    ['Expires on',     r.expiry_date && fmtDate(r.expiry_date)],
    ['Other details',  r.other_details],
    ['Qualifies for',  (v?.related_services || []).join(', ')],
  ].filter(([, val]) => val)
}
// created_at is UTC from the database, last_login_at is Philippine time
const parseUTC = s => { if (!s) return null; const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? null : d }
const parsePH  = s => { if (!s) return null; const d = new Date(String(s).replace(' ', 'T') + '+08:00'); return isNaN(d) ? null : d }
const fmtDay   = d => d ? d.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' }) : null
const fmtMonth = d => d ? d.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', year: 'numeric' }) : null
const fmtWhen  = d => d ? `${d.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' })} at ${d.toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })}` : null

const inputClass = 'w-full h-10 rounded-lg border border-slate-200 bg-slate-50/60 px-3 text-sm text-slate-800 placeholder:text-slate-400 transition focus:outline-none focus:bg-white focus:border-emerald-400 focus:ring-4 focus:ring-emerald-500/10 disabled:opacity-50 disabled:cursor-not-allowed'
const labelClass = 'block text-xs font-medium text-slate-600 mb-1.5'
const btnPrimary = 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 active:scale-[.98] text-white text-sm font-semibold shadow-sm transition disabled:opacity-60 disabled:cursor-not-allowed'
const btnSecondary = 'inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700 transition disabled:opacity-50 disabled:cursor-not-allowed'

function Card({ icon: Icon, title, sub, action, children, delay = 0, footer }) {
  return (
    <section className="sp-rise bg-white rounded-2xl border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden" style={{ animationDelay: `${delay}ms` }}>
      <header className="px-5 sm:px-6 py-4 flex items-center gap-3 border-b border-slate-100">
        <span className="w-9 h-9 rounded-xl bg-emerald-50 ring-1 ring-emerald-100 text-emerald-600 flex items-center justify-center flex-shrink-0"><Icon size={17} {...ICON} /></span>
        <div className="min-w-0 flex-1">
          <h2 className="text-[15px] font-semibold text-slate-900 leading-tight">{title}</h2>
          {sub && <p className="text-xs text-slate-500 mt-0.5">{sub}</p>}
        </div>
        {action}
      </header>
      {children}
      {footer && <div className="px-5 sm:px-6 py-3 border-t border-slate-100 bg-slate-50/60 text-xs text-slate-500 flex items-center gap-1.5">{footer}</div>}
    </section>
  )
}

function Field({ icon: Icon, label, value }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50/50 px-4 py-3 min-w-0">
      <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400"><Icon size={13} {...ICON} />{label}</p>
      <p className="text-sm font-medium text-slate-900 mt-1 break-words">{value || <span className="text-slate-400 font-normal">Not set</span>}</p>
    </div>
  )
}

function Rule({ ok, children }) {
  return (
    <li className={`flex items-center gap-2 text-xs transition-colors ${ok ? 'text-emerald-700' : 'text-slate-500'}`}>
      <span className={`w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0 transition-colors ${ok ? 'bg-emerald-500 text-white' : 'ring-1 ring-slate-300 text-transparent'}`}>
        <Check size={10} strokeWidth={3} />
      </span>
      {children}
    </li>
  )
}

function PwInput({ id, label, value, onChange, show, onToggle, placeholder }) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <div className="relative">
        <input id={id} type={show ? 'text' : 'password'} className={`${inputClass} pr-10`} value={value} onChange={onChange} placeholder={placeholder || '••••••••'} />
        <button type="button" onClick={onToggle} aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700">
          {show ? <EyeOff size={16} {...ICON} /> : <Eye size={16} {...ICON} />}
        </button>
      </div>
    </div>
  )
}

function ProfileSkeleton() {
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <Skel className="h-28 sm:h-32 rounded-none" />
        <div className="px-5 sm:px-8 pb-5">
          <Skel className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl -mt-10 sm:-mt-12 ring-4 ring-white" />
          <Skel className="h-6 w-52 mt-4" /><Skel className="h-4 w-40 mt-2" />
          <Skel className="h-[62px] w-full mt-5 rounded-xl" />
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        <Skel className="lg:col-span-3 h-64 rounded-2xl" /><Skel className="lg:col-span-2 h-48 rounded-2xl" />
      </div>
    </div>
  )
}

const TABS = [
  { id: 'info',     label: 'Personal information', short: 'Personal', icon: User },
  { id: 'password', label: 'Password & security',  short: 'Security', icon: ShieldCheck },
  { id: 'licenses', label: 'Licenses',             short: 'Licenses', icon: BadgeCheck },
]

// ── MY PROFILE ─────────────────────────────────────────────────
export default function MyProfile() {
  const { user, updateUser } = useAuth()
  const [profile,  setProfile]   = useState(null)
  const [account,  setAccount]   = useState(null)   // sign-in details (last sign-in, joined, status)
  const [licenses, setLicenses]  = useState([])
  const [loading,  setLoading]   = useState(true)
  const [toast,    setToast]     = useState(null)
  const [editing,  setEditing]   = useState(false)
  const [activeTab, setActiveTab] = useState('info') // 'info' | 'password' | 'licenses'
  const location = useLocation()
  useEffect(() => {
    const tab = location.state?.tab
    if (tab === 'licenses' || tab === 'password' || tab === 'info') setActiveTab(tab)
    if (location.state?.autoEdit) { setActiveTab('info'); setEditing(true) }
  }, [location.state])

  const [pwForm,   setPwForm]    = useState({ current_password: '', new_password: '', confirm_password: '' })
  const [showPw,   setShowPw]    = useState({ current: false, new: false, confirm: false })
  const [pwSaving, setPwSaving]  = useState(false)

  const [editForm,   setEditForm]   = useState({})
  const [editSaving, setEditSaving] = useState(false)
  const [specializations, setSpecializations] = useState([])
  const [confirmDel, setConfirmDel] = useState(null) // license pending delete
  const [photoPreview,   setPhotoPreview]   = useState(null)
  const [photoUploading, setPhotoUploading] = useState(false)
  const photoRef = useRef()
  const [deleting,   setDeleting]   = useState(false)

  const filteredBarangays = editForm.city     ? getBarangaysByMunicipality(editForm.city)      : []

  const showToast = (msg, type = 'success') => setToast({ msg, type, id: Date.now() })
  useEffect(() => {
    if (!toast) return
    const id = setTimeout(() => setToast(null), 3500)
    return () => clearTimeout(id)
  }, [toast])
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') setConfirmDel(null) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  const handleEditSave = async () => {
    setEditSaving(true)
    try {
      const provinceName = editForm.province === NCR_CODE
        ? 'Metro Manila'
        : getAllProvinces().find(p => p.psgcCode === editForm.province)?.name || ''
      const cityName = getMunicipalitiesByProvince(editForm.province || '')
        .find(c => c.psgcCode === editForm.city)?.name || ''
      const builtAddress = [
        editForm.house_street,
        editForm.barangay,
        cityName,
        provinceName,
      ].filter(Boolean).join(', ')

      const payload = {
        first_name:        editForm.first_name,
        last_name:         editForm.last_name,
        email:             editForm.email,
        mobile:            editForm.mobile,
        specialization_id: editForm.specialization_id,
        address:           builtAddress || editForm.house_street || profile?.address || '',
      }
      const res = await apiPut(`/api/workers/update.php?id=${profile?.id}`, payload)
      if (!res.success) throw new Error(res.error)
      showToast('Profile updated')
      window.dispatchEvent(new Event('sc-setup-changed'))   // update the first-time setup checklist
      const wData = await apiGet('/api/workers/list.php', { per_page: 100 })
      const w = (wData.workers || []).find(w => String(w.id) === String(user?.id))
      if (w) {
        setProfile(w)
        setEditForm({
          first_name:        w.full_name?.split(' ')[0] || '',
          last_name:         w.full_name?.split(' ').slice(1).join(' ') || '',
          email:             w.email   || '',
          mobile:            w.mobile  || '',
          address:           w.address || '',
          province:          '',
          city:              '',
          barangay:          '',
          house_street:      w.address || '',
          specialization_id: '',
        })
      }
      setEditing(false)
    } catch (err) { showToast(err.message || 'Could not update your profile.', 'error') }
    setEditSaving(false)
  }

  useEffect(() => {
    const load = async () => {
      const t0 = Date.now()
      try {
        const wData = await apiGet('/api/workers/list.php')
        const workers = wData.workers || []
        const worker = workers.find(w =>
          String(w.id)      === String(user?.id) ||
          String(w.user_id) === String(user?.id)
        )
        if (!worker) { setLoading(false); return }
        setProfile(worker)
        updateUser?.({ profile_photo: worker.profile_photo ?? null }) // keep the header avatar in sync

        const [lData, sData, cData] = await Promise.all([
          apiGet('/api/licenses/list.php', { per_page: 50 }).catch(() => ({ licenses: [] })),
          apiGet('/api/config/specializations.php').catch(() => ({ specializations: [] })),
          // Own account record: last sign-in, joined date, status
          apiGet('/api/contacts/list.php', { per_page: 1 }).catch(() => ({ contacts: [] })),
        ])

        const workerLicenses = (lData.licenses || []).filter(l =>
          String(l.user_id ?? l.contact_id) === String(worker.id)
        )
        setLicenses(workerLicenses)
        setSpecializations(sData.data || sData.specializations || [])
        setAccount((cData.contacts || []).find(c => String(c.id) === String(worker.id)) || null)

        setEditForm({
          first_name:        worker.full_name?.split(' ')[0] || '',
          last_name:         worker.full_name?.split(' ').slice(1).join(' ') || '',
          email:             worker.email   || '',
          mobile:            worker.mobile  || '',
          province:          '',
          city:              '',
          barangay:          '',
          house_street:      worker.address || '',
          specialization_id: '',
        })
      } catch { showToast('Could not load your profile.', 'error') }
      setTimeout(() => setLoading(false), Math.max(0, 800 - (Date.now() - t0)))
    }
    load()
  }, [])

  // Start editing: fill the address dropdowns from the saved address (Metro Manila only)
  const startEdit = () => {
    const parts = (profile?.address || '').split(', ')
    const total = parts.length
    const cityName = total >= 2 ? parts[total - 2] : ''
    const city = getMunicipalitiesByProvince(NCR_CODE).find(c => c.name.toLowerCase() === cityName.toLowerCase())?.psgcCode || ''
    setEditForm(p => ({
      ...p,
      province: NCR_CODE,
      city,
      barangay: city && total >= 3 ? parts[total - 3] : '',
      house_street: total >= 4 ? parts.slice(0, total - 3).join(', ') : (profile?.address || ''),
    }))
    setActiveTab('info')
    setEditing(true)
  }

  // Profile photo: preview instantly, upload right away
  const savedPhoto = profile?.photo_path || profile?.photo_url || profile?.photo || profile?.profile_photo || profile?.avatar
  const photoSrc = photoPreview || (savedPhoto ? (/^https?:/.test(savedPhoto) ? savedPhoto : `${HOST}/${savedPhoto}`) : null)

  const handlePhotoPick = async (file) => {
    if (!file) return
    if (!file.type.startsWith('image/')) { showToast('Only image files (JPG, PNG) are allowed.', 'error'); return }
    if (file.size > MAX_PHOTO_MB * 1024 * 1024) {
      showToast(`Photo must be under ${MAX_PHOTO_MB}MB. Yours is ${(file.size / 1024 / 1024).toFixed(1)}MB.`, 'error'); return
    }
    const previous = photoPreview
    const url = URL.createObjectURL(file)
    setPhotoPreview(url)
    setPhotoUploading(true)
    try {
      const token = JSON.parse(localStorage.getItem('sc_user'))?.token
      const fd = new FormData()
      fd.append('photo', file)
      fd.append('user_id', profile?.id || '')
      const res = await fetch(`${API}/${PHOTO_ENDPOINT}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd })
      const data = await res.json()
      if (!data.success) throw new Error(data.error || 'Upload failed')
      const path = data.photo_path || data.photo_url || data.file_path || data.path
      if (path) { setProfile(p => ({ ...p, profile_photo: path })); updateUser?.({ profile_photo: path }) }
      showToast('Profile photo updated')
    } catch (err) {
      console.error('Photo upload error:', err)
      URL.revokeObjectURL(url)
      setPhotoPreview(previous)
      showToast('Could not upload your photo. Try again.', 'error')
    }
    setPhotoUploading(false)
  }

  const handlePasswordChange = async () => {
    if (!pwForm.current_password)          { showToast('Enter your current password.', 'error'); return }
    if (pwForm.new_password.length < 6)    { showToast('New password must be at least 6 characters.', 'error'); return }
    if (pwForm.new_password !== pwForm.confirm_password) { showToast('Passwords do not match.', 'error'); return }
    setPwSaving(true)
    try {
      const res = await apiPost('/api/auth/reset-password.php', {
        current_password: pwForm.current_password,
        new_password:     pwForm.new_password,
        confirm_password: pwForm.confirm_password,
      })
      if (!res.success) throw new Error(res.error)
      showToast('Password changed')
      setPwForm({ current_password: '', new_password: '', confirm_password: '' })
      window.dispatchEvent(new Event('sc-setup-changed'))   // update the first-time setup checklist
    } catch (err) { showToast(err.message || 'Could not change your password.', 'error') }
    setPwSaving(false)
  }

  const pw = (key, val) => setPwForm(p => ({ ...p, [key]: val }))

  const [licForm,      setLicForm]      = useState({ document_name: '', expiry_date: '' })
  const [licFile,      setLicFile]      = useState(null)
  const [licSaving,    setLicSaving]    = useState(false)
  const [dragOver,     setDragOver]     = useState(false)
  const [aiScanning,   setAiScanning]   = useState(false)
  const [licCheck,     setLicCheck]     = useState(null)   // Gemini result for the chosen file
  const [openLic,      setOpenLic]      = useState(null)   // license whose details are shown
  const fileRef = useRef()

  const scanLicenseWithAI = async (file) => {
    if (!file || !LIC_TYPES.includes(file.type)) return
    setAiScanning(true)
    setLicCheck(null)
    setLicForm(p => ({ ...p, expiry_date: '' }))   // expiry only comes from the card
    try {
      const base64 = await new Promise((res, rej) => {
        const r = new FileReader()
        r.onload = () => res(r.result.split(',')[1])
        r.onerror = () => rej(new Error('Read failed'))
        r.readAsDataURL(file)
      })
      const token = JSON.parse(localStorage.getItem('sc_user'))?.token
      const response = await fetch(`${API}/licenses/scan.php`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
        body: JSON.stringify({ image: base64, mime_type: file.type, user_id: profile?.id }),
      })
      const data = await response.json()
      const v = data.verification
      if (v && v.status !== 'unavailable') setLicCheck(v)

      if (data.success && (data.expiry_date || data.is_perk)) {
        setLicForm(p => ({ ...p, expiry_date: data.expiry_date || '' }))
        if (v?.blocked)                   showToast('This document can’t be accepted. See the details below.', 'error')
        else if (data.is_perk)             showToast('Certificate checked. It has no expiry, so it will be saved as a perk.')
        else if (v?.status === 'verified') showToast('License checked. Details match your profile.')
        else                               showToast('Expiry date read. Please check the notes below.')
      } else if (v?.checks?.document === 'not_id') {
        showToast('This doesn’t look like a license or ID. Upload a clear photo of your license.', 'error')
      } else if (v && v.status !== 'unavailable') {
        showToast('No expiry date could be read. Upload a clearer photo of your license.', 'error')
      } else {
        showToast('The license check is unavailable right now. Please try again.', 'error')
      }
    } catch (err) {
      console.error('AI scan error:', err)
      showToast('Could not check the license. Please try again.', 'error')
    }
    setAiScanning(false)
  }

  const pickLicense = f => {
    setLicCheck(null)
    setLicForm(p => ({ ...p, expiry_date: '' }))
    if (!f) { setLicFile(null); return false }
    if (!LIC_TYPES.includes(f.type)) { showToast('Only JPG, PNG or PDF files are allowed.', 'error'); return false }
    setLicFile(f); scanLicenseWithAI(f)
    return true
  }

  const handleLicenseUpload = async () => {
    if (!licFile)                      { showToast('Choose a file to upload.', 'error'); return }
    if (aiScanning)                    { showToast('Please wait, your license is still being checked.', 'error'); return }
    if (!licCheck)                     { showToast('Your license hasn’t been checked yet. Tap “Check again”.', 'error'); return }
    if (licCheck.blocked)              { showToast('This file can’t be uploaded. Please upload your own valid license.', 'error'); return }
    if (!licForm.expiry_date && !licCheck.is_perk) { showToast('No expiry date was read from your license. Upload a clearer photo.', 'error'); return }
    setLicSaving(true)
    try {
      const formData = new FormData()
      formData.append('document',    licFile)
      formData.append('expiry_date', licForm.expiry_date)
      formData.append('user_id',     profile?.id || '')
      formData.append('contact_id',  profile?.id || '')   // old name, kept for compatibility
      const token = JSON.parse(localStorage.getItem('sc_user'))?.token
      const res   = await fetch(`${API}/licenses/create.php`, {
        method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: formData,
      })
      const data = await res.json()
      if (!data.success) {
        if (data.verification) setLicCheck(data.verification)   // show why it was rejected
        throw new Error(data.error)
      }
      const st = data.verification?.status
      showToast(data.verification?.is_perk ? 'Certificate added to your perks'
        : st === 'verified' ? 'License uploaded and verified' : st === 'review' ? 'License uploaded. An admin will review it.' : 'License uploaded')
      setLicCheck(null)
      window.dispatchEvent(new Event('sc-setup-changed'))   // update the first-time setup checklist
      setLicForm({ document_name: '', expiry_date: '' })
      setLicFile(null)
      const lData = await apiGet('/api/licenses/list.php', { per_page: 50 }).catch(() => ({ licenses: [] }))
      setLicenses((lData.licenses || []).filter(l => String(l.user_id ?? l.contact_id) === String(profile?.id)))
    } catch (err) { showToast(err.message || 'Could not upload the license.', 'error') }
    setLicSaving(false)
  }

  const deleteLicense = async () => {
    const lic = confirmDel
    if (!lic) return
    setDeleting(true)
    try {
      const token = JSON.parse(localStorage.getItem('sc_user'))?.token
      const res = await fetch(`${API}/licenses/delete.php?id=${lic.id}`, {
        method: 'DELETE', headers: { Authorization: `Bearer ${token}` },
      })
      const data = await res.json()
      if (!data.success) throw new Error(data.error || 'Delete failed')
      setLicenses(prev => prev.filter(l => l.id !== lic.id))
      showToast('License deleted')
      setConfirmDel(null)
    } catch (err) {
      showToast(err.message || 'Could not delete the license.', 'error')
    }
    setDeleting(false)
  }

  if (loading) return <div className="sp-page w-full"><style>{styles}</style><ProfileSkeleton /></div>

  const displayName = profile?.full_name || user?.name || user?.username || '—'
  const initials = displayName.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?'
  const code     = profile?.worker_code || profile?.user_code
  const status   = account?.status || profile?.status || 'Active'
  const joined   = parseUTC(account?.created_at || profile?.created_at)
  const lastIn   = parsePH(account?.last_login_at)
  const latest   = licenses.filter(l => l.expiry_date).reduce((a, l) => (!a || String(l.expiry_date) > String(a.expiry_date) ? l : a), null)
  const perkCount = licenses.filter(l => !l.expiry_date).length
  const licState = latest ? expiryInfo(latest.expiry_date) : null

  const p = pwForm.new_password
  const rules = { len: p.length >= 6, upper: /[A-Z]/.test(p), num: /\d/.test(p), match: !!p && p === pwForm.confirm_password }
  const strength = p.length === 0 ? 0 : !rules.len ? 1 : (rules.upper && rules.num ? 3 : 2)

  const stats = [
    { icon: Wrench,       label: 'Specialization', short: 'Trade', value: profile?.specialization },
    { icon: BadgeCheck,   label: 'License',        value: licState ? licState.short : 'None on file', tone: licState ? licState.cls.split(' ').find(c => c.startsWith('text-')) : 'text-slate-400' },
    { icon: CalendarDays, label: 'Joined',         value: fmtMonth(joined) },
  ]

  return (
    <div className="sp-page w-full space-y-6">
      <style>{styles}</style>
      <Toast toast={toast} />

      {/* ── Profile header ── */}
      <section className="sp-rise relative bg-white rounded-2xl border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="relative h-28 sm:h-32 bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-500 overflow-hidden">
          <svg className="absolute inset-0 w-full h-full opacity-[0.12]" aria-hidden="true">
            <defs>
              <pattern id="sp-grid" width="28" height="28" patternUnits="userSpaceOnUse">
                <path d="M28 0H0V28" fill="none" stroke="white" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#sp-grid)" />
          </svg>
          <div className="absolute -right-10 -top-16 w-56 h-56 rounded-full bg-white/10" />
          <div className="absolute right-24 -bottom-20 w-40 h-40 rounded-full bg-white/10" />
        </div>

        <div className="px-5 sm:px-8 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3 sm:gap-5">
            {/* Avatar: click to add / change the photo */}
            <div className="relative -mt-10 sm:-mt-12 flex-shrink-0 self-start">
              <input ref={photoRef} type="file" className="hidden" accept=".jpg,.jpeg,.png,.webp"
                onChange={e => { handlePhotoPick(e.target.files[0] || null); e.target.value = '' }} />
              <button type="button" onClick={() => photoRef.current?.click()} disabled={photoUploading}
                aria-label="Change profile photo" title="Change profile photo"
                className={`group relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-gradient-to-br from-emerald-50 to-white ring-4 ring-white shadow-md text-emerald-700 text-2xl sm:text-3xl font-semibold flex items-center justify-center ${editing && !photoUploading ? 'sp-ring' : ''}`}>
                {photoSrc
                  ? <img src={photoSrc} alt={displayName} className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
                  : initials}
                <span className={`absolute inset-0 flex flex-col items-center justify-center gap-0.5 bg-slate-900/70 text-white transition-opacity ${photoUploading ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'}`}>
                  {photoUploading
                    ? <RefreshCw size={18} {...ICON} className="animate-spin" />
                    : <><Camera size={18} {...ICON} /><span className="text-[10px] font-medium leading-none">{photoSrc ? 'Change' : 'Add photo'}</span></>}
                </span>
              </button>
              <span className="pointer-events-none absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-emerald-600 text-white ring-2 ring-white flex items-center justify-center shadow-md">
                <Camera size={13} {...ICON} />
              </span>
            </div>

            <div className="min-w-0 flex-1 sm:pb-1">
              <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight truncate">{displayName}</h1>
              <p className="text-sm text-slate-500 truncate mt-0.5">{profile?.email || 'Worker account'}</p>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:pb-1.5">
              <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-emerald-50 ring-1 ring-inset ring-emerald-200 text-emerald-700 text-xs font-medium">
                <Circle size={7} fill="currentColor" strokeWidth={0} />{status}
              </span>
              <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-slate-50 ring-1 ring-inset ring-slate-200 text-slate-600 text-xs font-medium">
                <HardHat size={12} {...ICON} />Worker
              </span>
              {code && (
                <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-slate-50 ring-1 ring-inset ring-slate-200 text-slate-600 text-xs font-medium tabular-nums">
                  <Hash size={12} {...ICON} />{code}
                </span>
              )}
            </div>
          </div>

          {/* Quick facts */}
          <dl className="mt-5 grid grid-cols-3 rounded-xl border border-slate-100 bg-slate-50/50 divide-x divide-slate-100">
            {stats.map(({ icon: Icon, label, short, value, tone }) => (
              <div key={label} className="px-3 sm:px-5 py-3 min-w-0">
                <dt className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 truncate"><Icon size={13} {...ICON} className="flex-shrink-0" />
                  {short ? <><span className="sm:hidden">{short}</span><span className="hidden sm:inline">{label}</span></> : label}
                </dt>
                <dd className={`mt-0.5 text-sm sm:text-lg font-semibold truncate ${tone || 'text-slate-900'}`}>{value || '—'}</dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Tabs */}
        <nav className="px-5 sm:px-8 flex gap-5 sm:gap-6 border-t border-slate-100 overflow-x-auto" role="tablist" aria-label="Profile sections">
          {TABS.map(({ id, label, short, icon: Icon }) => (
            <button key={id} role="tab" aria-selected={activeTab === id} onClick={() => setActiveTab(id)}
              className={`relative inline-flex items-center gap-2 py-3.5 text-sm font-medium whitespace-nowrap transition-colors
                ${activeTab === id ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-800'}`}>
              <Icon size={16} {...ICON} /><span className="sm:hidden">{short}</span><span className="hidden sm:inline">{label}</span>
              {id === 'licenses' && licenses.length > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-slate-100 text-slate-600 text-[10px] font-semibold flex items-center justify-center tabular-nums">{licenses.length}</span>
              )}
              {activeTab === id && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-emerald-600" />}
            </button>
          ))}
        </nav>
      </section>

      {/* ── Personal information ── */}
      {activeTab === 'info' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
            <div className="lg:col-span-3">
              <Card icon={User} title="Contact details" sub="How Emerald Builders reaches you." delay={60}
                action={!editing && (
                  <button onClick={startEdit} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors">
                    <Pencil size={13} {...ICON} />Edit
                  </button>
                )}>
                {!editing ? (
                  <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field icon={User}   label="Full name"      value={profile?.full_name} />
                    <Field icon={Wrench} label="Specialization" value={profile?.specialization} />
                    <Field icon={Mail}   label="Email"          value={profile?.email} />
                    <Field icon={Phone}  label="Mobile"         value={profile?.mobile} />
                  </div>
                ) : (
                  <div className="sp-fadein p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className={labelClass}>First name</label>
                      <input className={inputClass} value={editForm.first_name || ''} placeholder="First name"
                        onChange={e => setEditForm(p => ({ ...p, first_name: e.target.value }))} />
                    </div>
                    <div>
                      <label className={labelClass}>Last name</label>
                      <input className={inputClass} value={editForm.last_name || ''} placeholder="Last name"
                        onChange={e => setEditForm(p => ({ ...p, last_name: e.target.value }))} />
                    </div>
                    <div>
                      <label className={labelClass}>Email</label>
                      <input className={inputClass} type="email" value={editForm.email || ''} placeholder="email@example.com"
                        onChange={e => setEditForm(p => ({ ...p, email: e.target.value }))} />
                    </div>
                    <div>
                      <label className={labelClass}>Mobile</label>
                      <input className={inputClass} value={editForm.mobile || ''} placeholder="09XXXXXXXXX"
                        onChange={e => setEditForm(p => ({ ...p, mobile: e.target.value }))} />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelClass}>Specialization</label>
                      <select className={inputClass} value={editForm.specialization_id || ''}
                        onChange={e => setEditForm(p => ({ ...p, specialization_id: e.target.value }))}>
                        <option value="">Keep current ({profile?.specialization || 'None'})</option>
                        {specializations.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                    </div>
                  </div>
                )}
              </Card>
            </div>

            <div className="lg:col-span-2">
              <Card icon={MapPin} title="Address" sub="Your home address." delay={120}>
                {!editing ? (
                  <div className="p-5 sm:p-6">
                    {profile?.address ? (
                      <div className="rounded-xl border border-slate-100 bg-slate-50/50 p-4">
                        {(() => {
                          const parts = profile.address.split(', ')
                          const street = parts.length >= 4 ? parts.slice(0, parts.length - 3).join(', ') : parts[0]
                          const rest = parts.length >= 4 ? parts.slice(parts.length - 3).join(', ') : parts.slice(1).join(', ')
                          return <>
                            <p className="text-sm font-medium text-slate-900 break-words">{street}</p>
                            {rest && <p className="text-sm text-slate-500 mt-0.5 break-words">{rest}</p>}
                          </>
                        })()}
                      </div>
                    ) : (
                      <div className="rounded-xl border border-dashed border-slate-200 p-5 text-center">
                        <MapPin size={20} {...ICON} className="mx-auto text-slate-300" />
                        <p className="text-sm text-slate-500 mt-2">No address yet.</p>
                        <button onClick={startEdit} className="mt-2 text-sm font-medium text-emerald-700 hover:text-emerald-800">Add address</button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="sp-fadein p-5 sm:p-6 space-y-4">
                    <div>
                      <label className={labelClass}>Province</label>
                      <div className={`${inputClass} flex items-center justify-between bg-slate-100/70 text-slate-600 cursor-default`}>
                        Metro Manila <Lock size={13} {...ICON} className="text-slate-400" />
                      </div>
                    </div>
                    <div>
                      <label className={labelClass}>City / municipality</label>
                      <select className={inputClass} value={editForm.city || ''}
                        onChange={e => setEditForm(p => ({ ...p, province: NCR_CODE, city: e.target.value, barangay: '' }))}>
                        <option value="">Select city…</option>
                        {getMunicipalitiesByProvince(NCR_CODE).map(c => <option key={c.psgcCode} value={c.psgcCode}>{c.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>Barangay</label>
                      <select className={inputClass} value={editForm.barangay || ''} disabled={!editForm.city}
                        onChange={e => setEditForm(p => ({ ...p, barangay: e.target.value }))}>
                        <option value="">Select barangay…</option>
                        {filteredBarangays.map(b => <option key={b.name} value={b.name}>{b.name}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={labelClass}>House no. &amp; street</label>
                      <input className={inputClass} placeholder="e.g. 123 Rizal Street" value={editForm.house_street || ''}
                        onChange={e => setEditForm(p => ({ ...p, house_street: e.target.value }))} />
                    </div>
                  </div>
                )}
              </Card>
            </div>
          </div>

          {editing && (
            <div className="sp-fadein flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 px-5 py-3.5">
              <p className="text-xs text-emerald-800 flex items-center gap-1.5"><Camera size={13} {...ICON} />Tip: click your picture at the top to change your photo.</p>
              <div className="flex justify-end gap-2">
                <button onClick={() => setEditing(false)} disabled={editSaving} className={btnSecondary}><X size={15} {...ICON} />Cancel</button>
                <button onClick={handleEditSave} disabled={editSaving} className={btnPrimary}>
                  {editSaving ? <RefreshCw size={15} {...ICON} className="animate-spin" /> : <Check size={16} {...ICON} />}
                  {editSaving ? 'Saving…' : 'Save changes'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Password & security ── */}
      {activeTab === 'password' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
          <div className="lg:col-span-3">
            <Card icon={KeyRound} title="Change password" sub="Use a password you don't use anywhere else." delay={60}>
              <form className="p-5 sm:p-6 space-y-4" onSubmit={e => { e.preventDefault(); handlePasswordChange() }}>
                <PwInput id="current_password" label="Current password" value={pwForm.current_password}
                  onChange={e => pw('current_password', e.target.value)} show={showPw.current}
                  onToggle={() => setShowPw(s => ({ ...s, current: !s.current }))} placeholder="Enter your current password" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <PwInput id="new_password" label="New password" value={pwForm.new_password}
                    onChange={e => pw('new_password', e.target.value)} show={showPw.new}
                    onToggle={() => setShowPw(s => ({ ...s, new: !s.new }))} placeholder="At least 6 characters" />
                  <PwInput id="confirm_password" label="Confirm new password" value={pwForm.confirm_password}
                    onChange={e => pw('confirm_password', e.target.value)} show={showPw.confirm}
                    onToggle={() => setShowPw(s => ({ ...s, confirm: !s.confirm }))} placeholder="Type it again" />
                </div>

                <div className="rounded-xl border border-slate-100 bg-slate-50/50 p-4">
                  <div className="flex items-center gap-3" aria-live="polite">
                    <div className="flex-1 grid grid-cols-3 gap-1.5">
                      {[1, 2, 3].map(n => (
                        <span key={n} className={`h-1.5 rounded-full transition-colors ${n <= strength ? (strength === 1 ? 'bg-red-400' : strength === 2 ? 'bg-amber-400' : 'bg-emerald-500') : 'bg-slate-200'}`} />
                      ))}
                    </div>
                    <span className="text-xs font-medium text-slate-600 w-16 text-right">{['Strength', 'Too short', 'Okay', 'Strong'][strength]}</span>
                  </div>
                  <ul className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Rule ok={rules.len}>At least 6 characters</Rule>
                    <Rule ok={rules.upper}>One capital letter</Rule>
                    <Rule ok={rules.num}>One number</Rule>
                    <Rule ok={rules.match}>Both new passwords match</Rule>
                  </ul>
                </div>

                <div className="flex justify-end pt-1">
                  <button type="submit" disabled={pwSaving} className={`${btnPrimary} w-full sm:w-auto`}>
                    {pwSaving ? <RefreshCw size={15} {...ICON} className="animate-spin" /> : <KeyRound size={16} {...ICON} />}
                    {pwSaving ? 'Updating…' : 'Update password'}
                  </button>
                </div>
              </form>
            </Card>
          </div>

          <div className="lg:col-span-2 space-y-5">
            <Card icon={ShieldCheck} title="Account activity" sub="Recent sign-in details." delay={120}>
              <ul className="divide-y divide-slate-100">
                {[
                  { icon: Clock,        label: 'Last sign-in',    value: fmtWhen(lastIn) },
                  { icon: CalendarDays, label: 'Account created', value: fmtDay(joined) },
                  { icon: BadgeCheck,   label: 'Account status',  value: status },
                ].map(({ icon: Icon, label, value }) => (
                  <li key={label} className="px-5 sm:px-6 py-3.5 flex items-center gap-3">
                    <Icon size={16} {...ICON} className="text-slate-400 flex-shrink-0" />
                    <span className="text-sm text-slate-500 flex-1">{label}</span>
                    <span className="text-sm font-medium text-slate-900 text-right">{value || '—'}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <div className="sp-rise rounded-2xl border border-amber-200 bg-amber-50/60 p-4 flex gap-3" style={{ animationDelay: '180ms' }}>
              <AlertCircle size={18} {...ICON} className="text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-amber-800 leading-relaxed">Don't recognize a sign-in, or got an email that your password was changed and it wasn't you? Contact Emerald Builders right away.</p>
            </div>
          </div>
        </div>
      )}

      {/* ── Licenses ── */}
      {activeTab === 'licenses' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
          <div className="lg:col-span-2">
            <Card icon={Upload} title="Upload a license" sub="PRC license, TESDA NC/COC, or a trade or safety certificate." delay={60}>
              <div className="p-5 sm:p-6 space-y-4">
                <div
                  onDragOver={e => { e.preventDefault(); setDragOver(true) }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={e => { e.preventDefault(); setDragOver(false); pickLicense(e.dataTransfer.files[0]) }}
                  onClick={() => fileRef.current?.click()}
                  className={`group relative overflow-hidden border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-all duration-200
                    ${dragOver ? 'border-emerald-500 bg-emerald-50 scale-[1.01]' : 'border-slate-300 hover:border-emerald-400 hover:bg-emerald-50/40'}`}>
                  <input ref={fileRef} type="file" className="hidden" accept=".jpg,.jpeg,.png,.pdf"
                    onChange={e => { if (!pickLicense(e.target.files[0] || null)) e.target.value = '' }} />
                  {aiScanning && <span className="sp-beam" />}
                  {licFile ? (
                    <div className="sp-modal flex flex-col items-center gap-2">
                      <div className="inline-flex items-center gap-2.5 rounded-lg bg-white ring-1 ring-emerald-200 px-3 py-2">
                        <span className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center"><FileText size={16} {...ICON} /></span>
                        <div className="text-left min-w-0">
                          <p className="text-[13px] font-medium text-slate-800 truncate max-w-[160px]">{licFile.name}</p>
                          <p className="text-[11px] text-slate-400">{(licFile.size / 1024 / 1024).toFixed(2)} MB</p>
                        </div>
                        <button onClick={e => { e.stopPropagation(); setLicFile(null); setAiScanning(false); setLicCheck(null); setLicForm(p => ({ ...p, expiry_date: '' })) }} aria-label="Remove file"
                          className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-red-500 hover:bg-red-50 transition-colors">
                          <X size={14} {...ICON} />
                        </button>
                      </div>
                      {aiScanning && (
                        <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                          <Sparkles size={13} {...ICON} className="animate-pulse" /> Checking your license…
                        </p>
                      )}
                    </div>
                  ) : (
                    <>
                      <span className="mx-auto w-11 h-11 rounded-full bg-slate-100 text-slate-400 group-hover:bg-emerald-100 group-hover:text-emerald-600 group-hover:-translate-y-1 flex items-center justify-center transition-all duration-300"><Upload size={20} {...ICON} /></span>
                      <p className="mt-3 text-sm text-slate-600">Drop a photo here or <span className="text-emerald-700 font-semibold">browse</span></p>
                      <p className="text-xs text-slate-400 mt-1">JPG, PNG or PDF</p>
                    </>
                  )}
                </div>

                {licFile && !licCheck && !aiScanning && (
                  <div className="sp-fadein rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 flex items-center justify-between gap-2">
                    <span>Your license hasn’t been checked yet.</span>
                    <button type="button" onClick={() => scanLicenseWithAI(licFile)} className="font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap">Check again</button>
                  </div>
                )}

                {licCheck && !aiScanning && (
                  <div className={`sp-fadein rounded-xl border p-3 text-xs ${AI_STATE[licCheck.status]?.box || 'border-slate-200'}`}>
                    <div className="flex items-center gap-2 flex-wrap">
                      <AiBadge status={licCheck.status} />
                      {licCheck.document_type && <span className="text-slate-600">{licCheck.document_type}</span>}
                    </div>
                    {licCheck.read?.name && (
                      <p className="mt-2 text-slate-600">Name on ID: <span className="font-medium text-slate-800">{licCheck.read.name}</span></p>
                    )}
                    {licCheck.problems?.length > 0 && (
                      <ul className="mt-1.5 list-disc pl-4 space-y-0.5 text-slate-700">
                        {licCheck.problems.map((p, i) => <li key={i}>{p}</li>)}
                      </ul>
                    )}
                    {licCheck.blocked && (
                      <p className="mt-2 font-medium text-red-700">This file can’t be uploaded. Please upload your own valid license.</p>
                    )}
                  </div>
                )}

                <div>
                  <p className={labelClass}>Expiry date</p>
                  <div className={`${inputClass} flex items-center justify-between bg-slate-100/70 cursor-default`}>
                    <span className={licForm.expiry_date ? 'text-slate-800 font-medium' : 'text-slate-400'}>
                      {licForm.expiry_date ? fmtDate(licForm.expiry_date)
                        : licCheck?.is_perk ? 'No expiry, will be saved as a perk'
                        : aiScanning ? 'Reading from your license…' : 'Read automatically from your license'}
                    </span>
                    <Lock size={13} {...ICON} className="text-slate-400" />
                  </div>
                </div>

                <button onClick={handleLicenseUpload} disabled={licSaving || aiScanning || !licFile || !licCheck || licCheck.blocked || (!licForm.expiry_date && !licCheck.is_perk)} className={`${btnPrimary} w-full`}>
                  {licSaving ? <RefreshCw size={15} {...ICON} className="animate-spin" /> : <Upload size={15} {...ICON} />}
                  {licSaving ? 'Uploading…' : 'Upload license'}
                </button>
              </div>
            </Card>
          </div>

          <div className="lg:col-span-3">
            <Card icon={BadgeCheck} title="Licenses on file" sub={`${licenses.length} document${licenses.length === 1 ? '' : 's'}${perkCount ? ` · ${perkCount} perk${perkCount === 1 ? '' : 's'}` : ''}`} delay={120}>
              <div className="p-5 sm:p-6">
                {licenses.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-slate-200 py-10 text-center">
                    <span className="mx-auto w-12 h-12 rounded-xl bg-emerald-50 ring-1 ring-emerald-100 text-emerald-600 flex items-center justify-center"><ShieldCheck size={22} {...ICON} /></span>
                    <p className="mt-3 text-sm font-semibold text-slate-900">No licenses on file</p>
                    <p className="text-xs text-slate-500 mt-1">Upload one to start getting job offers.</p>
                  </div>
                ) : (
                  <div className="space-y-2.5 max-h-[28rem] overflow-y-auto pr-0.5">
                    {licenses.map((lic, i) => {
                      const ex = expiryInfo(lic.expiry_date)
                      const v = aiOf(lic)
                      const details = licDetails(v)
                      const open = openLic === lic.id
                      return (
                        <div key={lic.id} style={{ animationDelay: `${i * 60}ms` }}
                          className="sp-rise sp-row border border-slate-200 rounded-xl bg-white">
                          <div className="flex items-center justify-between gap-3 p-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-10 h-10 bg-emerald-50 ring-1 ring-emerald-100 rounded-lg flex items-center justify-center flex-shrink-0"><FileText size={17} {...ICON} className="text-emerald-600" /></span>
                              <div className="min-w-0">
                                <p className="text-[13px] font-semibold text-slate-800 truncate">
                                  {v?.read?.document_type || v?.document_type || lic.document_name}
                                  {(v?.read?.document_type || v?.document_type) && <span className="ml-1.5 text-[11px] font-normal text-slate-400">{lic.document_name}</span>}
                                </p>
                                <div className="flex items-center flex-wrap gap-x-2 gap-y-1 mt-1">
                                  {lic.expiry_date ? (
                                    <>
                                      <span className="text-[11px] text-slate-500">Expires {fmtDate(lic.expiry_date)}</span>
                                      <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full ring-1 ring-inset text-[10px] font-medium ${ex.cls}`}>
                                        <span className={`w-1 h-1 rounded-full ${ex.dot}`} />{ex.label}
                                      </span>
                                    </>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full ring-1 ring-inset text-[10px] font-medium bg-violet-50 text-violet-700 ring-violet-200">
                                      <Sparkles size={10} {...ICON} />Perk · no expiry
                                    </span>
                                  )}
                                  {v && <AiBadge status={v.status} />}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 flex-shrink-0">
                              <button onClick={() => setOpenLic(open ? null : lic.id)} aria-label={open ? 'Hide details' : 'Show details'} aria-expanded={open}
                                className={`w-8 h-8 rounded-lg border bg-white flex items-center justify-center active:scale-90 transition-all ${open ? 'border-emerald-300 text-emerald-600 bg-emerald-50' : 'border-slate-200 text-slate-500 hover:border-emerald-300 hover:text-emerald-600 hover:bg-emerald-50'}`}>
                                <ChevronDown size={15} {...ICON} className={`transition-transform ${open ? 'rotate-180' : ''}`} />
                              </button>
                              {lic.file_path && (
                                <button onClick={() => window.open(`${HOST}/${lic.file_path}`, '_blank')} aria-label="View license"
                                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-emerald-300 hover:text-emerald-600 hover:bg-emerald-50 flex items-center justify-center active:scale-90 transition-all">
                                  <Eye size={15} {...ICON} />
                                </button>
                              )}
                              <button onClick={() => setConfirmDel(lic)} aria-label="Delete license"
                                className="w-8 h-8 rounded-lg border border-slate-200 bg-white text-slate-500 hover:border-red-300 hover:text-red-600 hover:bg-red-50 flex items-center justify-center active:scale-90 transition-all">
                                <Trash2 size={15} {...ICON} />
                              </button>
                            </div>
                          </div>

                          {open && (
                            <div className="sp-fadein border-t border-slate-100 px-3 py-3">
                              {details.length === 0 ? (
                                <p className="text-xs text-slate-500">No scanned details yet. This license was uploaded before the AI check, so ask an admin to check it, or upload it again.</p>
                              ) : (
                                <>
                                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                                    {details.map(([label, val]) => (
                                      <div key={label} className={`min-w-0 ${label === 'Address' || label === 'Other details' ? 'sm:col-span-2' : ''}`}>
                                        <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</dt>
                                        <dd className="text-xs font-medium text-slate-800 break-words">{val}</dd>
                                      </div>
                                    ))}
                                  </dl>
                                  {v?.problems?.length > 0 && (
                                    <ul className="mt-3 list-disc pl-4 space-y-0.5 text-[11px] text-amber-800">
                                      {v.problems.map((p, k) => <li key={k}>{p}</li>)}
                                    </ul>
                                  )}
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* ── Delete confirmation ── */}
      {confirmDel && createPortal(
        <div className="sp-fadein fixed inset-0 z-[999] flex items-center justify-center p-4 bg-slate-900/20 backdrop-blur-[1px]"
          onMouseDown={e => { if (e.target === e.currentTarget && !deleting) setConfirmDel(null) }}>
          <div role="alertdialog" aria-modal="true" className="sp-modal w-full max-w-sm bg-white rounded-2xl shadow-[0_32px_80px_-20px_rgba(16,24,40,0.45)] p-6">
            <span className="w-11 h-11 rounded-xl bg-red-50 ring-1 ring-red-100 text-red-600 flex items-center justify-center"><Trash2 size={19} {...ICON} /></span>
            <h3 className="mt-4 text-base font-semibold text-slate-900">Delete this license?</h3>
            <p className="text-sm text-slate-500 mt-1 break-words">{confirmDel.document_name} will be removed from your profile. This cannot be undone.</p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setConfirmDel(null)} disabled={deleting}
                className="h-9 px-4 rounded-lg border border-slate-200 bg-white text-[13px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 active:scale-[.97] transition-all">Keep</button>
              <button onClick={deleteLicense} disabled={deleting}
                className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-70 text-white text-[13px] font-semibold active:scale-[.97] transition-all">
                {deleting && <RefreshCw size={14} {...ICON} className="animate-spin" />}
                {deleting ? 'Deleting…' : 'Delete license'}
              </button>
            </div>
          </div>
        </div>
      , document.body)}
    </div>
  )
}