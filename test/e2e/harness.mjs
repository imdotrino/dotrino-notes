// Lo común de las pruebas de navegador. Sin red: la app (dist/), la identidad y el almacén de
// verdad se sirven desde disco a un Chromium sin ventana con perfil propio y vacío; todo lo demás
// se corta.
import { readFileSync } from 'node:fs'
import { join, normalize, extname, resolve } from 'node:path'
import { pathToFileURL, fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../..', import.meta.url))
const SITES = {
  'notes.dotrino.com': join(root, 'dist'),
  'id.dotrino.com': join(root, 'node_modules/@dotrino/identity/vault'),
  'store.dotrino.com': join(root, 'node_modules/@dotrino/store/store'),
}
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
export const URL_APP = 'https://notes.dotrino.com/'

/** @param {string} [playwrightDir] carpeta del paquete playwright */
export async function launch (playwrightDir) {
  const playwright = await import(pathToFileURL(resolve(playwrightDir || 'node_modules/playwright', 'index.mjs')).href)
  return playwright.chromium.launch({ headless: true })
}

/**
 * Un navegador vacío con el ecosistema servido desde disco. `pages`: HTML de otros sitios, por
 * dominio; `onSocket`: el proxio simulado (sin él, la conexión se corta).
 */
export async function newContext (browser, { pages = {}, onSocket = (ws) => ws.close() } = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  await context.route('**/*', (route) => {
    const url = new URL(route.request().url())
    if (pages[url.hostname]) return route.fulfill({ body: pages[url.hostname], contentType: 'text/html' })
    const dir = SITES[url.hostname]
    if (!dir) return route.abort()
    const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname
    let body
    try { body = readFileSync(join(dir, normalize(decodeURIComponent(path)))) } catch { return route.fulfill({ status: 404, body: '' }) }
    return route.fulfill({ body, contentType: TYPES[extname(path)] || 'application/octet-stream' })
  })
  await context.routeWebSocket(/.*/, onSocket)
  return context
}

export async function ready (page) {
  await page.getByTestId('editor').waitFor({ timeout: 60000 })
}

export async function open (context) {
  const page = await context.newPage()
  await page.goto(URL_APP)
  await ready(page)
  return page
}

export async function writeNewNote (page, text) {
  const plus = page.getByTestId('empty-new-note')
  await (await plus.count() ? plus : page.getByTestId('new-note')).click()
  await page.getByTestId('editor-body').fill(text)
}

/** El iframe de un pilar dentro de la página. */
export function frameOf (page, host) {
  const frame = page.frames().find((f) => f.url().startsWith(`https://${host}`))
  if (!frame) throw new Error(`no ${host} frame in ${page.url()}`)
  return frame
}

/** Las notas que el almacén tiene en su IndexedDB, de todas las cuentas. */
export function stored (page) {
  return frameOf(page, 'store.dotrino.com').evaluate(() => new Promise((done, fail) => {
    const req = indexedDB.open('cc-store', 1)
    req.onerror = () => fail(req.error)
    req.onsuccess = () => {
      const kv = req.result.transaction('kv').objectStore('kv')
      const keys = kv.getAllKeys()
      const values = kv.getAll()
      values.onsuccess = () => {
        done(values.result.flatMap((v, i) => (String(keys.result[i]).startsWith('threads.') ? v['notes.items'] || [] : [])))
        req.result.close()
      }
    }
  }))
}

/** Los borradores en el `localStorage` de la app. */
export function drafts (page) {
  return page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('notes.draft.')))
}
