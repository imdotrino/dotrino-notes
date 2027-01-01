// Un borrador sin cifrar no se queda cuando se van la cuenta, el acceso del aparato o la nota.
//
//   npm run build && node test/e2e/forget.e2e.mjs <carpeta del paquete playwright>
//
// En todos los casos hay un borrador pendiente: el almacén recibe el guardado y no lo confirma.
// La cuenta se borra como lo hace profile.dotrino.com, y la expulsión llega como la manda la
// bóveda: un `vault.revoked` firmado, que la identidad verifica antes de borrar nada.
import { launch, newContext, open, ready, writeNewNote, frameOf, stored, drafts, URL_APP } from './harness.mjs'
import { makeDeviceKey, signWithDevice } from '../../node_modules/@dotrino/identity/vault/capabilities.js'

const TEXT = 'borrador inventado que no se queda'

// La consola de la cuenta: otra página del ecosistema, con los mismos iframes.
const CONSOLE = `<!doctype html>
<iframe src="https://id.dotrino.com/"></iframe>
<iframe src="https://store.dotrino.com/"></iframe>
<script>
  let count = 0
  window.ask = (host, mark, method, params) => new Promise((resolve, reject) => {
    const id = 'test_' + (++count)
    const frame = [...document.querySelectorAll('iframe')].find((f) => f.src.includes(host))
    addEventListener('message', (e) => {
      if (e.data?.type !== 'response' || e.data.id !== id) return
      if (e.data.error) reject(new Error(e.data.error))
      else resolve(e.data.result)
    })
    frame.contentWindow.postMessage({ [mark]: true, type: 'request', id, method, params }, '*')
  })
  window.ready = new Promise((resolve) => {
    const seen = new Set()
    addEventListener('message', (e) => {
      if (e.data?.type === 'ready') seen.add(e.origin)
      if (seen.size === 2) resolve()
    })
  })
</script>`

const browser = await launch(process.argv[2])
const master = await makeDeviceKey({ label: 'vault' })

function check (ok, what) {
  if (!ok) throw new Error(what)
}

/** Un navegador nuevo y su proxio simulado, que a un expulsado le entrega el aviso de la bóveda. */
async function setup () {
  const net = { expelled: false, notices: 0 }
  const context = await newContext(browser, {
    pages: { 'profile.dotrino.com': CONSOLE },
    onSocket: (ws) => {
      let device = null
      const send = (frame) => ws.send(JSON.stringify(frame))
      ws.onMessage(async (raw) => {
        const m = JSON.parse(String(raw))
        if (m.type === 'identify') {
          device = m.data.publickey
          send({ type: 'identified', id: m.id, publickey: device, queued_delivered: 0 })
        } else if (m.type === 'acta-get') {
          if (net.expelled) {
            const body = { op: 'revoke', sub: device, exp: Date.now() + 60000 }
            const { signature } = await signWithDevice({ privateJwk: master.privateJwk, publickey: master.publickey, data: body })
            send({ type: 'message', from: 'vault', message: JSON.stringify({ type: 'vault.revoked', body, signature }) })
            net.notices++
          }
          send({ type: 'acta-get', id: m.id, actas: [] })
        }
      })
      send({ type: 'connected', token: 'test-token', instance: 'test-token', caps: ['acta-cache'] })
    },
  })
  // El almacén que no confirma: con la marca puesta, los guardados se pierden por el camino.
  await context.addInitScript(() => {
    if (location.hostname !== 'store.dotrino.com') return
    addEventListener('message', (e) => {
      if (localStorage.getItem('test.silent') && ['appendMessage', 'importThreads'].includes(e.data?.method)) e.stopImmediatePropagation()
    }, true)
  })
  return { context, net }
}

const silence = (page, on) => frameOf(page, 'store.dotrino.com').evaluate((v) => {
  if (v) localStorage.setItem('test.silent', '1')
  else localStorage.removeItem('test.silent')
}, on)

const profileId = (page) => frameOf(page, 'id.dotrino.com').evaluate(() => localStorage.getItem('dotrino.identity.current'))

/** Deja este aparato enlazado a la bóveda. */
async function pair (page) {
  await frameOf(page, 'id.dotrino.com').evaluate((iss) => {
    const at = `dotrino.identity.p.${localStorage.getItem('dotrino.identity.current')}.`
    localStorage.setItem(at + 'vault.device', JSON.stringify({ useIdentityKey: true }))
    localStorage.setItem(at + 'vault.cert', JSON.stringify({ cert: { nonce: 'test', scope: ['vault:sign'] }, master: iss, proxy: 'wss://proxy.dotrino.com' }))
  }, master.publickey)
}

/** Escribe y deja pasar el autoguardado: nadie lo confirma. */
async function typePending (page, write) {
  await silence(page, true)
  await write()
  await page.waitForTimeout(1000)
  check((await drafts(page)).length === 1, 'setup: there is no pending draft')
}

async function onConsole (context, run, arg) {
  const page = await context.newPage()
  await page.goto('https://profile.dotrino.com/')
  await page.evaluate(() => window.ready)
  await page.evaluate(run, arg)
  await page.close()
}

const deleteAccount = (context, id) => onConsole(context, (pid) => window.ask('id.dotrino.com', '_cci', 'deleteProfile', { id: pid }), id)

