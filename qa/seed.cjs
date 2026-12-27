// Only a synthetic, disposable test profile for regression scenarios.
const { app, safeStorage } = require('electron')
const { join, basename } = require('node:path')
const { writeFileSync } = require('node:fs')
app
  .whenReady()
  .then(async () => {
    const root = app.getPath('userData')
    if (!/^dane-[A-Za-z0-9]{6}$/.test(basename(root))) throw Error('Unexpected test folder')
    const profile = JSON.parse(process.env.LUNETA_QA_PROFILE)
    const data = await safeStorage.encryptStringAsync(
      JSON.stringify({ version: 1, active: profile.id, list: [profile] }),
    )
    writeFileSync(join(root, 'profiles.bin'), data, { flag: 'wx' })
    app.quit()
  })
  .catch((e) => {
    console.error(e)
    app.exit(1)
  })
