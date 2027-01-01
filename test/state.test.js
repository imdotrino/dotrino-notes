// El guardado de `src/state.js` con un almacén de mentira que usa las reglas de verdad
// (`core.js` de @dotrino/store). Solo se sustituyen los dos servicios que abren iframes.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import * as core from '../node_modules/@dotrino/store/store/core.js'

const disk = { threads: {}, tombs: {} }
/** `null` = contesta bien; `'lost-reply'` = escribe, pero la respuesta no llega a tiempo. */
let failure = null

const local = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: {
    get length () { return local.size },
    key: (i) => [...local.keys()][i] ?? null,
    getItem: (k) => local.get(k) ?? null,
    setItem: (k, v) => { local.set(k, String(v)) },
    removeItem: (k) => { local.delete(k) },
  },
})

globalThis.__fakeStore = {
  vault: null,
  profileId: 'account-a',
  async importThreads (threads) {
    core.mergeEntries(disk.threads, disk.tombs, structuredClone(threads), { mode: 'merge' })
  },
  async _call (method, { keys }) {
    assert.equal(method, 'getThreadIndexes')
    return core.indexPage(disk.threads, disk.tombs, keys, null, Infinity)
  },
  on () {},
  async listThread (k) { return structuredClone(disk.threads[k] || []) },
  async appendMessage (k, entry) {
    core.writeEntry(disk.threads, disk.tombs, k, structuredClone(entry), { max: 50000, now: Date.now(), newId: () => crypto.randomUUID() })
    if (failure === 'lost-reply') throw new Error('Store timeout for appendMessage')
    return entry
  },
  async removeMessage (k, id) { return { removed: core.removeEntry(disk.threads, disk.tombs, k, id, Date.now()) } },
}

/** Las cuentas que hay en este aparato. */
let accounts = []
globalThis.__fakeIdentity = { listProfiles: async () => accounts.map((id) => ({ id })) }

registerHooks({
  resolve (specifier, context, next) {
    const service = /\/services\/(store|identity)\.js$/.exec(specifier)?.[1]
    if (!service) return next(specifier, context)
    const source = service === 'store'
      ? 'export const getStore = async () => globalThis.__fakeStore'
      : 'export const getIdentity = async () => globalThis.__fakeIdentity'
    return { url: `data:text/javascript,${source}`, shortCircuit: true }
  },
})
const { state, boot, newNote, openNote, editBody, flush, deleteNote, accountIsHere, forgetDrafts } = await import('../src/state.js')

const bodies = () => (disk.threads['notes.items'] || []).map((e) => e.body).sort()

beforeEach(async () => {
  disk.threads = {}
  disk.tombs = {}
  failure = null
  local.clear()
  __fakeStore.profileId = 'account-a'
  accounts = ['account-a', 'account-b']
  state.editor = null
  await boot()
})

test('newNote: what was just typed in the open note is saved first', async () => {
  await newNote()
  editBody('Compras: leche')
  await newNote()
  assert.equal(state.editor.body, '')
  assert.deepEqual(bodies(), ['Compras: leche'])
})

test('newNote: a note that cannot be saved stays open', async () => {
  await newNote()
  const long = 'a'.repeat(100_001)
  editBody(long)
  await newNote()
  assert.equal(state.editor.body.length, long.length)
  assert.equal(state.toast.kind, 'error')
})

test('openNote: tapping the open note again keeps what was just typed', async () => {
  await newNote()
  editBody('Compras')
  await flush()
  const row = state.notes[0]   // lo que tiene la fila del panel al tocarla
  editBody('Compras: leche y pan')
  await openNote(row)
  assert.equal(state.editor.body, 'Compras: leche y pan')
  editBody(state.editor.body + '!')
  await flush()
  assert.deepEqual(bodies(), ['Compras: leche y pan!'])
})

test('flush: retrying a new note whose reply was lost does not duplicate it', async () => {
  await newNote()
  failure = 'lost-reply'
  editBody('Compras')
  await assert.rejects(flush(), /timeout/)
  failure = null
  editBody('Compras: leche')
  await flush()
  assert.deepEqual(bodies(), ['Compras: leche'])
})

