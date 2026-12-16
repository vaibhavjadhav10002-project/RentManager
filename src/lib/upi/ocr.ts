// Free, on-device "AI check" of a payment screenshot: Tesseract OCR (WebAssembly, runs in the
// browser/WebView — nothing is sent to a paid API). It is ADVISORY ONLY: it can say "this UTR /
// amount appears in the screenshot", it can NOT prove money arrived or detect an edited image.
// Only the owner's approval (after checking the bank/UPI app) can mark rent paid.

declare global { interface Window { Tesseract?: any } }

const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js'
let loader: Promise<void> | null = null
function loadTesseract(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Browser only'))
  if (window.Tesseract) return Promise.resolve()
  if (!loader) {
    loader = new Promise((resolve, reject) => {
      const s = document.createElement('script')
      s.src = TESS_URL
      s.async = true
      s.onload = () => resolve()
      s.onerror = () => { loader = null; reject(new Error('Could not load the text reader. Check your internet connection.')) }
      document.head.appendChild(s)
    })
  }
  return loader
}

/** Reads all text from an image (JPG/PNG blob). First run downloads ~10 MB of OCR data, then it is cached. */
export async function ocrImage(image: Blob, onProgress?: (p: number) => void): Promise<string> {
  await loadTesseract()
  const res = await window.Tesseract.recognize(image, 'eng', {
    logger: (m: any) => { if (m?.status === 'recognizing text') onProgress?.(m.progress ?? 0) },
  })
  return String(res?.data?.text ?? '')
}

export interface ScreenshotCheck {
  readable: boolean
  utrFound: boolean
  /** UTR-looking numbers found in the screenshot (to suggest a correction). */
  utrCandidates: string[]
  amountFound: boolean
  /** null when there is nothing to compare against */
  payeeFound: boolean | null
  status: 'success' | 'failed' | 'pending' | 'unknown'
  verdict: 'match' | 'review' | 'mismatch' | 'unreadable'
}

// OCR confuses look-alike characters; compare after mapping them to the same symbol.
const CONFUSABLE: Record<string, string> = { O: '0', Q: '0', I: '1', L: '1', S: '5', B: '8' }
const squash = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/[OQILSB]/g, c => CONFUSABLE[c])

function amountVariants(amount: number): string[] {
  const whole = Math.round(amount) === amount
  const indian = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: whole ? 0 : 2 }).format(amount)
  const plain = whole ? String(amount) : amount.toFixed(2)
  const out = new Set<string>([indian, plain, amount.toFixed(2), new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2 }).format(amount)])
  return [...out].map(v => v.replace(/[.,]/g, m => `\\${m}`))
}

export function analyzeScreenshot(text: string, input: { utr?: string; amount?: number; upiId?: string | null; payeeName?: string | null }): ScreenshotCheck {
  const upper = text.toUpperCase()
  const compact = text.replace(/\s+/g, ' ')
  const readable = text.replace(/\s/g, '').length >= 25

  const hay = squash(text)
  const utrNorm = input.utr ? squash(input.utr) : ''
  const utrFound = !!utrNorm && hay.includes(utrNorm)

  const tokens = text.toUpperCase().split(/\s+/).map(t => t.replace(/[^A-Z0-9]/g, '')).filter(Boolean)
  const candidates = [...new Set(tokens.filter(t => /^\d{12}$/.test(t) || /^[A-Z]\d{15,21}$/.test(t) || /^[A-Z0-9]{16,22}$/.test(t) && /\d{8,}/.test(t)))]
    .sort((a, b) => Number(/^\d{12}$/.test(b)) - Number(/^\d{12}$/.test(a))) // plain 12-digit UPI ref first
    .slice(0, 3)

  let amountFound = false
  if (input.amount && input.amount > 0) {
    const re = new RegExp(`(?<![0-9])(?:[₹%€]|RS\\.?|INR|2|3)?\\s?(?:${amountVariants(input.amount).join('|')})(?![0-9])`, 'i')
    amountFound = re.test(compact)
  }

  let payeeFound: boolean | null = null
  const lower = text.toLowerCase().replace(/\s+/g, '')
  const needles: string[] = []
  if (input.upiId) { needles.push(input.upiId.toLowerCase()); const local = input.upiId.split('@')[0].toLowerCase(); if (local.length >= 4) needles.push(local) }
  if (input.payeeName) input.payeeName.toLowerCase().split(/\s+/).filter(w => w.length >= 4).forEach(w => needles.push(w))
  if (needles.length) payeeFound = needles.some(n => lower.includes(n.replace(/\s+/g, '')))

  let status: ScreenshotCheck['status'] = 'unknown'
  if (/FAIL|DECLIN|UNSUCCESS|REJECT/.test(upper)) status = 'failed'
  else if (/PENDING|PROCESSING|IN PROGRESS/.test(upper)) status = 'pending'
  else if (/SUCCESS|COMPLETED|PAID|SENT|DEBITED/.test(upper)) status = 'success'

  let verdict: ScreenshotCheck['verdict']
  if (!readable) verdict = 'unreadable'
  else if (status === 'failed') verdict = 'mismatch'
  else if (utrNorm && !utrFound && candidates.length > 0 && !candidates.some(c => squash(c) === utrNorm)) verdict = 'mismatch'
  else if (utrFound && amountFound && payeeFound !== false && status !== 'pending') verdict = 'match'
  else verdict = 'review'

  return { readable, utrFound, utrCandidates: candidates, amountFound, payeeFound, status, verdict }
}
