// src/pages/InquiryResponse.jsx
// PUBLIC page (no login) opened by the buttons in two emails:
//   "We received your inquiry"  /inquiry-response?t=<link>&a=proceed|cancel
//        Yes, proceed -> an ocular visit is booked.  No, cancel -> Lost.
//   "Your quotation"            /inquiry-response?t=<link>&a=proceed|call|cancel
//        Yes, proceed -> job order created (Won).  Request a call -> we call.  No, cancel -> Lost.
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { HardHat, CheckCircle2, XCircle, Loader2, AlertCircle, ClipboardList, MapPin, Calendar, Wrench, Clock, PhoneCall, FileText, CalendarCheck } from 'lucide-react'

const API = 'https://saddlebrown-swan-877763.hostingersite.com/backend/api/inquiries/respond.php'
const ICON = { strokeWidth: 1.75 }

const fmt = (s, opts) => {
  if (!s) return ''
  const d = new Date(String(s).replace(' ', 'T'))
  return isNaN(d) ? s : d.toLocaleString('en-PH', opts)
}

export default function InquiryResponse() {
  const [params] = useSearchParams()
  const token  = params.get('t') || ''
  const picked = ['proceed', 'cancel', 'call'].includes(params.get('a')) ? params.get('a') : null

  const [inq,     setInq]     = useState(null)
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState(null)
  const [choice,  setChoice]  = useState(picked)
  const [saving,  setSaving]  = useState(false)
  const [done,    setDone]    = useState(null)   // success message after saving

  useEffect(() => {
    let alive = true
    fetch(`${API}?t=${encodeURIComponent(token)}`)
      .then(r => r.json())
      .then(d => {
        if (!alive) return
        if (!d.success) setError(d.error || 'This link is not valid.')
        else { setInq(d.inquiry); if (d.inquiry?.kind !== 'quote' && picked === 'call') setChoice(null) }
      })
      .catch(() => alive && setError('We couldn’t load your inquiry. Please check your connection and try again.'))
      .finally(() => alive && setLoading(false))
    return () => { alive = false }
  }, [token])

  const save = async () => {
    if (!choice || saving) return
    setSaving(true); setError(null)
    try {
      const res = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ t: token, answer: choice }) })
      const d = await res.json()
      if (d.inquiry) setInq(d.inquiry)
      if (!d.success) throw new Error(d.error)
      setDone(d.message)
    } catch (e) { setError(e.message || 'Something went wrong. Please try again.') }
    setSaving(false)
  }

  const open = inq?.state === 'open'
  const isQuote = inq?.kind === 'quote'
  const ANSWER = { proceed: 'Yes, proceed', cancel: 'No, cancel', call: 'Request a call' }
  const ocularWhen = inq?.ocular_start
    ? `${fmt(inq.ocular_start, { weekday: 'long', month: 'long', day: 'numeric' })}, ${fmt(inq.ocular_start, { hour: 'numeric', minute: '2-digit' })} – ${fmt(inq.ocular_end, { hour: 'numeric', minute: '2-digit' })}`
    : null

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col" style={{ fontFamily: "'Inter', ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" }}>
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-xl mx-auto h-16 px-4 flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center"><HardHat size={18} {...ICON} /></span>
          <span className="leading-tight">
            <span className="block text-[15px] font-semibold text-slate-900 tracking-tight">SkillConnect</span>
            <span className="block text-[11px] text-slate-500">Emerald Builders</span>
          </span>
        </div>
      </header>

      <main className="flex-1 w-full max-w-xl mx-auto px-4 py-8 sm:py-12">
        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-10 flex flex-col items-center text-slate-500">
            <Loader2 size={24} className="animate-spin text-emerald-600" />
            <p className="text-sm mt-3">Loading your inquiry…</p>
          </div>
        ) : !inq ? (
          <Message icon={AlertCircle} tone="red" title="Link not valid" text={error} />
        ) : done ? (
          <Message icon={inq.answer === 'cancel' ? XCircle : inq.answer === 'call' ? PhoneCall : CheckCircle2} tone={inq.answer === 'cancel' ? 'slate' : 'green'}
            title={inq.answer === 'cancel' ? 'Inquiry cancelled' : 'Thank you!'} text={done}
            foot={inq.answer === 'cancel'
              ? `Inquiry ${inq.inquiry_code} is now closed. If this was a mistake, please contact us or send a new inquiry.`
              : inq.answer === 'call'
                ? 'After our call, we will email you an updated quotation if needed.'
                : inq.decision === 'won'
                  ? 'Next, we will send you the contract. Sign in to SkillConnect to download it, sign it and upload it back.'
                  : `Inquiry ${inq.inquiry_code}: if the date doesn’t work for you, reply to our email or call (02) 8667-0848.`} />
        ) : (
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 sm:px-6 pt-6 pb-5 border-b border-slate-100">
              <p className="text-sm text-slate-500">Hi {inq.first_name},</p>
              <h1 className="text-xl sm:text-2xl font-semibold text-slate-900 tracking-tight mt-1">
                {isQuote ? (open ? 'Do you want to proceed with this quotation?' : 'Your quotation')
                  : open ? 'Do you want to proceed with your inquiry?' : 'Your inquiry'}
              </h1>
            </div>

            <dl className="px-5 sm:px-6 py-4 space-y-3 text-sm">
              <Row icon={ClipboardList} label="Inquiry" value={inq.inquiry_code} />
              <Row icon={Wrench} label="Service" value={inq.service} />
              <Row icon={MapPin} label="Address" value={inq.address} />
              <Row icon={Calendar} label="Sent on" value={fmt(inq.sent_at, { month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })} />
              {!isQuote && <Row icon={CalendarCheck} label="Ocular visit" value={ocularWhen} />}
            </dl>
            {isQuote && inq.quote_url && (
              <div className="px-5 sm:px-6 pb-4">
                <a href={inq.quote_url} target="_blank" rel="noreferrer"
                  className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 hover:border-emerald-300 hover:bg-emerald-50/50 transition-colors">
                  <span className="w-9 h-9 rounded-lg bg-white ring-1 ring-slate-200 text-emerald-600 flex items-center justify-center flex-shrink-0"><FileText size={17} {...ICON} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-slate-900">View the quotation (PDF)</span>
                    <span className="block text-xs text-slate-500">It is also attached to the email we sent you.</span>
                  </span>
                </a>
              </div>
            )}

            <div className="px-5 sm:px-6 py-5 border-t border-slate-100 bg-slate-50/60">
              {inq.state === 'closed' ? (
                <p className="flex items-start gap-2.5 text-sm text-slate-700">
                  <CheckCircle2 size={18} {...ICON} className="text-emerald-600 flex-shrink-0 mt-0.5" />
                  {inq.decision === 'won'
                    ? 'You accepted the quotation and your job order is created. Sign in to SkillConnect to follow your project. New clients receive their login details by email.'
                    : inq.decision === 'lost' || inq.answer === 'cancel'
                      ? 'This inquiry is closed. If this was a mistake, please contact us or send a new inquiry.'
                      : isQuote && inq.answer === 'call'
                        ? 'You asked us to call you about this quotation. We will email you an updated quotation if needed.'
                        : isQuote
                          ? 'A newer quotation was sent to you. Please use the buttons in the latest email.'
                          : inq.answer === 'proceed'
                            ? (ocularWhen ? `You chose to proceed. Your ocular visit is on ${ocularWhen}.` : 'You chose to proceed. Our team will contact you about the ocular visit.')
                            : 'Our team has already reviewed this inquiry. Please contact us if you have any questions.'}
                </p>
              ) : inq.state === 'expired' ? (
                <p className="flex items-start gap-2.5 text-sm text-slate-700">
                  <Clock size={18} {...ICON} className="text-amber-500 flex-shrink-0 mt-0.5" />
                  This link has expired. Please contact us to continue with your inquiry.
                </p>
              ) : (
                <>
                  <div className={`grid grid-cols-1 gap-2.5 ${isQuote ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`} role="radiogroup" aria-label="Your answer">
                    <Choice on={choice === 'proceed'} onClick={() => setChoice('proceed')} icon={CheckCircle2} title="Yes, proceed"
                      text={isQuote ? 'I accept the quotation.' : 'Schedule the ocular visit.'} tone="green" />
                    {isQuote && <Choice on={choice === 'call'} onClick={() => setChoice('call')} icon={PhoneCall} title="Request a call" text="I have questions first." tone="green" />}
                    <Choice on={choice === 'cancel'} onClick={() => setChoice('cancel')} icon={XCircle} title="No, cancel" text="I don't need it anymore." tone="red" />
                  </div>
                  {choice === 'cancel' && (
                    <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-600">
                      <AlertCircle size={14} {...ICON} className="text-amber-500 flex-shrink-0 mt-px" />
                      Cancelling closes your inquiry right away and can’t be undone.
                    </p>
                  )}
                  {choice === 'proceed' && (
                    <p className="mt-3 flex items-start gap-1.5 text-xs text-slate-600">
                      <AlertCircle size={14} {...ICON} className="text-slate-400 flex-shrink-0 mt-px" />
                      {isQuote ? 'We will create your job order and email your SkillConnect login details. This can’t be undone.'
                        : 'We will book an ocular visit and send you the date by email and SMS.'}
                    </p>
                  )}
                  {error && <p className="mt-3 flex items-center gap-1.5 text-xs text-red-600"><AlertCircle size={14} {...ICON} />{error}</p>}
                  <button onClick={save} disabled={!choice || saving}
                    className="mt-4 w-full inline-flex items-center justify-center gap-2 h-11 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-50 disabled:cursor-not-allowed">
                    {saving && <Loader2 size={16} className="animate-spin" />}
                    {saving ? 'Saving…' : !choice ? 'Choose an answer' : `Confirm: ${ANSWER[choice]}`}
                  </button>
                  {inq.expires_at && (
                    <p className="text-[11px] text-slate-400 text-center mt-3">This link works until {fmt(inq.expires_at, { month: 'long', day: 'numeric', year: 'numeric' })}.</p>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </main>

      <footer className="py-6 text-center text-xs text-slate-400">© {new Date().getFullYear()} Emerald Builders &amp; Construction</footer>
    </div>
  )
}

function Row({ icon: Icon, label, value }) {
  if (!value) return null
  return (
    <div className="flex items-start gap-3">
      <Icon size={16} {...ICON} className="text-slate-400 mt-0.5 flex-shrink-0" />
      <dt className="text-slate-500 w-20 flex-shrink-0">{label}</dt>
      <dd className="text-slate-900 min-w-0 break-words">{value}</dd>
    </div>
  )
}

function Choice({ on, onClick, icon: Icon, title, text, tone }) {
  const onCls = tone === 'green' ? 'border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600' : 'border-red-500 bg-red-50 ring-1 ring-red-500'
  const iconCls = tone === 'green' ? 'text-emerald-600' : 'text-red-500'
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onClick}
      className={`text-left rounded-xl border px-4 py-3.5 transition-colors ${on ? onCls : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
      <span className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Icon size={18} {...ICON} className={iconCls} />{title}</span>
      <span className="block text-xs text-slate-500 mt-1">{text}</span>
    </button>
  )
}

function Message({ icon: Icon, tone, title, text, foot }) {
  const cls = tone === 'green' ? 'bg-emerald-50 text-emerald-600 ring-emerald-100'
    : tone === 'red' ? 'bg-red-50 text-red-500 ring-red-100' : 'bg-slate-50 text-slate-500 ring-slate-200'
  return (
    <div className="bg-white rounded-2xl border border-slate-200 px-6 py-10 flex flex-col items-center text-center">
      <span className={`w-14 h-14 rounded-2xl ring-1 flex items-center justify-center ${cls}`}><Icon size={26} {...ICON} /></span>
      <h1 className="text-lg font-semibold text-slate-900 mt-4">{title}</h1>
      {text && <p className="text-sm text-slate-600 mt-1.5 max-w-sm">{text}</p>}
      {foot && <p className="text-xs text-slate-400 mt-4 max-w-sm">{foot}</p>}
    </div>
  )
}