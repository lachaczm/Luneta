import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { compareVersions, releaseAsset, stableVersion, validateHistory } from '../src/updates.ts'

const root = resolve(import.meta.dirname, '..')
const docs = join(root, 'docs')
const legacy = '2.1.0'
const releases = 'https://github.com/lachaczm/Luneta/releases'
const date = new Intl.DateTimeFormat('pl-PL', { dateStyle: 'long', timeZone: 'UTC' })

function filenames(version) {
  const prefix = 'Luneta-' + (version === legacy ? '2.1' : version) + '-'
  return {
    setup: prefix + 'Setup.exe',
    portable: prefix + 'Portable.zip',
    checksums: version === legacy ? prefix + 'SHA256.txt' : 'SHA256SUMS.txt',
  }
}

// Reject missing template fields instead of publishing stale links or labels.
function fill(template, pattern, count, render) {
  let found = 0
  const html = template.replace(pattern, (...args) => {
    found++
    return render(...args)
  })
  if (found !== count) throw Error('Sprawdź szablon strony. Nieoczekiwana liczba pól ' + pattern)
  return html
}

function labels(html, values) {
  for (const [key, value] of Object.entries(values)) {
    const count = key === 'version' || key === 'setup-size' ? 2 : 1
    html = fill(html, new RegExp(`(data-release="${key}">)[^<]*`, 'g'), count, (_, start) => start + value)
  }
  return html
}

// Same script-free guide for the website, installer and portable archive.
export function renderGuide(version) {
  const modern = compareVersions(version, legacy) > 0
  const names = filenames(version)
  const template = readFileSync(join(root, 'Instrukcja.html'), 'utf8')
  let html = fill(template, /<title>Luneta ·/g, 1, () => `<title>Luneta ${version} ·`)
  html = fill(html, /<!-- updater -->([\s\S]*?)<!-- \/updater -->\s*/g, 1, (_, section) =>
    modern ? section.trimStart() : '',
  )
  return labels(html, { version, 'setup-name': names.setup, 'portable-name': names.portable })
}

// Names and individual changes are plain text, never markup or Markdown.
function escape(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function renderRelease(entry, index) {
  const sections = []
  for (const [key, title] of [
    ['added', 'Nowości'],
    ['fixed', 'Poprawki'],
    ['removed', 'Usunięto'],
  ]) {
    if (!entry[key].length) continue
    const list = '<ul>' + entry[key].map((item) => `<li>${escape(item)}</li>`).join('') + '</ul>'
    sections.push(
      key === 'removed'
        ? `<details class="removed"><summary>${title}</summary>${list}</details>`
        : `<div class="${key}"><h3>${title}</h3>${list}</div>`,
    )
  }
  return `<details class="release"${index === 0 ? ' open' : ''}>
            <summary><span><strong>v${entry.version}</strong>${escape(entry.name)}<time datetime="${entry.date}">${date.format(new Date(entry.date))}</time></span></summary>
            ${sections.join('\n            ')}
          </details>`
}

export function renderIndex(release, history) {
  const version = stableVersion(release)
  const entries = validateHistory(history, version)
  const links = { notes: `${releases}/tag/v${version}` }
  const text = { version }
  for (const [key, name] of Object.entries(filenames(version))) {
    const { url, size } = releaseAsset(release, version, name)
    links[key] = url
    if (key !== 'checksums') text[key + '-size'] = Math.max(1, Math.round(size / 1_000_000)) + ' MB'
  }
  let html = labels(readFileSync(join(docs, 'index.html'), 'utf8'), text)
  for (const [key, href] of Object.entries(links)) {
    const pattern = new RegExp(`(data-release="${key}"\\s+href=")[^"]*`, 'g')
    html = fill(html, pattern, key === 'notes' ? 1 : 2, (_, start) => start + href)
  }
  return fill(html, /<!-- changes -->[\s\S]*?<!-- \/changes -->/g, 1, () =>
    ['<!-- changes -->', ...entries.map(renderRelease), '<!-- /changes -->'].join('\n          '),
  )
}

export function buildSite(release, history, output) {
  const index = renderIndex(release, history)
  const guide = renderGuide(stableVersion(release))
  mkdirSync(output, { recursive: true })
  if (readdirSync(output).length) throw Error('Wybierz pusty katalog na stronę.')
  for (const path of ['.nojekyll', 'assets', 'pierwszy-start.png', 'site.js', 'style.css']) {
    cpSync(join(docs, path), join(output, path), { recursive: true })
  }
  writeFileSync(join(output, 'index.html'), index)
  writeFileSync(join(output, 'instrukcja.html'), guide)
}

if (import.meta.main) {
  const [metadata, output, historyFile] = process.argv.slice(2)
  if (!metadata || !output) throw Error('node scripts/site.mjs <release.json> <katalog> [changelog.json]')
  const json = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  const release = json(metadata)
  const history = json(historyFile || join(root, 'changelog.json'))
  // Legacy releases shipped without a JSON attachment. Use the matching entry in the local history.
  const notes =
    !historyFile && stableVersion(release) === legacy
      ? history.filter((entry) => entry.version === legacy)
      : history
  buildSite(release, notes, output)
  console.log('Wygenerowano stronę Lunety w', output)
}
