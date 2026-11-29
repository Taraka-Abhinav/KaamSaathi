import type { Ledger, Payment, Work } from './ledger'
import { advances, earnings, extra, receivedByWork, stats } from './ledger'
import { dateText, employerName, m } from './ui'
import type { Page } from './ui'

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 15_000)
}

export function exportLedger(ledger: Ledger) {
  download(new Blob([JSON.stringify(ledger, null, 2)], { type: 'application/json' }), 'KaamSaathi-data.json')
}

type Report = Pick<Page, 't' | 'locale' | 'ledger'> & { rows: Work[]; payments: Payment[]; period: string }

function contents({ t, locale, ledger, rows, payments, period }: Report) {
  const received = receivedByWork(ledger.payments)
  const totals = stats(rows, received)
  const format = (amount: number) => m(amount, locale)
  const owner = ledger.profile?.name ?? ''
  const heading = ['KaamSaathi', `${owner} · ${period}`, t('workerReport')]
  const summary = [[t('total'), format(totals.earned)], [t('received'), format(totals.received)],
    [t('pending'), format(totals.pending)], [t('days'), String(totals.days)], [t('hours'), String(totals.hours)],
    [t('overtime'), format(totals.overtime)], [t('average'), format(totals.average)]]
  const work = rows.map((row) => {
    const paid = received.get(row.id) ?? 0
    return [row.date, employerName(ledger.employers, row.employerId, t), row.project, String(row.hours + row.overtimeHours), format(extra(row)), format(earnings(row)), format(paid), format(earnings(row) - paid)]
  })
  const receipts = payments.map((item) => [item.date, employerName(ledger.employers, item.employerId, t), format(item.amount), format(advances([item]))])
  return { heading, summary, work, receipts, workHead: [t('date'), t('employer'), t('project'), t('hours'), t('overtime'), t('total'), t('received'), t('pending')], receiptsHead: [t('date'), t('employer'), t('received'), t('advances')] }
}

export function reportCSV(report: Report) {
  const { heading, summary, work, receipts, workHead, receiptsHead } = contents(report)
  const escape = (value: string) => {
    const safe = /^[\s\uFEFF]*[=+\-@\t\r\n]/u.test(value) ? `'${value}` : value
    return `"${safe.replaceAll('"', '""')}"`
  }
  const rows = [...heading.map((line) => [line]), [], ...summary, [], workHead, ...work, [], [report.t('paymentHistory')], receiptsHead, ...receipts]
  return new Blob(['\ufeff', rows.map((row) => row.map(escape).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
}

// Canvas uses the browser's font shaping for Marathi, Bengali, Telugu and Tamil.
export async function reportPDF(report: Report) {
  await document.fonts.ready
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
  const { heading, summary, work, receipts } = contents(report)
  const canvas = document.createElement('canvas')
  canvas.width = 1190
  canvas.height = 1684
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('failed')
  ctx.scale(2, 2)
  let y = 54
  let page = 0
  const font = getComputedStyle(document.body).fontFamily
  function reset() {
    ctx!.fillStyle = '#fff'; ctx!.fillRect(0, 0, 595, 842)
    y = 54
  }
  function flush() {
    if (page++) pdf.addPage()
    pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, 595, 842, undefined, 'FAST')
  }
  function line(value: string, size = 12, bold = false, after = 0) {
    ctx!.font = `${bold ? '700' : '400'} ${size}px ${font}`
    ctx!.fillStyle = bold ? '#065f46' : '#0f172a'
    const words = value.split(/\s+/)
    let current = ''
    function paint(fragment: string) {
      if (y > 790) { flush(); reset(); ctx!.fillStyle = bold ? '#065f46' : '#0f172a' }
      ctx!.fillText(fragment, 44, y, 507); y += size * 1.52
    }
    for (const word of words) {
      const combined = current ? `${current} ${word}` : word
      if (current && ctx!.measureText(combined).width > 507) { paint(current); current = word } else current = combined
    }
    if (current) paint(current)
    y += after
  }
  reset()
  line(heading[0], 27, true, 8); line(heading[1], 14, true); line(heading[2], 11, false, 15)
  for (const pair of summary) line(pair.join(' · '), 12)
  line(report.t('history'), 17, true, 6)
  work.forEach((row, index) => {
    const workDate = dateText(report.rows[index].date, report.locale, { year: 'numeric', month: 'short', day: 'numeric' })
    line([workDate, row[1], row[2], `${row[3]} ${report.t('hoursUnit')}`].filter(Boolean).join(' · '), 12, true)
    line(`${report.t('total')} ${row[5]} · ${report.t('received')} ${row[6]} · ${report.t('pending')} ${row[7]}`, 11, false, 6)
  })
  if (!work.length) line(report.t('noWork'))
  line(report.t('paymentHistory'), 17, true, 6)
  for (const row of receipts) line(`${row[0]} · ${row[1]} · ${row[2]} · ${report.t('advances')} ${row[3]}`, 11, false, 4)
  if (!receipts.length) line(report.t('noPayments'))
  flush()
  return pdf.output('blob')
}
