import { formatDate, formatINR } from '@/lib/utils'
import { savePdf } from '@/lib/native/share'
import { signedUrl, type RegisterRow, type Stay, type RegisterEvent } from './api'
import { idTypeLabel, maskId } from './consent'

async function toDataUrl(path: string | null | undefined): Promise<string | null> {
  if (!path || path.toLowerCase().endsWith('.pdf')) return null
  try {
    const url = await signedUrl(path, 120)
    if (!url) return null
    const blob = await (await fetch(url)).blob()
    return await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(blob) })
  } catch { return null }
}

const EVENT_LABEL: Record<string, string> = {
  check_in: 'Checked in', check_out: 'Checked out', room_change: 'Room changed', details_updated: 'Details updated',
  consent_recorded: 'Consent recorded', document_added: 'Document added', document_removed: 'Document removed', record_downloaded: 'Record downloaded',
}

/** Complete individual tenant record. ID images are only embedded when the owner explicitly asks. */
export async function generateTenantRecordPDF(d: {
  propertyName: string; tenant: any; register: RegisterRow | null; stays: Stay[]; events: RegisterEvent[]; payments: any[]; includeIdImages: boolean
}) {
  const { default: jsPDF } = await import('jspdf')
  const { default: autoTable } = await import('jspdf-autotable')
  const t = d.tenant, r = d.register
  const doc = new jsPDF()
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()

  const [photo, idFront, idBack] = await Promise.all([
    toDataUrl(r?.photo_path),
    d.includeIdImages ? toDataUrl(r?.id_proof_front_path) : Promise.resolve(null),
    d.includeIdImages ? toDataUrl(r?.id_proof_back_path) : Promise.resolve(null),
  ])

  // Header band
  doc.setFillColor(241, 90, 36).rect(0, 0, W, 26, 'F')
  doc.setTextColor(255).setFont('helvetica', 'bold').setFontSize(17).text('Digital Tenant Register', 14, 12)
  doc.setFont('helvetica', 'normal').setFontSize(10).text(`${d.propertyName} — Tenant record`, 14, 19)
  doc.setTextColor(0)

  if (photo) { try { doc.addImage(photo, 'JPEG', W - 14 - 30, 32, 30, 38) } catch { /* ignore bad image */ } }
  doc.setFont('helvetica', 'bold').setFontSize(15).text(t.name ?? '—', 14, 38)
  const status = t.status === 'left' ? 'CHECKED OUT' : t.status === 'leaving' ? 'ACTIVE (serving notice)' : 'ACTIVE'
  doc.setFontSize(10).setFont('helvetica', 'normal').setTextColor(110).text(`Status: ${status}   ·   Generated ${formatDate(new Date())}`, 14, 45).setTextColor(0)

  const row = (k: string, v: string) => [k, v || '—']
  const section = (title: string, rows: string[][], startY: number) => {
    autoTable(doc, {
      startY, head: [[title, '']], body: rows, theme: 'grid',
      headStyles: { fillColor: [241, 90, 36], fontSize: 10 }, styles: { fontSize: 9.5, cellPadding: 2 },
      columnStyles: { 0: { cellWidth: 52, fontStyle: 'bold' } }, margin: { right: photo ? 50 : 14, left: 14 },
    })
    return (doc as any).lastAutoTable.finalY + 6
  }
  const sectionFull = (title: string, rows: string[][], startY: number) => {
    autoTable(doc, { startY, head: [[title, '']], body: rows, theme: 'grid', headStyles: { fillColor: [241, 90, 36], fontSize: 10 }, styles: { fontSize: 9.5, cellPadding: 2 }, columnStyles: { 0: { cellWidth: 52, fontStyle: 'bold' } } })
    return (doc as any).lastAutoTable.finalY + 6
  }

  let y = section('Personal details', [
    row('Mobile', t.phone), row('Email', t.email ?? ''), row('Date of birth', t.date_of_birth ? formatDate(t.date_of_birth) : ''),
    row('Occupation', [r?.occupation, r?.organisation].filter(Boolean).join(' — ')), row('Permanent address', t.permanent_address ?? ''),
  ], 50)
  y = Math.max(y, 78)
  y = sectionFull('Emergency contact', [row('Name', t.emergency_contact_name ?? ''), row('Mobile', t.emergency_contact ?? '')], y)
  y = sectionFull('Tenancy', [
    row('Room / bed', `${t.room?.room_number ? 'Room ' + t.room.room_number : '—'}${t.bed_label ? ' · ' + t.bed_label : ''}`),
    row('Check-in date', t.joining_date ? formatDate(t.joining_date) : ''), row('Check-out date', t.status === 'left' && t.leaving_date ? formatDate(t.leaving_date) : t.leaving_date ? `${formatDate(t.leaving_date)} (planned)` : ''),
    row('Monthly rent', formatINR(Number(t.monthly_rent ?? 0))), row('Security deposit', `${formatINR(Number(t.deposit_amount ?? 0))} (paid ${formatINR(Number(t.deposit_paid ?? 0))}, refunded ${formatINR(Number(t.deposit_refunded ?? 0))})`),
  ], y)
  y = sectionFull('Identity proof & consent', [
    row('ID type', idTypeLabel(r?.id_proof_type)), row('ID number (masked)', maskId(r?.id_proof_type, r?.id_number_last4)),
    row('Documents on file', [r?.photo_path ? 'Photo' : '', r?.id_proof_front_path ? 'ID front' : '', r?.id_proof_back_path ? 'ID back' : ''].filter(Boolean).join(', ')),
    row('Consent', r?.consent_given ? `Given on ${formatDate(r.consent_at!)} by "${r.consent_signed_name}" (policy ${r.consent_version})` : 'NOT RECORDED'),
  ], y)

  if (d.stays.length) {
    autoTable(doc, {
      startY: y, head: [['Check-in', 'Check-out', 'Room', 'Reason / note']],
      body: d.stays.map(s => [formatDate(s.check_in_date), s.check_out_date ? formatDate(s.check_out_date) : 'Current', `${s.room_label ? 'Room ' + s.room_label : '—'}${s.bed_label ? ' · ' + s.bed_label : ''}`, s.check_out_reason ?? '']),
      headStyles: { fillColor: [241, 90, 36] }, styles: { fontSize: 9, cellPadding: 2 }, theme: 'grid',
    })
    y = (doc as any).lastAutoTable.finalY + 6
  }

  const paid = d.payments.filter(p => p.approval_status === 'approved')
  if (paid.length) {
    autoTable(doc, {
      startY: y, head: [['Date', 'Type', 'For', 'Method', 'Amount']],
      body: paid.slice(0, 40).map(p => [formatDate(p.payment_date), p.type, p.for_month ?? '—', String(p.method).replace('_', ' '), formatINR(Number(p.amount_received))]),
      headStyles: { fillColor: [241, 90, 36] }, styles: { fontSize: 9, cellPadding: 2 }, theme: 'grid',
    })
    y = (doc as any).lastAutoTable.finalY + 6
  }

  if (d.events.length) {
    autoTable(doc, {
      startY: y, head: [['When', 'Activity']],
      body: d.events.slice(0, 25).map(e => [new Date(e.created_at).toLocaleString('en-IN'), EVENT_LABEL[e.event_type] ?? e.event_type]),
      headStyles: { fillColor: [90, 90, 90] }, styles: { fontSize: 8.5, cellPadding: 1.8 }, theme: 'striped', columnStyles: { 0: { cellWidth: 55 } },
    })
  }

  if (idFront || idBack) {
    doc.addPage()
    doc.setFont('helvetica', 'bold').setFontSize(12).text('Attached ID document (confidential)', 14, 18)
    let iy = 26
    for (const img of [idFront, idBack]) {
      if (!img) continue
      try { doc.addImage(img, 'JPEG', 14, iy, 120, 80) } catch { /* skip */ }
      iy += 88
    }
  }

  // Footer on every page
  const pages = doc.getNumberOfPages()
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i)
    doc.setFont('helvetica', 'normal').setFontSize(7.5).setTextColor(120)
    doc.text('Confidential — Digital record-keeping document. This is NOT an official police verification certificate.', W / 2, H - 8, { align: 'center' })
    doc.text(`Page ${i} of ${pages}`, W - 14, H - 8, { align: 'right' })
  }
  await savePdf(doc, `Tenant-Record-${String(t.name ?? 'tenant').replace(/\s+/g, '-')}.pdf`)
}