/** El texto ya no está en la app ni pasó al almacén, y la cuenta de ahora es otra. */
async function expectGone (page, before) {
  const noDrafts = () => !Object.keys(localStorage).some((k) => k.startsWith('notes.draft.'))
  await page.waitForFunction(noDrafts, null, { timeout: 20000 }).catch(() => { throw new Error('the draft is still in localStorage') })
  await page.getByTestId('editor-empty').waitFor({ timeout: 30000 }).catch(() => { throw new Error('the app did not start over with an empty account') })
  // Lo que quedara programado tampoco puede volver a escribirlo.
  await page.waitForTimeout(1500)
  check(!(await page.evaluate(() => JSON.stringify({ ...localStorage }))).includes(TEXT), 'the text is back in localStorage')
  check(await profileId(page) !== before, 'the account is still on this device')
  check(!(await stored(page)).some((n) => n.body === TEXT), 'the text went to the store')
}

const cases = {
  'account removed, app open': async ({ context }) => {
    const page = await open(context)
    const id = await profileId(page)
    await typePending(page, () => writeNewNote(page, TEXT))
    await deleteAccount(context, id)
    // Se vuelve a la pestaña; sin ventana, el navegador no lo anuncia solo.
    await page.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')) })
    await expectGone(page, id)
  },

  'account removed, app closed': async ({ context }) => {
    let page = await open(context)
    const id = await profileId(page)
    await typePending(page, () => writeNewNote(page, TEXT))
    await page.close()
    await deleteAccount(context, id)
    page = await open(context)
    await expectGone(page, id)
  },

  'another account opened meanwhile keeps the draft until the removal': async ({ context }) => {
    let page = await open(context)
    const id = await profileId(page)
    await typePending(page, () => writeNewNote(page, TEXT))
    await page.close()
    await onConsole(context, () => window.ask('id.dotrino.com', '_cci', 'createProfile', { name: 'otra' }))
    page = await open(context)
    check(await profileId(page) !== id, 'setup: the account did not change')
    check((await drafts(page)).length === 1, 'the draft of an account that is still here was lost')
    await page.getByTestId('editor-empty').waitFor({ timeout: 5000 }).catch(() => { throw new Error('the draft reached another account') })
    await page.close()
    await deleteAccount(context, id)
    page = await open(context)
    await expectGone(page, id)
  },

  'device expelled, app open': async ({ context, net }) => {
    const page = await open(context)
    const id = await profileId(page)
    await pair(page)
    await page.reload()
    await ready(page)
    await typePending(page, () => writeNewNote(page, TEXT))
    net.expelled = true
    // Cualquier petición a la bóveda trae el aviso.
    await page.evaluate(() => {
      const frame = [...document.querySelectorAll('iframe')].find((f) => f.src.includes('id.dotrino.com'))
      frame.contentWindow.postMessage({ _cci: true, type: 'request', id: 'test_sign', method: 'vaultSign', params: { payload: {} } }, '*')
    })
    await expectGone(page, id)
    check(net.notices > 0, 'setup: the signed notice was never delivered')
  },

  'device expelled, app closed': async ({ context, net }) => {
    let page = await open(context)
    const id = await profileId(page)
    await pair(page)
    await typePending(page, () => writeNewNote(page, TEXT))
    await page.close()
    net.expelled = true
    page = await context.newPage()
    await page.goto(URL_APP)
    await expectGone(page, id)
    check(net.notices > 0, 'setup: the signed notice was never delivered')
  },

  'note deleted, app open': async ({ context }) => {
    const page = await open(context)
    await writeNewNote(page, 'nota inventada')
    await page.getByTestId('note-item').waitFor()
    await typePending(page, () => page.getByTestId('editor-body').fill(TEXT))
    await page.getByTestId('note-remove').click()
    await page.getByTestId('remove-confirm').click()
    await page.getByTestId('editor-empty').waitFor({ timeout: 20000 }).catch(() => { throw new Error('the note was not deleted') })
    check((await drafts(page)).length === 0, 'the draft is still in localStorage')
    await silence(page, false)
    await page.reload()
    await ready(page)
    check((await stored(page)).length === 0, 'the note came back')
  },

  'note deleted elsewhere, app closed': async ({ context }) => {
    let page = await open(context)
    const id = await profileId(page)
    await writeNewNote(page, 'nota inventada')
    await page.getByTestId('note-item').waitFor()
    const [note] = await stored(page)
    await typePending(page, () => page.getByTestId('editor-body').fill(TEXT))
    await silence(page, false)
    await page.close()
    await onConsole(context, async ([profile, noteId]) => {
      await window.ask('store.dotrino.com', '_ccs', 'setProfile', { profileId: profile })
      await window.ask('store.dotrino.com', '_ccs', 'removeMessage', { threadKey: 'notes.items', id: noteId })
    }, [id, note.id])
    page = await open(context)
    check((await drafts(page)).length === 0, 'the draft is still in localStorage')
    check((await stored(page)).length === 0, 'the note came back')
  },
}

let failed = false
try {
  for (const [name, run] of Object.entries(cases)) {
    const env = await setup()
    try {
      await run(env)
      console.log(`ok    ${name}`)
    } catch (e) {
      failed = true
      console.log(`FAIL  ${name}: ${e.message}`)
    } finally {
      await env.context.close()
    }
  }
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
