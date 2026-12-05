import { useState, useEffect, useRef } from 'react'
import {
  RefreshCw, AlertCircle, Pencil, Lock, KeyRound, Eye, EyeOff, Mail, Phone, MapPin, User, Check, X,
  ShieldCheck, BadgeCheck, CalendarDays, ClipboardList, MessageSquare, Clock, Hash, Circle, Camera, BookOpen,
} from 'lucide-react'
import { apiGet, apiPost } from '../../../utils/api'
import { useLocation } from 'react-router-dom'
import { getAllProvinces, getMunicipalitiesByProvince, getBarangaysByMunicipality } from '../../../utils/phAddress'
import {
  ICON, MIN_SKELETON_MS, Skel, Toast, useToast, inputCls, labelCls, btnPrimary, btnSecondary, getCustomerInfo,
} from './CustomerUI'

const NCR_CODE = '1300000000'
const HOST = 'https://saddlebrown-swan-877763.hostingersite.com'
const PHOTO_ENDPOINT = `${HOST}/backend/api/contacts/upload-photo.php`
const MAX_PHOTO_MB = 5

// ── Dates (created_at is UTC from the database, last_login_at is Philippine time) ──
const parseUTC = s => { if (!s) return null; const d = new Date(String(s).replace(' ', 'T') + 'Z'); return isNaN(d) ? null : d }
const parsePH  = s => { if (!s) return null; const d = new Date(String(s).replace(' ', 'T') + '+08:00'); return isNaN(d) ? null : d }
const fmtDay   = d => d ? d.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' }) : '—'
const fmtMonth = d => d ? d.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', year: 'numeric' }) : '—'
const fmtWhen  = d => d ? `${d.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' })} at ${d.toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' })}` : '—'

// ── Small pieces ───────────────────────────────────────────────
function PasswordInput({ id, label, value, onChange, placeholder, autoComplete }) {
  const [show, setShow] = useState(false)
  return (
    <div>
      <label htmlFor={id} className={labelCls}>{label}</label>
      <div className="relative">
        <input id={id} type={show ? 'text' : 'password'} value={value} onChange={onChange} autoComplete={autoComplete}
          placeholder={placeholder || '••••••••'} className={`${inputCls} pr-10`} />
        <button type="button" onClick={() => setShow(s => !s)} aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md flex items-center justify-center text-slate-400 hover:text-slate-700">
          {show ? <EyeOff size={16} {...ICON} /> : <Eye size={16} {...ICON} />}
        </button>
      </div>
    </div>
  )
}

