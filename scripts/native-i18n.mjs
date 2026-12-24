// Los textos de las versiones NATIVAS salen de los de la PWA (src/i18n.js), que va delante
// (CONVENCIONES §16.1): una sola fuente y ninguna traducción copiada a mano. Se aplanan a
// `seccion.clave` (`list.new`, `sync.off.not-paired`) y se escribe el mismo i18n.json para
// Android (assets) y para iOS (recurso del bundle).
//
//   node scripts/native-i18n.mjs
import { writeFileSync } from 'node:fs'
import { messages } from '../src/i18n.js'

/**
 * Dónde se escribe el i18n.json de cada plataforma, relativo a este archivo.
 * @type {string[]}
 */
export const TARGETS = ['../android/app/src/main/assets/i18n.json', '../ios/Notes/i18n.json']

/**
 * Aplana un diccionario en `out`: `{ list: { new: 'x' } }` → `{ 'list.new': 'x' }`.
 * @param {Record<string, unknown>} o
 * @param {string} prefix  '' en la raíz
 * @param {Record<string, string>} out
 * @returns {Record<string, string>} el mismo `out`
 */
function flatten (o, prefix, out) {
  for (const [k, v] of Object.entries(o)) {
    const key = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') out[key] = v
    else if (v && typeof v === 'object') flatten(/** @type {Record<string, unknown>} */ (v), key, out)
    else throw new Error(`i18n: ${key} is neither text nor a section`)
  }
  return out
}

/**
 * El i18n.json de las apps nativas. Falla si español e inglés no tienen las mismas claves.
 * @returns {string} el JSON, con salto de línea final
 */
export function build () {
  /** @type {Record<string, Record<string, string>>} */
  const out = {}
  for (const [lang, dict] of Object.entries(messages)) out[lang] = flatten(dict, '', {})
  const es = Object.keys(out.es).sort().join('|'), en = Object.keys(out.en).sort().join('|')
  if (es !== en) throw new Error('i18n: es and en do not have the same keys')
  return JSON.stringify(out, null, 1) + '\n'
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const text = build()
  for (const t of TARGETS) writeFileSync(new URL(t, import.meta.url), text)
  console.log(`i18n.json → ${TARGETS.join(', ')}`)
}

