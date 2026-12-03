// Choix des photos d'une annonce parmi toutes les images d'une page :
// dédoublonnage des tailles, meilleure résolution, galerie principale.

const SIZE_SEGMENT = /^[A-Za-z]?\d{2,4}x\d{2,4}[A-Za-z]?$/

function parts(u: string) {
  try { const x = new URL(u); return { host: x.hostname, segs: x.pathname.split('/') } } catch { return null }
}

/** Surface approximative indiquée dans l'URL (ex. Z1280x960, -800x600.jpg), 0 si inconnue. */
function sizeScore(u: string) {
  const m = [...u.matchAll(/(\d{2,4})x(\d{2,4})/g)].pop()
  return m ? Number(m[1]) * Number(m[2]) : 0
}

/** Même image servie en plusieurs tailles → même clé. */
export function imageKey(u: string) {
  const p = parts(u)
  if (!p) return u
  const path = p.segs.filter(s => !SIZE_SEGMENT.test(s)).join('/')
    .replace(/[-_.](?:\d{2,4}x\d{2,4}|xs|sm|md|lg|xl|thumb|small|medium|large)(?=\.)/gi, '')
  return (p.host + path).toLowerCase()
}

/** Dossier de l'image, sans les segments de taille. */
function galleryDir(u: string) {
  const p = parts(u)
  if (!p) return u
  return p.host + p.segs.slice(0, -1).filter(s => !SIZE_SEGMENT.test(s)).join('/')
}

/** Certaines plateformes servent une version plus grande en changeant le segment de taille. */
function upgrade(u: string) {
  if (/(^|\.)images\.egorealestate\.com$/i.test(parts(u)?.host || '')) return u.replace(/\/Z\d{2,4}x\d{2,4}\//, '/Z1280x960/')
  return u
}

export function selectListingImages(urls: string[], max = 60): string[] {
  const cleaned = urls.filter(u => /^https?:\/\//i.test(u) && !/\.(svg|gif)(\?|$)/i.test(u) && !/logo|icon|sprite|avatar|flag|placeholder|banner/i.test(u))

  // Dédoublonnage : garde l'ordre d'apparition, mais la plus grande taille
  const order: string[] = []
  const best = new Map<string, string>()
  for (const u of cleaned) {
    const k = imageKey(u)
    const cur = best.get(k)
    if (!cur) { order.push(k); best.set(k, u) } else if (sizeScore(u) > sizeScore(cur)) best.set(k, u)
  }
  const unique = order.map(k => upgrade(best.get(k)!))

  // Galerie principale : si la plupart des images partagent un dossier
  // (ex. …/P31000279/Tphoto/), on écarte le reste (biens similaires, logos…)
  const counts = new Map<string, number>()
  for (const u of unique) counts.set(galleryDir(u), (counts.get(galleryDir(u)) || 0) + 1)
  const [dir, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0] || ['', 0]
  const gallery = n >= 4 ? unique.filter(u => galleryDir(u) === dir) : unique
  return gallery.slice(0, max)
}