function Card({ icon: Icon, title, sub, action, children, delay = 0, footer }) {
  return (
    <section className="cx-rise bg-white rounded-2xl border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden" style={{ animationDelay: `${delay}ms` }}>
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

function Field({ icon: Icon, label, value, locked }) {
  return (
    <div className="group rounded-xl border border-slate-100 bg-slate-50/50 px-4 py-3 min-w-0">
      <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-400">
        <Icon size={13} {...ICON} />{label}
        {locked && <Lock size={11} {...ICON} className="ml-auto text-slate-300" aria-label="Can't be changed here" />}
      </p>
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

const TABS = [
  { key: 'info',     label: 'Personal information', short: 'Personal info', icon: User },
  { key: 'security', label: 'Password & security',  short: 'Security',      icon: ShieldCheck },
]

// ── Customer Profile Page ──────────────────────────────────────
export default function CustomerProfilePage() {
  const customer = getCustomerInfo()
  const [contact,   setContact]   = useState(null)
  const [counts,    setCounts]    = useState({ jobs: null, inquiries: null })
  const [loading,   setLoading]   = useState(true)
  const [tab,       setTab]       = useState('info')
  // Opened from the first sign-in notice: go straight to "Password & security"
  const location = useLocation()
  useEffect(() => { if (location.state?.tab === 'security') setTab('security') }, [location.state])
  const [pwForm,    setPwForm]    = useState({ current: '', newPass: '', confirm: '' })
  const [pwLoading, setPwLoading] = useState(false)
  const [pwError,   setPwError]   = useState('')
  const [editMode,  setEditMode]  = useState(false)
  const [saving,    setSaving]    = useState(false)
  const [profileForm, setProfileForm] = useState({ province: '', city: '', barangay: '', house_street: '' })
  const [toast, showToast] = useToast()
  const [photoPreview,   setPhotoPreview]   = useState(null)
  const [photoUploading, setPhotoUploading] = useState(false)
  const photoRef = useRef()
  const profileCities    = profileForm.province ? getMunicipalitiesByProvince(profileForm.province) : []
  const profileBarangays = profileForm.city     ? getBarangaysByMunicipality(profileForm.city)      : []

  useEffect(() => {
    const load = async () => {
      const started = Date.now()
      const [cData, jData, iData] = await Promise.all([
        // The server only returns the logged-in customer's own record
        apiGet('/api/contacts/list.php', { per_page: 1 }).catch(() => ({})),
        apiGet('/api/job-orders/list.php', { per_page: 200, mine: 1 }).catch(() => null),
        apiGet('/api/inquiries/list.php', { per_page: 100 }).catch(() => null),
      ])
      setContact((cData.contacts || [])[0] || null)
      setCounts({
        jobs:      jData ? (jData.pagination?.total ?? (jData.job_orders || []).length) : null,
        inquiries: iData ? (iData.pagination?.total ?? (iData.inquiries || []).length) : null,
      })
      const wait = MIN_SKELETON_MS - (Date.now() - started)
      if (wait > 0) await new Promise(r => setTimeout(r, wait))
      setLoading(false)
    }
    load()
  }, [])

  const startEdit = () => {
    // Fill the form from the saved address
    const parts = (contact?.address || '').split(', ')
    const total = parts.length
    const savedProvName = total >= 1 ? parts[total - 1] : ''
    const savedCityName = total >= 2 ? parts[total - 2] : ''
    const savedBarangay = total >= 3 ? parts[total - 3] : ''
    const savedStreet   = total >= 4 ? parts.slice(0, total - 3).join(', ') : ''
    const matchedProv = savedProvName === 'Metro Manila'
      ? NCR_CODE
      : getAllProvinces().find(p => p.name.toLowerCase() === savedProvName.toLowerCase())?.psgcCode || ''
    const allCities   = matchedProv ? getMunicipalitiesByProvince(matchedProv) : []
    const matchedCity = allCities.find(c => c.name.toLowerCase() === savedCityName.toLowerCase())?.psgcCode || ''
    setProfileForm({ province: matchedProv || NCR_CODE, city: matchedCity, barangay: savedBarangay, house_street: savedStreet })
    setEditMode(true)
  }

  const saveAddress = async () => {
    if (!profileForm.province || !profileForm.city || !profileForm.barangay || !profileForm.house_street.trim()) {
      showToast('Please complete your address.', 'error')
      return
    }
    const cities   = getMunicipalitiesByProvince(profileForm.province)
    const provName = profileForm.province === NCR_CODE ? 'Metro Manila' : getAllProvinces().find(p => p.psgcCode === profileForm.province)?.name ?? ''
    const cityName = cities.find(c => c.psgcCode === profileForm.city)?.name ?? ''
    const builtAddress = [profileForm.house_street.trim(), profileForm.barangay, cityName, provName].filter(Boolean).join(', ')
    setSaving(true)
    try {
      const res = await apiPost('/api/contacts/update.php', { id: contact?.id, address: builtAddress })
      if (!res.success) throw new Error(res.error)
      setContact(c => ({ ...c, address: builtAddress }))
      showToast('Address updated.')
      setEditMode(false)
    } catch (e) { showToast(e.message || 'Could not update your address.', 'error') }
    setSaving(false)
  }

  // Profile photo: show it right away, upload in the background
  const savedPhoto = contact?.profile_photo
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
      fd.append('user_id', contact?.id || '')
      const res  = await fetch(PHOTO_ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: fd })
      const data = await res.json()
      if (!data.success) throw new Error(data.error || 'Upload failed')
      if (data.photo_path) setContact(c => ({ ...c, profile_photo: data.photo_path }))
      showToast('Profile photo updated.')
    } catch (err) {
      URL.revokeObjectURL(url)
      setPhotoPreview(previous)
      showToast(err.message && err.message !== 'Upload failed' ? err.message : 'Could not upload your photo. Try again.', 'error')
    }
    setPhotoUploading(false)
  }

  const handleChangePassword = async () => {
    setPwError('')
    if (!pwForm.current || !pwForm.newPass || !pwForm.confirm) { setPwError('Please fill in all three fields.'); return }
    if (pwForm.newPass.length < 8) { setPwError('The new password must be at least 8 characters.'); return }
    if (pwForm.newPass !== pwForm.confirm) { setPwError('The new passwords don’t match.'); return }
    setPwLoading(true)
    try {
      const res = await apiPost('/api/auth/change-password.php', {
        current_password: pwForm.current,
        new_password: pwForm.newPass,
        confirm_password: pwForm.confirm,
      })
      if (res.success) {
        setPwForm({ current: '', newPass: '', confirm: '' })
        showToast('Password changed.')
        if (res.token) localStorage.setItem('sc_token', res.token)
        window.dispatchEvent(new Event('sc-setup-changed'))   // first sign-in notice: check again
      } else {
        setPwError(res.error || res.message || 'Could not change the password.')
      }
    } catch (err) {
      setPwError(err?.response?.data?.error || err?.message || 'Could not change the password.')
    }
    setPwLoading(false)
  }

  const fullName = contact
    ? `${contact.first_name || ''} ${contact.last_name || ''}`.trim()
    : (customer?.first_name ? `${customer.first_name} ${customer.last_name || ''}`.trim() : customer?.name || '—')
  const initials = fullName.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('')
  const email    = contact?.email  || customer?.email
  const mobile   = contact?.mobile || customer?.mobile
  const code     = contact?.contact_code || contact?.user_code
  const status   = contact?.status || 'Active'
  const joined   = parseUTC(contact?.created_at)
  const lastIn   = parsePH(contact?.last_login_at)

  const p = pwForm.newPass
  const rules = { len: p.length >= 8, upper: /[A-Z]/.test(p), num: /\d/.test(p), match: !!p && p === pwForm.confirm }
  const strength = p.length === 0 ? 0 : !rules.len ? 1 : (rules.upper && rules.num ? 3 : 2)

  const stats = [
    { icon: ClipboardList, label: 'Job orders',   value: counts.jobs },
    { icon: MessageSquare, label: 'Inquiries',    value: counts.inquiries },
    { icon: CalendarDays,  label: 'Joined',       value: joined ? fmtMonth(joined) : null },
  ]

  return (
    <div className="space-y-6">
      <Toast toast={toast} />

      {/* ── Profile header ── */}
      <section className="cx-rise relative bg-white rounded-2xl border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="relative h-28 sm:h-32 bg-gradient-to-br from-emerald-600 via-emerald-500 to-teal-500 overflow-hidden">
          <svg className="absolute inset-0 w-full h-full opacity-[0.12]" aria-hidden="true">
            <defs>
              <pattern id="cx-grid" width="28" height="28" patternUnits="userSpaceOnUse">
                <path d="M28 0H0V28" fill="none" stroke="white" strokeWidth="1" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill="url(#cx-grid)" />
          </svg>
          <div className="absolute -right-10 -top-16 w-56 h-56 rounded-full bg-white/10" />
          <div className="absolute right-24 -bottom-20 w-40 h-40 rounded-full bg-white/10" />
        </div>

        <div className="px-5 sm:px-8 pb-5">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3 sm:gap-5">
            {loading ? <Skel className="-mt-10 sm:-mt-12 w-20 h-20 sm:w-24 sm:h-24 rounded-2xl ring-4 ring-white" /> : (
              <div className="relative -mt-10 sm:-mt-12 flex-shrink-0">
                <input ref={photoRef} type="file" className="hidden" accept=".jpg,.jpeg,.png,.webp"
                  onChange={e => { handlePhotoPick(e.target.files[0] || null); e.target.value = '' }} />
                <button type="button" onClick={() => photoRef.current?.click()} disabled={photoUploading || !contact}
                  aria-label="Change profile photo" title="Change profile photo"
                  className="group relative w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-gradient-to-br from-emerald-50 to-white ring-4 ring-white shadow-md text-emerald-700 text-2xl sm:text-3xl font-semibold flex items-center justify-center">
                  {photoSrc
                    ? <img src={photoSrc} alt={fullName} className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-105" />
                    : (initials || '?')}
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
            )}
            <div className="min-w-0 flex-1 sm:pb-1">
              {loading ? <><Skel className="h-6 w-52" /><Skel className="h-4 w-40 mt-2" /></> : <>
                <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight truncate">{fullName}</h1>
                <p className="text-sm text-slate-500 truncate mt-0.5">{email || 'Client account'}</p>
              </>}
            </div>
            {!loading && (
              <div className="flex flex-wrap items-center gap-2 sm:pb-1.5">
                <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-emerald-50 ring-1 ring-inset ring-emerald-200 text-emerald-700 text-xs font-medium">
                  <Circle size={7} fill="currentColor" strokeWidth={0} />{status}
                </span>
                <span className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-slate-50 ring-1 ring-inset ring-slate-200 text-slate-600 text-xs font-medium">
                  <User size={12} {...ICON} />Client
                </span>
                <button type="button" onClick={() => window.dispatchEvent(new Event('sc-open-guide'))}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full bg-white ring-1 ring-inset ring-emerald-200 text-emerald-700 text-xs font-semibold hover:bg-emerald-50">
                  <BookOpen size={12} {...ICON} />User guide
                </button>
                {code && (
                  <span className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full bg-slate-50 ring-1 ring-inset ring-slate-200 text-slate-600 text-xs font-medium tabular-nums">
                    <Hash size={12} {...ICON} />{code}
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Quick facts */}
          <dl className="mt-5 grid grid-cols-3 rounded-xl border border-slate-100 bg-slate-50/50 divide-x divide-slate-100">
            {stats.map(({ icon: Icon, label, value }) => (
              <div key={label} className="px-3 sm:px-5 py-3 min-w-0">
                <dt className="flex items-center gap-1.5 text-[11px] sm:text-xs text-slate-500 truncate"><Icon size={13} {...ICON} className="flex-shrink-0" />{label}</dt>
                <dd className="mt-0.5 text-base sm:text-lg font-semibold text-slate-900 tabular-nums truncate">
                  {loading ? <Skel className="h-5 w-12 mt-1" /> : (value ?? '—')}
                </dd>
              </div>
            ))}
          </dl>
        </div>

        {/* Tabs */}
        <nav className="px-5 sm:px-8 flex gap-6 border-t border-slate-100" role="tablist" aria-label="Profile sections">
          {TABS.map(({ key, label, short, icon: Icon }) => (
            <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
              className={`relative inline-flex items-center gap-2 py-3.5 text-sm font-medium whitespace-nowrap transition-colors
                ${tab === key ? 'text-emerald-700' : 'text-slate-500 hover:text-slate-800'}`}>
              <Icon size={16} {...ICON} /><span className="sm:hidden">{short}</span><span className="hidden sm:inline">{label}</span>
              {tab === key && <span className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-emerald-600" />}
            </button>
          ))}
        </nav>
      </section>

      {/* ── Personal information ── */}
      {tab === 'info' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
          <div className="lg:col-span-3">
            <Card icon={User} title="Contact details" sub="How Emerald Builders reaches you." delay={60}
              footer={<><Lock size={12} {...ICON} />To change your name, email or mobile number, please contact us.</>}>
              <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-3">
                {loading ? [0, 1, 2, 3].map(i => <Skel key={i} className="h-[66px] rounded-xl" />) : <>
                  <Field icon={User}  label="First name" value={contact?.first_name || customer?.first_name} locked />
                  <Field icon={User}  label="Last name"  value={contact?.last_name  || customer?.last_name}  locked />
                  <Field icon={Mail}  label="Email"      value={email}  locked />
                  <Field icon={Phone} label="Mobile"     value={mobile} locked />
                </>}
              </div>
            </Card>
          </div>

          <div className="lg:col-span-2">
            <Card icon={MapPin} title="Address" sub="Where we do the work." delay={120}
              action={!loading && contact && !editMode && (
                <button onClick={startEdit} className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 text-[13px] font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors">
                  <Pencil size={13} {...ICON} />Edit
                </button>
              )}>
              {loading ? <div className="p-5 sm:p-6"><Skel className="h-24 rounded-xl" /></div> : !editMode ? (
                <div className="p-5 sm:p-6">
                  {contact?.address ? (
                    <div className="rounded-xl border border-slate-100 bg-slate-50/50 p-4">
                      {(() => {
                        const parts = contact.address.split(', ')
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
                      {contact && <button onClick={startEdit} className="mt-2 text-sm font-medium text-emerald-700 hover:text-emerald-800">Add address</button>}
                    </div>
                  )}
                  <p className="mt-3 text-xs text-slate-500">We serve Metro Manila only.</p>
                </div>
              ) : (
                <div className="cx-pop p-5 sm:p-6 space-y-4">
                  <div>
                    <label className={labelCls}>Province</label>
                    <div className={`${inputCls} flex items-center justify-between bg-slate-100/70 text-slate-600 cursor-default`}>
                      Metro Manila <Lock size={13} {...ICON} className="text-slate-400" />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="pf-city" className={labelCls}>City / municipality</label>
                    <select id="pf-city" value={profileForm.city} onChange={e => setProfileForm(f => ({ ...f, city: e.target.value, barangay: '' }))} className={inputCls}>
                      <option value="">Select city…</option>
                      {profileCities.map(c => <option key={c.psgcCode} value={c.psgcCode}>{c.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="pf-brgy" className={labelCls}>Barangay</label>
                    <select id="pf-brgy" disabled={!profileForm.city} value={profileForm.barangay} onChange={e => setProfileForm(f => ({ ...f, barangay: e.target.value }))} className={inputCls}>
                      <option value="">Select barangay…</option>
                      {profileBarangays.map(b => <option key={b.name} value={b.name}>{b.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="pf-street" className={labelCls}>House no. &amp; street</label>
                    <input id="pf-street" value={profileForm.house_street} onChange={e => setProfileForm(f => ({ ...f, house_street: e.target.value }))}
                      placeholder="e.g. 123 Rizal Street" className={inputCls} />
                  </div>
                  <div className="flex justify-end gap-2 pt-1">
                    <button onClick={() => setEditMode(false)} disabled={saving} className={btnSecondary}><X size={15} {...ICON} />Cancel</button>
                    <button onClick={saveAddress} disabled={saving} className={btnPrimary}>
                      {saving ? <RefreshCw size={15} {...ICON} className="animate-spin" /> : <Check size={16} {...ICON} />}{saving ? 'Saving…' : 'Save'}
                    </button>
                  </div>
                </div>
              )}
            </Card>
          </div>
        </div>
      )}

      {/* ── Password & security ── */}
      {tab === 'security' && (
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-start">
          <div className="lg:col-span-3">
            <Card icon={KeyRound} title="Change password" sub="Use a password you don't use anywhere else." delay={60}>
              <form className="p-5 sm:p-6 space-y-4" onSubmit={e => { e.preventDefault(); handleChangePassword() }}>
                <PasswordInput id="pw-cur" label="Current password" value={pwForm.current} autoComplete="current-password"
                  onChange={e => setPwForm(f => ({ ...f, current: e.target.value }))} placeholder="Enter your current password" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <PasswordInput id="pw-new" label="New password" value={pwForm.newPass} autoComplete="new-password"
                    onChange={e => setPwForm(f => ({ ...f, newPass: e.target.value }))} placeholder="At least 8 characters" />
                  <PasswordInput id="pw-conf" label="Confirm new password" value={pwForm.confirm} autoComplete="new-password"
                    onChange={e => setPwForm(f => ({ ...f, confirm: e.target.value }))} placeholder="Type it again" />
                </div>

                {/* Strength + rules */}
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
                    <Rule ok={rules.len}>At least 8 characters</Rule>
                    <Rule ok={rules.upper}>One capital letter</Rule>
                    <Rule ok={rules.num}>One number</Rule>
                    <Rule ok={rules.match}>Both new passwords match</Rule>
                  </ul>
                </div>

                {pwError && (
                  <p className="cx-shake flex items-center gap-2 text-xs text-red-600 bg-red-50 ring-1 ring-red-200 rounded-lg px-3 py-2.5">
                    <AlertCircle size={14} {...ICON} className="flex-shrink-0" />{pwError}
                  </p>
                )}

                <div className="flex justify-end pt-1">
                  <button type="submit" disabled={pwLoading} className={`${btnPrimary} w-full sm:w-auto`}>
                    {pwLoading ? <RefreshCw size={15} {...ICON} className="animate-spin" /> : <KeyRound size={16} {...ICON} />}
                    {pwLoading ? 'Updating…' : 'Update password'}
                  </button>
                </div>
              </form>
            </Card>
          </div>

          <div className="lg:col-span-2 space-y-5">
            <Card icon={ShieldCheck} title="Account activity" sub="Recent sign-in details." delay={120}>
              <ul className="divide-y divide-slate-100">
                {[
                  { icon: Clock,        label: 'Last sign-in',    value: lastIn ? fmtWhen(lastIn) : null },
                  { icon: CalendarDays, label: 'Account created', value: joined ? fmtDay(joined) : null },
                  { icon: BadgeCheck,   label: 'Account status',  value: status },
                ].map(({ icon: Icon, label, value }) => (
                  <li key={label} className="px-5 sm:px-6 py-3.5 flex items-center gap-3">
                    <Icon size={16} {...ICON} className="text-slate-400 flex-shrink-0" />
                    <span className="text-sm text-slate-500 flex-1">{label}</span>
                    <span className="text-sm font-medium text-slate-900 text-right">{loading ? <Skel className="h-4 w-24" /> : (value || '—')}</span>
                  </li>
                ))}
              </ul>
            </Card>
            <div className="cx-rise rounded-2xl border border-amber-200 bg-amber-50/60 p-4 flex gap-3" style={{ animationDelay: '180ms' }}>
              <AlertCircle size={18} {...ICON} className="text-amber-600 flex-shrink-0 mt-0.5" />
              <p className="text-xs text-amber-800 leading-relaxed">Don't recognize a sign-in, or got an email that your password was changed and it wasn't you? Contact Emerald Builders right away.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}