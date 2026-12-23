import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { fmtDate } from '../../../shared/dates'
import { describeChange, fmtDeadline, type LineChange, type OrderLine } from '../../../shared/orders'

/**
 * The warehouse pick list as a printable PDF (US Letter), attached to every order email and downloadable from the
 * Warehouse page (Dustin, Dec 15, 2026). One line per item with a box to tick, grouped by section, then the shop's
 * note and sign-off lines for whoever picks, checks and delivers it.
 */
export interface PickList {
  orderId: number
  storeName: string
  deliveryDate: string
  sentBy: string
  sentAt: number
  late: boolean
  deadlineAt: number
  note: string | null
  lines: OrderLine[]
  changes?: LineChange[] // an updated order: what changed since the last pick list
  deliveryNote?: string // e.g. "Moved from Tue, Dec 22"
}

// The built-in PDF fonts only cover Latin-1 (WinAnsi); swap the few other characters Crew uses.
const safe = (s: string) =>
  s
    .replace(/→/g, '->')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '?')

const W = 612
const H = 792
const M = 50
const INK = rgb(0.1, 0.1, 0.1)
const MUTED = rgb(0.42, 0.42, 0.42)
const LINE = rgb(0.8, 0.8, 0.8)
const RED = rgb(0.72, 0.16, 0.16)

export const pickListPdf = (p: PickList, tz: string) => pickListsPdf([p], `Pick list - ${p.storeName} - ${fmtDate(p.deliveryDate, true)}`, tz)

/** Several orders in one PDF, each starting on its own page (Print all on the Warehouse page). */
export async function pickListsPdf(list: PickList[], title: string, tz: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.setTitle(safe(title))
  doc.setCreator('Crew')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  for (const p of list) drawPickList(doc, font, bold, p, tz)
  return doc.save()
}

function drawPickList(doc: PDFDocument, font: PDFFont, bold: PDFFont, p: PickList, tz: string) {
  let page = doc.addPage([W, H])
  let y = H - M
  let pageNo = 1

  const text = (s: string, x: number, size: number, f: PDFFont = font, color = INK, pg: PDFPage = page) => pg.drawText(safe(s), { x, y, size, font: f, color })
  const wrap = (s: string, size: number, width: number, f: PDFFont = font) => {
    const out: string[] = []
    for (const para of safe(s).split('\n')) {
      let line = ''
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word
        if (f.widthOfTextAtSize(next, size) > width && line) {
          out.push(line)
          line = word
        } else line = next
      }
      out.push(line)
    }
    return out
  }
  const footer = () => {
    const s = `${p.storeName} · order #${p.orderId} · page ${pageNo}`
    page.drawText(safe(s), { x: M, y: 30, size: 8, font, color: MUTED })
  }
  const room = (need: number) => {
    if (y - need >= M + 20) return
    footer()
    page = doc.addPage([W, H])
    pageNo++
    y = H - M
    text(`${p.storeName} · ${fmtDate(p.deliveryDate, true)} (continued)`, M, 10, bold, MUTED)
    y -= 22
  }

  // Header
  text(p.changes ? 'UPDATED PICK LIST' : 'PICK LIST', M, 11, bold, p.changes ? RED : MUTED)
  y -= 26
  text(p.storeName, M, 22, bold)
  y -= 24
  text(`Deliver: ${fmtDate(p.deliveryDate, true)}`, M, 14, bold)
  if (p.deliveryNote) text(p.deliveryNote, M + 200, 10, font, MUTED)
  y -= 18
  text(`Order #${p.orderId} · ${p.changes ? 'changed' : 'sent'} by ${p.sentBy}, ${fmtDeadline(p.sentAt, tz)}`, M, 10, font, MUTED)
  y -= 14
  if (p.late) {
    text(`LATE: sent after the ${fmtDeadline(p.deadlineAt, tz)} deadline`, M, 10, bold, RED)
    y -= 14
  }
  y -= 6
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 1, color: INK })
  y -= 20

  if (p.changes?.length) {
    text('CHANGES SINCE THE LAST PICK LIST', M, 9, bold, RED)
    y -= 14
    for (const c of p.changes) {
      room(14)
      text(describeChange(c), M + 10, 10)
      y -= 14
    }
    y -= 10
  }

  // Lines by section
  const byCat = new Map<string, OrderLine[]>()
  for (const l of p.lines) byCat.set(l.category ?? 'Other', [...(byCat.get(l.category ?? 'Other') ?? []), l])
  for (const [cat, lines] of byCat) {
    room(40)
    text(cat.toUpperCase(), M, 9, bold, MUTED)
    y -= 6
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.5, color: LINE })
    y -= 16
    for (const l of lines) {
      room(20)
      page.drawRectangle({ x: M, y: y - 2, width: 11, height: 11, borderColor: INK, borderWidth: 1 })
      const q = String(l.quantity)
      text(q, M + 52 - bold.widthOfTextAtSize(q, 12), 12, bold)
      text(l.name, M + 64, 12)
      text(l.unit, M + 64 + font.widthOfTextAtSize(safe(l.name), 12) + 8, 10, font, MUTED)
      y -= 6
      page.drawLine({ start: { x: M + 20, y }, end: { x: W - M, y }, thickness: 0.3, color: LINE })
      y -= 12
    }
    y -= 4
  }

  const units = p.lines.reduce((a, l) => a + l.quantity, 0)
  room(20)
  text(`${p.lines.length} item${p.lines.length === 1 ? '' : 's'} · ${units} total`, M, 10, bold)
  y -= 22

  if (p.note) {
    const lines = wrap(p.note, 10, W - 2 * M - 20)
    room(22 + lines.length * 13)
    text('NOTE FROM THE SHOP', M, 9, bold, MUTED)
    y -= 15
    for (const l of lines) {
      text(l, M + 10, 10)
      y -= 13
    }
    y -= 10
  }

  // Sign-off: fits above the footer when there's any room left.
  y -= 14
  if (y - 14 < 42) room(1000)
  const cols = ['Picked by', 'Checked by', 'Delivered by']
  const colW = (W - 2 * M) / 3
  cols.forEach((label, i) => {
    const x = M + i * colW
    page.drawLine({ start: { x, y }, end: { x: x + colW - 16, y }, thickness: 0.5, color: INK })
    page.drawText(label, { x, y: y - 11, size: 8, font, color: MUTED })
  })
  footer()
}

/** Base64 for an email attachment (Workers have btoa but no Buffer). */
export function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
