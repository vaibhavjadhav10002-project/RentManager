import { formatDate } from '@/lib/utils'
import { savePdf } from '@/lib/native/share'
import type { MoveInChecklist } from '@/lib/moveIn/api'

/** Move-in inventory report (text; photo count per item). Same jsPDF stack as the other documents. */
export async function generateMoveInPDF(data: { propertyName: string; tenantName: string; checklist: MoveInChecklist }) {
  const { default: jsPDF } = await import('jspdf')
  const { default: autoTable } = await import('jspdf-autotable')
  const c = data.checklist
  const doc = new jsPDF()
  const w = doc.internal.pageSize.getWidth()

  doc.setFontSize(18).setFont('helvetica', 'bold')
  doc.text('Move-in Inventory Checklist', w / 2, 20, { align: 'center' })
  doc.setFontSize(10).setFont('helvetica', 'normal').setTextColor(120)
  doc.text(`Generated on ${formatDate(new Date())}`, w / 2, 27, { align: 'center' })
  doc.setTextColor(0)

  autoTable(doc, {
    startY: 34, theme: 'plain', styles: { fontSize: 10, cellPadding: 1.5 },
    body: [
      ['Property', data.propertyName], ['Tenant', data.tenantName], ['Room', c.room_label ?? '—'],
      ['Status', c.status === 'acknowledged' ? `Acknowledged by tenant on ${formatDate(c.acknowledged_at!)}` : c.status === 'shared' ? 'Shared — awaiting tenant acknowledgement' : 'Draft'],
    ],
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 35 } },
  })

  autoTable(doc, {
    startY: (doc as any).lastAutoTable.finalY + 6,
    head: [['#', 'Item', 'Qty', 'Condition', 'Notes', 'Photos', 'Tenant remark']],
    body: c.items.map((it, i) => [i + 1, it.name, it.quantity, it.condition.toUpperCase(), it.notes ?? '', it.photo_paths.length ? `${it.photo_paths.length}` : '—', c.tenant_remarks?.[it.id] ?? '']),
    headStyles: { fillColor: [241, 90, 36] },
    styles: { fontSize: 9, cellPadding: 2 },
    columnStyles: { 0: { cellWidth: 8 }, 2: { cellWidth: 12 }, 5: { cellWidth: 14 } },
  })

  let y = (doc as any).lastAutoTable.finalY + 8
  doc.setFontSize(10)
  if (c.owner_notes) { doc.setFont('helvetica', 'bold').text('Owner notes', 14, y); doc.setFont('helvetica', 'normal'); y += 5; const l = doc.splitTextToSize(c.owner_notes, w - 28); doc.text(l, 14, y); y += l.length * 5 + 3 }
  if (c.tenant_note) { doc.setFont('helvetica', 'bold').text('Tenant note', 14, y); doc.setFont('helvetica', 'normal'); y += 5; const l = doc.splitTextToSize(c.tenant_note, w - 28); doc.text(l, 14, y) }

  await savePdf(doc, `Move-in-Checklist-${data.tenantName.replace(/\s+/g, '-')}.pdf`)
}
