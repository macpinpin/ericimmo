// Ouvre une page web dans un vrai navigateur (Chromium sans écran) pour
// récupérer son contenu une fois les scripts exécutés : beaucoup de portails
// (SAFTI / eGO, Imovirtual…) chargent prix, surfaces et photos après coup.
// Utilisé uniquement côté serveur (route /api/import-listing).

import chromium from '@sparticuz/chromium'
import puppeteer, { type Browser } from 'puppeteer-core'
import { isIP } from 'node:net'

export type RenderedPage = {
  html: string
  finalUrl: string
  /** Images vues dans la page rendue (src, srcset, data-*, fonds CSS), dans l'ordre d'apparition. */
  images: string[]
}

function isPrivateHost(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase()
  if (h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.internal') || h.endsWith('.local')) return true
  if (!isIP(h)) return false
  if (h.includes(':')) return h === '::1' || h.startsWith('fe80:') || h.startsWith('fc') || h.startsWith('fd')
  const [a, b] = h.split('.').map(Number)
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

async function launch(): Promise<Browser> {
  // En local, CHROMIUM_PATH peut pointer vers un Chromium déjà installé.
  const executablePath = process.env.CHROMIUM_PATH || await chromium.executablePath()
  return puppeteer.launch({
    executablePath,
    args: process.env.CHROMIUM_PATH
      ? ['--no-sandbox', '--disable-dev-shm-usage', ...(process.env.HTTPS_PROXY ? [`--proxy-server=${process.env.HTTPS_PROXY}`] : [])]
      : chromium.args,
    headless: true,
    defaultViewport: { width: 1366, height: 900 },
  })
}

export async function renderPage(url: string, opts: { timeoutMs?: number; userAgent: string }): Promise<RenderedPage> {
  const timeoutMs = opts.timeoutMs ?? 25000
  const browser = await launch()
  try {
    const page = await browser.newPage()
    await page.setUserAgent(opts.userAgent)
    await page.setExtraHTTPHeaders({ 'Accept-Language': 'pt-PT,pt;q=0.9,fr;q=0.8,en;q=0.7' })
    await page.setRequestInterception(true)
    page.on('request', req => {
      try {
        const u = new URL(req.url())
        const blockedType = ['media', 'font'].includes(req.resourceType())
        if ((u.protocol !== 'http:' && u.protocol !== 'https:' && u.protocol !== 'data:') || isPrivateHost(u.hostname) || blockedType) {
          req.abort().catch(() => {})
          return
        }
      } catch { req.abort().catch(() => {}); return }
      req.continue().catch(() => {})
    })

    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs })
    const status = res?.status() ?? 0
    if (status === 403 || status === 429 || status === 503) {
      throw new Error(`Ce site bloque les accès automatisés (erreur ${status}) — remplissez le formulaire à la main.`)
    }
    // Laisse les scripts charger les données (prix, surfaces, galerie de photos)
    await page.waitForNetworkIdle({ idleTime: 1200, timeout: 12000 }).catch(() => {})
    // Fait défiler pour déclencher le chargement des photos « paresseuses »
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight && y < 15000; y += 900) {
        window.scrollTo(0, y)
        await new Promise(r => setTimeout(r, 120))
      }
      window.scrollTo(0, 0)
    }).catch(() => {})
    await page.waitForNetworkIdle({ idleTime: 800, timeout: 5000 }).catch(() => {})

    const images = await page.evaluate(() => {
      const out: string[] = []
      const add = (u: string | null | undefined) => {
        if (!u) return
        try { const abs = new URL(u.trim().split(/\s+/)[0], location.href).href; if (/^https?:/.test(abs)) out.push(abs) } catch { /* ignore */ }
      }
      document.querySelectorAll('img').forEach(img => {
        const best = img.srcset ? img.srcset.split(',').map(s => s.trim()).pop() : ''
        add(best || img.currentSrc || img.src)
        add(img.getAttribute('data-src')); add(img.getAttribute('data-lazy')); add(img.getAttribute('data-original'))
      })
      document.querySelectorAll('source[srcset]').forEach(s => add((s.getAttribute('srcset') || '').split(',').map(x => x.trim()).pop()))
      document.querySelectorAll<HTMLElement>('[style*="background"]').forEach(el => {
        const m = el.style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)
        if (m) add(m[1])
      })
      document.querySelectorAll('a[href]').forEach(a => { const h = a.getAttribute('href') || ''; if (/\.(jpe?g|png|webp)(\?|$)/i.test(h)) add(h) })
      return out
    })

    return { html: await page.content(), finalUrl: page.url(), images: [...new Set(images)] }
  } finally {
    await browser.close().catch(() => {})
  }
}
