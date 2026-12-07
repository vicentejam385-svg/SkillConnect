// src/utils/jobOrderPdf.js
// "Download PDF" for a completed job order: every detail, with photos.
// Data comes from backend/api/job-orders/report.php (photos included as small JPEGs).
//   npm install jspdf@2.5.2 jspdf-autotable@3.8.4
import { apiGet } from './api'

const EMERALD = [5, 150, 105]
const INK     = [15, 23, 42]
const SLATE   = [71, 85, 105]
const MUTED   = [148, 163, 184]
const LINE    = [226, 232, 240]

const dt = s => (s ? new Date(String(s).length === 10 ? `${s}T00:00:00` : String(s).replace(' ', 'T')) : null)
const fDate = s => { const x = dt(s); return x && !isNaN(x) ? x.toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' }) : '-' }
const fShort = s => { const x = dt(s); return x && !isNaN(x) ? x.toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }) : '-' }
const fTime = s => { const x = dt(s); return x && !isNaN(x) ? x.toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' }) : '-' }
const fDT = s => (s ? `${fDate(s)}, ${fTime(s)}` : '-')
const v = x => (x === null || x === undefined || String(x).trim() === '' ? '-' : String(x))
const TYPE = { ocular: 'Ocular inspection', progress: 'Progress inspection', other: 'Site visit' }
const WHO  = { customer: 'Customer', admin: 'Admin', worker: 'Worker' }

/** Build the report PDF. Returns { doc, fileName }. */
async function buildJobOrderPdf(jo) {
  const [{ jsPDF }, at] = await Promise.all([import('jspdf'), import('jspdf-autotable')])
  const autoTable = at.autoTable || (typeof at.default === 'function' ? at.default : at.default?.default)

  const res = await apiGet('/api/job-orders/report.php', { id: jo.id })
  if (!res?.success) throw new Error(res?.error || 'Could not load the report.')
  const { job_order: J, customer: C, inquiry: I, worker: W, visits = [], photos = [] } = res.report

  const doc = new jsPDF({ unit: 'pt', format: 'a4' })
  const PW = doc.internal.pageSize.getWidth()
  const PH = doc.internal.pageSize.getHeight()
  const M = 40, CW = PW - M * 2, BOTTOM = PH - 50
  let y = 0

  const newPage = () => { doc.addPage(); y = 50 }
  const need = h => { if (y + h > BOTTOM) newPage() }
  const text = (s, x, yy, { size = 10, bold = false, color = INK, align } = {}) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...color)
    doc.text(s, x, yy, align ? { align } : undefined)
  }
  const section = (title) => {
    need(110)
    text(title, M, y, { size: 12, bold: true, color: EMERALD })
    doc.setDrawColor(...EMERALD); doc.setLineWidth(1); doc.line(M, y + 5, M + CW, y + 5)
    y += 14
  }
  const kv = (rows) => {
    autoTable(doc, {
      startY: y, margin: { left: M, right: M, top: 50, bottom: 50 }, theme: 'grid',
      styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 6, textColor: [30, 41, 59], lineColor: LINE, lineWidth: 0.5, overflow: 'linebreak' },
      columnStyles: { 0: { cellWidth: 150, fontStyle: 'bold', fillColor: [248, 250, 252], textColor: [51, 65, 85] } },
      body: rows.map(([k, val]) => [k, v(val)]),
    })
    y = doc.lastAutoTable.finalY + 22
  }
  // Fit an image inside a box, keeping its shape
  const image = (img, x, yy, boxW, boxH) => {
    if (!img?.src) return 0
    const r = Math.min(boxW / img.w, boxH / img.h)
    const w = img.w * r, h = img.h * r
    try { doc.addImage(img.src, 'JPEG', x, yy, w, h, undefined, 'FAST') } catch { return 0 }
    doc.setDrawColor(...LINE); doc.setLineWidth(0.5); doc.rect(x, yy, w, h)
    return h
  }

  // ── Header ──
  doc.setFillColor(...EMERALD); doc.rect(0, 0, PW, 6, 'F')
  text('SkillConnect', M, 44, { size: 18, bold: true })
  text('Emerald Builders & Construction', M, 60, { size: 10, color: SLATE })
  text('Job Order Report', PW - M, 44, { size: 14, bold: true, align: 'right' })
  text(`${v(J.code)}  |  ${v(J.status)}`, PW - M, 60, { size: 10, color: SLATE, align: 'right' })
  y = 92

  // ── Job order ──
  section('Job order')
  kv([
    ['Job order number', J.code],
    ['Status', J.status],
    ['Service', J.service],
    ...(J.description && J.description !== J.service ? [['Description', J.description]] : []),
    ['Contract', J.contract_type],
    ['Start date', fDate(J.start_date)],
    ['End date', fDate(J.end_date)],
    ['Created on', fDT(J.created_at)],
  ])

  // ── Customer ──
  section('Customer')
  kv([
    ...(C.code ? [['Customer number', C.code]] : []),
    ['Name', C.name], ['Email', C.email], ['Mobile', C.mobile],
    ...(C.phone ? [['Phone', C.phone]] : []),
    ['Address', C.address],
  ])

  // ── Inquiry ──
  if (I) {
    section('Inquiry')
    kv([
      ['Inquiry number', I.code],
      ['Submitted on', fDT(I.submitted_at)],
      ['Sent through', I.source === 'walk_in' ? 'Walk-in / phone' : 'Website'],
      ['Inquiry status', I.status],
      ['Name', I.name], ['Email', I.email], ['Mobile', I.mobile],
      ...(I.phone ? [['Phone', I.phone]] : []),
      ['Address', I.address],
      ['Service requested', I.service],
      ['Message', I.message],
      ...(I.answer ? [['Customer reply to email', `${I.answer === 'proceed' ? 'Yes, proceed' : 'No, cancel'} (${fDT(I.answer_at)})`]] : []),
    ])
  }

  // ── Worker ──
  section('Assigned worker')
  kv(W ? [
    ...(W.code ? [['Worker number', W.code]] : []),
    ['Name', W.name], ['Specialization', W.specialization], ['Email', W.email], ['Mobile', W.mobile],
    ['How assigned', J.assigned_by === 'worker' ? 'Accepted the job offer' : J.assigned_by === 'admin' ? 'Assigned by the admin' : '-'],
  ] : [['Worker', 'No worker assigned']])

  // ── Timeline ──
  section('Timeline')
  const events = [
    [J.created_at, 'Job order created'],
    [J.offered_at, 'Job offered to matching workers'],
    [J.accepted_at, J.assigned_by === 'worker' ? 'Worker accepted the job' : 'Worker assigned by the admin'],
    [J.started_at, 'Work started (first progress photo)'],
    [J.issue_at, `Customer reported something still to do${J.issue_note ? `: "${J.issue_note}"` : ''}`],
    [J.finished_at, 'Worker marked the job as finished'],
    [J.completed_at, `Job confirmed complete${J.completed_by ? ` by the ${(WHO[J.completed_by] || J.completed_by).toLowerCase()}` : ''}`],
  ].filter(e => e[0]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  autoTable(doc, {
    startY: y, margin: { left: M, right: M, top: 50, bottom: 50 }, theme: 'grid',
    styles: { font: 'helvetica', fontSize: 9.5, cellPadding: 6, textColor: [30, 41, 59], lineColor: LINE, lineWidth: 0.5 },
    headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 170 } },
    head: [['Date and time', 'What happened']],
    body: events.length ? events.map(e => [fDT(e[0]), e[1]]) : [['-', 'No events yet']],
  })
  y = doc.lastAutoTable.finalY + 22

  // ── Completion ──
  section('Completion')
  kv([
    ['Finished by worker', fDT(J.finished_at)],
    ['Worker\'s final note', J.finish_note],
    ['Confirmed complete', fDT(J.completed_at)],
    ['Confirmed by', WHO[J.completed_by] || J.completed_by],
  ])
  if (J.finish_photo) {
    need(250)
    text('Final photo', M, y, { size: 10, bold: true, color: SLATE }); y += 8
    y += image(J.finish_photo, M, y, CW * 0.6, 230) + 22
  }

  // ── Site visits ──
  section(`Site visits (${visits.length})`)
  if (!visits.length) { text('No site visits for this job order.', M, y + 10, { color: SLATE }); y += 30 }
  visits.forEach((s, i) => {
    need(120)
    text(`${i + 1}. ${TYPE[s.type] || 'Site visit'}${s.code ? `  (${s.code})` : ''}`, M, y + 10, { size: 10.5, bold: true }); y += 18
    kv([
      ['Date', fShort(s.start_time)],
      ['Time', `${fTime(s.start_time)} - ${fTime(s.end_time)}`],
      ['Status', s.status === 'Scheduled' ? 'Planned' : s.status],
      ['Worker', s.worker],
      ...(s.notes ? [['Notes from the admin', s.notes]] : []),
      ['Worker checked in', s.checkin_at ? fDT(s.checkin_at) : 'No'],
      ...(s.checkin_note ? [['Worker\'s visit note', s.checkin_note]] : []),
      ['Customer confirmed the visit', s.customer_answer === 'yes' ? `Yes, the worker came (${fDT(s.customer_answer_at)})`
        : s.customer_answer === 'no' ? `No, nobody came (${fDT(s.customer_answer_at)})` : 'No answer'],
    ])
    if (s.checkin_photo) {
      need(230); y -= 10
      text('Check-in photo', M, y, { size: 9.5, bold: true, color: SLATE }); y += 8
      y += image(s.checkin_photo, M, y, CW * 0.5, 200) + 22
    }
  })

  // ── Progress photos: 2 per row, with the date under each ──
  newPage()
  text(`Progress photos (${photos.length})`, M, y, { size: 12, bold: true, color: EMERALD })
  doc.setDrawColor(...EMERALD); doc.setLineWidth(1); doc.line(M, y + 5, M + CW, y + 5)
  y += 22
  if (!photos.length) text('No progress photos were uploaded.', M, y + 4, { color: SLATE })
  const GAP = 16, BW = (CW - GAP) / 2, BH = 220
  for (let i = 0; i < photos.length; i += 2) {
    need(BH + 26)
    let rowH = 0
    photos.slice(i, i + 2).forEach((p, k) => {
      const x = M + k * (BW + GAP)
      const h = p.image ? image(p.image, x, y, BW, BH) : 0
      if (!h) { doc.setDrawColor(...LINE); doc.rect(x, y, BW, 60); text('Photo not available', x + 10, y + 34, { size: 9, color: MUTED }) }
      text(`Day ${i + k + 1} · ${fShort(p.date)}`, x, y + (h || 60) + 13, { size: 9, color: SLATE })
      rowH = Math.max(rowH, (h || 60) + 13)
    })
    y += rowH + 18
  }

  // ── Footer on every page ──
  const pages = doc.getNumberOfPages()
  const when = new Date().toLocaleString('en-PH', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    text(`${v(J.code)} · Generated from SkillConnect on ${when}`, M, PH - 24, { size: 8.5, color: MUTED })
    text(`Page ${i} of ${pages}`, PW - M, PH - 24, { size: 8.5, color: MUTED, align: 'right' })
  }

  return { doc, fileName: `${J.code || 'job-order'}-report.pdf` }
}

/** "Download PDF": saves the report on this computer. */
export async function downloadJobOrderPdf(jo) {
  const { doc, fileName } = await buildJobOrderPdf(jo)
  doc.save(fileName)
}

/** The same report as a file, ready to upload (used by "Send report to client"). */
export async function makeJobOrderPdfFile(jo) {
  const { doc, fileName } = await buildJobOrderPdf(jo)
  return new File([doc.output('blob')], fileName, { type: 'application/pdf' })
}