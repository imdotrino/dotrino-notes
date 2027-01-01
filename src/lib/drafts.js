// El borrador de lo que se está escribiendo y el almacén todavía no confirmó.
//
// Al cerrar o recargar, el navegador no espera a que el almacén (un iframe) conteste, y en el
// teléfono puede matar la pestaña sin avisar. Por eso cada pulsación deja aquí, de forma
// inmediata, una copia en el `localStorage` de la app; se quita cuando el almacén confirma.
// Va sin cifrar, igual que las notas en el IndexedDB del almacén. Una clave por cuenta y nota:
// lo de una cuenta no se lee desde otra.

const PREFIX = 'notes.draft.'

/**
 * @typedef {object} Draft
 * @property {string} id
 * @property {string} body
 * @property {boolean} pinned
 * @property {number} created
 * @property {number} at     cuándo se escribió por última vez
 */

/** @param {string} profile @param {string} id */
const keyOf = (profile, id) => `${PREFIX}${profile}.${id}`

/** @param {string} key @returns {Draft | null} */
function read (key) {
  const raw = localStorage.getItem(key)
  if (!raw) return null
  const d = JSON.parse(raw)
  if (typeof d?.id !== 'string' || typeof d.body !== 'string' || typeof d.at !== 'number') {
    throw new Error(`bad draft under ${key}`)
  }
  return d
}

/** @param {string} prefix @returns {string[]} */
function keysUnder (prefix) {
  const keys = []
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i)
    if (k?.startsWith(prefix)) keys.push(k)
  }
  return keys
}

/** Lanza si el navegador no deja escribir (cuota o almacenamiento bloqueado).
 * @param {string} profile @param {Draft} draft */
export function keepDraft (profile, draft) {
  localStorage.setItem(keyOf(profile, draft.id), JSON.stringify(draft))
}

/** Los borradores de la cuenta. Uno ilegible se anota y se deja donde está.
 * @param {string} profile @returns {Draft[]} */
export function listDrafts (profile) {
  /** @type {Draft[]} */
  const out = []
  try {
    for (const k of keysUnder(keyOf(profile, ''))) {
      try {
        const d = read(k)
        if (d) out.push(d)
      } catch (e) {
        console.error('[notes] unreadable draft:', e)
      }
    }
  } catch (e) {
    console.error('[notes] drafts unavailable:', e)
  }
  return out
}

/** @param {string} profile @param {string} id */
export function dropDraft (profile, id) {
  try { localStorage.removeItem(keyOf(profile, id)) } catch (e) { console.error('[notes] drop draft:', e) }
}

/**
 * Quita el borrador solo si es exactamente lo que se guardó: si se siguió escribiendo (aquí o en
 * otra pestaña), se queda.
 * @param {string} profile
 * @param {{ id: string, body: string, pinned: boolean }} saved
 */
export function dropSavedDraft (profile, saved) {
  try {
    const d = read(keyOf(profile, saved.id))
    if (d && d.body === saved.body && d.pinned === saved.pinned) dropDraft(profile, saved.id)
  } catch (e) {
    console.error('[notes] drop saved draft:', e)
  }
}

/** La cuenta se quitó de este aparato: sus borradores se van con ella. @param {string} profile */
export function dropAllDrafts (profile) {
  try {
    for (const k of keysUnder(keyOf(profile, ''))) localStorage.removeItem(k)
  } catch (e) {
    console.error('[notes] drop drafts:', e)
  }
}

/**
 * Quita los borradores de las cuentas que ya no están en este aparato.
 * @param {string[]} profiles  las que siguen
 */
export function dropDraftsExcept (profiles) {
  const kept = profiles.map((p) => keyOf(p, ''))
  try {
    for (const k of keysUnder(PREFIX)) {
      if (!kept.some((prefix) => k.startsWith(prefix))) localStorage.removeItem(k)
    }
  } catch (e) {
    console.error('[notes] drop drafts of removed accounts:', e)
  }
}
