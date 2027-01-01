// El guardado de `src/state.js` con un almacén de mentira que usa las reglas de verdad
// (`core.js` de @dotrino/store). Solo se sustituye `services/store.js`, que abre iframes.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import * as core from '../node_modules/@dotrino/store/store/core.js'

const disk = { threads: {}, tombs: {} }
/** `null` = contesta bien; `'lost-reply'` = escribe, pero la respuesta no llega a tiempo. */
let failure = null

globalThis.__fakeStore = {
  vault: null,
  on () {},
  async listThread (k) { return structuredClone(disk.threads[k] || []) },
  async appendMessage (k, entry) {
    core.writeEntry(disk.threads, disk.tombs, k, structuredClone(entry), { max: 50000, now: Date.now(), newId: () => crypto.randomUUID() })
    if (failure === 'lost-reply') throw new Error('Store timeout for appendMessage')
    return entry
  },
  async removeMessage (k, id) { return { removed: core.removeEntry(disk.threads, disk.tombs, k, id, Date.now()) } },
}

registerHooks({
  resolve (specifier, context, next) {
    if (!specifier.endsWith('/services/store.js')) return next(specifier, context)
    return { url: 'data:text/javascript,export const getStore = async () => globalThis.__fakeStore', shortCircuit: true }
  },
})
const { state, boot, newNote, openNote, editBody, flush } = await import('../src/state.js')

const bodies = () => (disk.threads['notes.items'] || []).map((e) => e.body).sort()

beforeEach(async () => {
  disk.threads = {}
  disk.tombs = {}
  failure = null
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