// ---------- el borrador: lo que queda si la página se va antes de guardar ----------

const drafts = () => [...local.keys()].filter((k) => k.startsWith('notes.draft.'))

/** La página se va sin guardar (no corre ningún aviso de salida) y se vuelve a abrir. */
async function reopen () {
  state.editor = null                 // el temporizador pendiente ya no tiene nota que guardar
  await boot()
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 3))

test('draft: a new note typed right before leaving is there on reopen, once', async () => {
  await newNote()
  editBody('Compras')
  await reopen()
  await reopen()
  assert.deepEqual(bodies(), ['Compras'])
  assert.equal(state.editor.body, 'Compras')
  assert.deepEqual(drafts(), [])
})

test('draft: removed as soon as the store confirms', async () => {
  await newNote()
  editBody('Compras')
  assert.equal(drafts().length, 1)
  await flush()
  assert.deepEqual(drafts(), [])
})

test('draft: does not overwrite a version written later elsewhere', async () => {
  await newNote()
  editBody('Compras')
  await flush()
  editBody('Compras: leche')
  await tick()
  const [e] = disk.threads['notes.items']
  disk.threads['notes.items'] = [{ ...e, body: 'Compras: pan', ts: Date.now() }]
  await reopen()
  assert.deepEqual(bodies(), ['Compras: pan'])
  assert.deepEqual(drafts(), [])
})

test('draft: does not bring back a deleted note', async () => {
  await newNote()
  failure = 'lost-reply'                 // se escribió, pero aquí no consta
  editBody('Compras')
  await assert.rejects(flush(), /timeout/)
  failure = null
  editBody('Compras: leche')
  await tick()
  core.removeEntry(disk.threads, disk.tombs, 'notes.items', state.editor.key, Date.now())
  await reopen()
  assert.deepEqual(bodies(), [])
  assert.deepEqual(drafts(), [])
})

test('draft: deleting a note removes its draft', async () => {
  await newNote()
  editBody('Compras')
  await flush()
  failure = 'lost-reply'
  editBody('Compras: leche')
  await assert.rejects(flush(), /timeout/)
  failure = null
  await deleteNote(state.editor.id)
  assert.deepEqual(drafts(), [])
})

test('draft: another account neither sees it nor receives it', async () => {
  await newNote()
  editBody('Secreto de A')
  __fakeStore.profileId = 'account-b'
  disk.threads = {}
  await reopen()
  assert.deepEqual(bodies(), [])
  assert.equal(drafts().length, 1)
})

test('draft: an account removed while the app was closed takes its drafts along', async () => {
  await newNote()
  editBody('Secreto de A')
  accounts = ['account-b']
  __fakeStore.profileId = 'account-b'
  await reopen()
  assert.deepEqual(bodies(), [])
  assert.deepEqual(drafts(), [])
})

test('draft: the open account was removed in another page', async () => {
  await newNote()
  editBody('Secreto de A')
  assert.equal(await accountIsHere(), true)
  assert.equal(drafts().length, 1)
  accounts = ['account-b']
  assert.equal(await accountIsHere(), false)
  forgetDrafts()
  await flush()                          // el aviso de salida al recargar
  assert.deepEqual(bodies(), [])
  assert.deepEqual(drafts(), [])
})

test('draft: deleting a note while its save is failing removes both', async () => {
  await newNote()
  editBody('Compras')
  await flush()
  failure = 'lost-reply'
  editBody('Compras: leche')
  const save = assert.rejects(flush(), /timeout/)
  await deleteNote(state.editor.id)
  await save
  assert.deepEqual(bodies(), [])
  assert.deepEqual(drafts(), [])
})

test('draft: a note too long to store stays in the editor and in the draft', async () => {
  await newNote()
  const long = 'a'.repeat(100_001)
  editBody(long)
  await reopen()
  assert.equal(state.editor.body.length, long.length)
  assert.equal(drafts().length, 1)
})
