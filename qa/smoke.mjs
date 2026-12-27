import { launch, settings, family } from './launch.mjs'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { qa } from './launch.mjs'
const app = await launch(settings())
try {
  const s = await app.read()
  assert.equal(s.connection, 'online', s.problem)
  console.log('models', s.models)
  console.log(family(app.child.pid).map((p) => p.Name))
  await app.shot('initial')
  const { page } = app
  if (s.models.length === 1 && s.models[0].efforts.length > 1) {
    assert.equal(await page.locator('.selector.constant.model').innerText(), s.models[0].name)
    assert.equal(await page.getByRole('combobox', { name: 'Model', exact: true }).count(), 0)
    const level = page.getByRole('combobox', { name: 'Poziom rozumowania' })
    await level.click()
    await page.getByRole('listbox').waitFor()
    assert.equal(await page.getByRole('option').count(), s.models[0].efforts.length + 1)
    await page.mouse.move(14, 150)
    await app.shot('poziomy')
    if (s.models[0].efforts.includes('persistent')) {
      await page.getByRole('option', { name: 'Persistent', exact: true }).click()
      assert.equal(await level.innerText(), 'Persistent')
      await level.click()
      await page.mouse.move(14, 150)
      await app.shot('poziomy-persistent')
      await page.locator('.choice-pop').screenshot({ path: join(qa, 'menu-szczegol.png'), scale: 'css' })
      await page.keyboard.press('Escape')
      await page.getByRole('button', { name: 'Zmień motyw' }).click()
      await level.click()
      await page.mouse.move(14, 150)
      await app.shot('poziomy-jasne')
      await page
        .locator('.choice-pop')
        .screenshot({ path: join(qa, 'menu-szczegol-jasne.png'), scale: 'css' })
    }
    assert.equal((await app.read()).turns.length, 0)
    console.log('PASS real one-model profile, local selection, no task sent')
  }
} finally {
  await app.stop()
}
console.log('PASS production online, close')
const offline = await launch(settings(), { missing: true })
try {
  const s = await offline.read()
  assert.equal(s.connection, 'offline')
  assert.match(s.problem, /Profil lokalnego CLI|codex-xingchi\.cmd/)
  await offline.page.getByRole('button', { name: 'Połącz ponownie', exact: true }).click()
  await offline.page.waitForTimeout(500)
  assert.equal((await offline.read()).connection, 'offline')
  await offline.shot('offline')
} finally {
  await offline.stop()
}
console.log('PASS missing launcher, retry')
