// Escribir e irse al instante: la nota tiene que estar, una sola vez, al volver.
//
//   npm run build && node test/e2e/unload.e2e.mjs <carpeta del paquete playwright>
import { launch, newContext, open, ready, writeNewNote, stored, drafts } from './harness.mjs'

const ROUNDS = 10

const browser = await launch(process.argv[2])
const context = await newContext(browser)

const leave = {
  close: async (page) => {
    const closed = page.waitForEvent('close')
    await page.close({ runBeforeUnload: true })
    await closed
    return open(context)
  },
  reload: async (page) => {
    await page.reload()
    await ready(page)
    return page
  },
  // Sin avisos de salida, como cuando el teléfono mata la pestaña.
  kill: async (page) => {
    await page.close()
    return open(context)
  },
}

let failed = false
try {
  let page = await open(context)
  for (const [name, go] of Object.entries(leave)) {
    let ok = 0
    for (let i = 0; i < ROUNDS; i++) {
      const text = `nota inventada ${name} ${i}`
      await writeNewNote(page, text)
      page = await go(page)
      // Margen para un guardado que ya iba de camino.
      await page.waitForTimeout(300)
      if ((await stored(page)).filter((n) => n.body === text).length === 1) ok++
    }
    console.log(`${name}: ${ok}/${ROUNDS}`)
    if (ok !== ROUNDS) failed = true
  }
  const total = (await stored(page)).length
  const left = (await drafts(page)).length
  console.log(`notes in store: ${total} (expected ${ROUNDS * 3}), drafts left: ${left}`)
  if (total !== ROUNDS * 3 || left) failed = true
} finally {
  await browser.close()
}
process.exit(failed ? 1 : 0)
