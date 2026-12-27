async function updateLunetaRelease() {
  const repository = 'lachaczm/Luneta'
  const releases = `https://github.com/${repository}/releases`
  const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) return

  const { tag_name: tag, draft, prerelease, assets } = await response.json()
  if (draft !== false || prerelease !== false || !Array.isArray(assets)) return
  if (typeof tag !== 'string' || !/^v?\d+\.\d+(?:\.\d+)?$/.test(tag)) return

  // The v2.1.0 release uses the shorter 2.1 in its filenames.
  const version = tag.replace(/^v/, '')
  const shortVersion = version.split('.').slice(0, 2).join('.')
  function findFile(suffix) {
    const names = [`Luneta-${version}-${suffix}`, `Luneta-${shortVersion}-${suffix}`]
    return assets.find(
      (file) =>
        names.includes(file.name) &&
        file.state === 'uploaded' &&
        Number.isSafeInteger(file.size) &&
        file.size > 0 &&
        file.browser_download_url === `${releases}/download/${tag}/${file.name}`,
    )
  }

  const setup = findFile('Setup.exe')
  const portable = findFile('Portable.zip')
  const checksums = findFile('SHA256.txt')
  if (!setup || !portable) return

  const notes = `${releases}/tag/${tag}`
  const elements = (name) => document.querySelectorAll(`[data-release="${name}"]`)
  for (const [name, file] of Object.entries({ setup, portable })) {
    for (const link of elements(name)) link.href = file.browser_download_url
    const size = Math.round(file.size / 1_000_000)
    for (const label of elements(`${name}-size`)) label.textContent = `${size} MB`
  }
  for (const label of elements('version')) label.textContent = version
  for (const notice of document.querySelectorAll('[data-unsigned]')) {
    notice.hidden = notice.dataset.unsigned !== version
  }
  for (const link of elements('notes')) link.href = notes
  for (const link of elements('checksums')) {
    link.href = checksums?.browser_download_url ?? notes
    if (!checksums) {
      const label = link.querySelector('[data-release="checksums-label"]') ?? link
      label.textContent = 'Pliki wydania'
      link.removeAttribute('download')
    }
  }
}

updateLunetaRelease().catch(() => {
  // Keep the HTML links when the request fails or times out.
})
