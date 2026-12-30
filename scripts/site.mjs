import { cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import copy from './site-copy.json' with { type: 'json' }
import { languages, locales, tr } from '../src/i18n.ts'
import bundled from '../changelog.json' with { type: 'json' }
import mobile from '../android/version.json' with { type: 'json' }
import {
  localizedNotes,
  compareVersions,
  releaseAsset,
  stableVersion,
  validateHistory,
} from '../src/updates.ts'

const root = resolve(import.meta.dirname, '..')
const docs = join(root, 'docs')
const legacy = '2.1.0'
const releases = 'https://github.com/lachaczm/Luneta/releases'
const date = (lang) => new Intl.DateTimeFormat(locales[lang], { dateStyle: 'long', timeZone: 'UTC' })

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

function labels(html, values, copies = 1) {
  for (const [key, value] of Object.entries(values)) {
    const count = key === 'version' || key === 'setup-size' ? 2 : 1
    html = fill(
      html,
      new RegExp(`(data-release="${key}">)[^<]*`, 'g'),
      count * copies,
      (_, start) => start + value,
    )
  }
  return html
}

// Same script-free guide for the website, installer and portable archive.
const codes = Object.keys(languages)
const linksFor = (path) =>
  codes
    .map(
      (lang) =>
        '<a lang="' +
        lang +
        '" hreflang="' +
        lang +
        '" href="' +
        path(lang) +
        '">' +
        languages[lang] +
        '</a>',
    )
    .join(' · ')
export function renderGuide(version, lang) {
  const modern = compareVersions(version, legacy) > 0
  const names = filenames(version)
  const template = readFileSync(join(root, 'Instrukcja.html'), 'utf8')
  const pages = (lang ? [lang] : codes).map((code) => {
    const page =
      code === 'pl'
        ? template.slice(template.indexOf('<div class="page">'), template.indexOf('</body>'))
        : readFileSync(join(root, 'scripts', 'guide.' + code + '.html'), 'utf8')
    const id = lang || code === 'pl' ? '' : code + '-'
    const content = page
      .replace(/( id="|href="#|url\(#)([a-z][\w-]*)/gi, (_, attr, value) => attr + id + value)
      .replace('href="#' + id + 'gora"', 'href="#' + code + '"')
    return '<div class="guide-page" lang="' + code + '" id="' + code + '">' + content + '</div>'
  })
  const switcher = linksFor((code) => (lang ? '../' + code + '/instrukcja.html' : '#' + code))
  const head = template
    .slice(0, template.indexOf('<body'))
    .replace('lang="pl"', 'lang="' + (lang || 'pl') + '"')
    .replace(
      'Instrukcja użytkownika',
      lang === 'en'
        ? 'User guide'
        : lang === 'ru'
          ? 'Руководство пользователя'
          : lang
            ? 'Instrukcja użytkownika'
            : 'Instrukcja · User guide · Руководство',
    )
    .replace(
      '</style>',
      `.guide-lang{display:flex;justify-content:center;gap:12px;flex-wrap:wrap;padding:18px 4px 0}
      .guide-page:not([lang=pl]){display:none}
      .guide-page:target,.guide-page:has(:target){display:block}
      body:has(.guide-page:not([lang=pl]):target, .guide-page:not([lang=pl]) :target) .guide-page[lang=pl]{display:none}
      .guide-page:only-of-type{display:block}
      @media print{.guide-lang{display:none}}
    </style>`,
    )
  const guide =
    head +
    '<body id="gora"><aside class="guide-lang">' +
    switcher +
    '</aside>' +
    pages.join('') +
    '</body></html>\n'
  let html = fill(guide, /<title>Luneta ·/g, 1, () => `<title>Luneta ${version} ·`)
  html = fill(html, /<!-- updater -->([\s\S]*?)<!-- \/updater -->\s*/g, pages.length, (_, section) =>
    modern ? section.trimStart() : '',
  )
  return labels(html, { version, 'setup-name': names.setup, 'portable-name': names.portable }, pages.length)
}

// Names and individual changes are plain text, never markup or Markdown.
function escape(text) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function renderRelease(entry, index, lang) {
  // Already published Polish-only histories can use matching bundled translations.
  const original = bundled.find(
    (item) =>
      item.version === entry.version &&
      item.name === entry.name &&
      item.date === entry.date &&
      ['added', 'fixed', 'removed'].every(
        (key) => JSON.stringify(entry[key]) === JSON.stringify(item[key]),
      ),
  )
  entry = localizedNotes(entry.translations ? entry : (original ?? entry), lang)
  const sections = []
  for (const [key, heading] of [
    ['added', 'Nowości'],
    ['fixed', 'Poprawki'],
    ['removed', 'Usunięto'],
  ]) {
    const title = tr(heading, lang)
    if (!entry[key].length) continue
    const list = '<ul>' + entry[key].map((item) => `<li>${escape(item)}</li>`).join('') + '</ul>'
    sections.push(
      key === 'removed'
        ? `<details class="removed"><summary>${title}</summary>${list}</details>`
        : `<div class="${key}"><h3>${title}</h3>${list}</div>`,
    )
  }
  return `<details class="release"${index === 0 ? ' open' : ''}>
            <summary><span><strong>v${entry.version}</strong>${escape(entry.name)}<time datetime="${entry.date}">${date(lang).format(new Date(entry.date))}</time></span></summary>
            ${sections.join('\n            ')}
          </details>`
}

function translatedTemplate(lang, rootPage) {
  const base = rootPage ? './' : '../'
  const canonical = 'https://lachaczm.github.io/Luneta/'
  const template = readFileSync(join(docs, 'index.html'), 'utf8').replace(
    /<!-- changes -->[\s\S]*?<!-- \/changes -->/,
    '<!-- changes --><!-- /changes -->',
  )
  const translated = template.replace(
    /(>)([^<>]+)(?=<)|((?:aria-label|alt|title|content)=")([^"]+)(?=")/g,
    (all, tag, text, attr, value) => {
      const fragment = text ?? value
      const key = fragment.trim().replace(/\s+/g, ' ')
      if (!Object.hasOwn(copy, key)) return all
      const result = lang === 'pl' ? key : copy[key][lang === 'en' ? 0 : 1]
      return (
        (tag ?? attr) + fragment.replace(fragment.trim(), () => escape(result).replaceAll('"', '&quot;'))
      )
    },
  )
  const alternate = codes
    .map((code) => '<link rel="alternate" hreflang="' + code + '" href="' + canonical + code + '/" />')
    .join('\n')
  const options = codes
    .map(
      (code) =>
        '<label lang="' +
        code +
        '"><input type="radio" name="language" value="' +
        code +
        '" />' +
        languages[code] +
        '</label>',
    )
    .join('')
  const chooser = `<dialog class="language-dialog" aria-labelledby="pick-language">
    <form method="dialog"><img alt="" width="48" height="48" src="${base}assets/icon.svg"/>
      <strong>Luneta</strong><h2 id="pick-language" aria-live="polite">${tr('Wybierz język', lang)}</h2>
      <fieldset>${options}</fieldset>
      <label><input type="checkbox" checked name="remember"/><span>${tr('Zapamiętaj mój wybór', lang)}</span></label>
      <button class="button primary" type="submit">${tr('Dalej', lang)}</button>
    </form></dialog>`
  return translated
    .replace(
      '<html lang="pl">',
      '<html lang="' + lang + '" data-entry="' + (rootPage ? 'root' : 'localized') + '">',
    )
    .replaceAll('"' + canonical + '"', '"' + canonical + lang + '/"')
    .replaceAll('"./assets/', '"' + base + 'assets/')
    .replaceAll('"./style.css', '"' + base + 'style.css')
    .replaceAll('"./site.js', '"' + base + 'site.js')
    .replace(/(assets\/)(agents|queue|history)\.png/g, '$1' + lang + '/$2.png')
    .replaceAll('./pierwszy-start.png', base + 'assets/' + lang + '/profiles.png')
    .replace('</head>', alternate + '\n</head>')
    .replace(
      '<body id="gora">',
      '<body id="gora">' +
        chooser +
        '<noscript><div class="language-links">' +
        linksFor((code) => base + code + '/index.html') +
        '</div></noscript>',
    )
    .replace(
      '<a class="repo button"',
      '<button class="language-change" hidden aria-label="' +
        tr('Wybierz język', lang) +
        '">' +
        languages[lang] +
        ' ▾</button><a class="repo button"',
    )
}
export function renderIndex(release, history, language) {
  const lang = language ?? 'pl'
  const version = stableVersion(release)
  const entries = validateHistory(history, version)
  const links = { notes: `${releases}/tag/v${version}` }
  const text = { version }
  for (const [key, name] of Object.entries(filenames(version))) {
    const { url, size } = releaseAsset(release, version, name)
    links[key] = url
    if (key !== 'checksums') text[key + '-size'] = Math.max(1, Math.round(size / 1_000_000)) + ' MB'
  }
  let html = labels(translatedTemplate(lang, !language), text)
  const begin = html.indexOf('<!-- android -->'),
    end = html.indexOf('<!-- /android -->')
  if (begin < 0 || end < begin) throw Error('Missing Android download section')
  const name = 'Luneta-Android-' + mobile.version + '.apk'
  let android = ''
  if (release.assets?.some((asset) => asset.name === name)) {
    const asset = releaseAsset(release, version, name)
    android = labels(html.slice(begin, end), {
      'android-version': mobile.version,
      'android-size': Math.max(1, Math.round(asset.size / 1_000_000)) + ' MB',
    })
    android = fill(android, /(data-mobile="apk"\s+href=")[^"]*/g, 1, (_, start) => start + asset.url)
  }
  html = html.slice(0, begin) + android + html.slice(end + '<!-- /android -->'.length)
  if (!android) html = fill(html, /<a class="android-jump" href="#android">[^<]*<\/a>/g, 1, () => '')
  for (const [key, href] of Object.entries(links)) {
    const pattern = new RegExp(`(data-release="${key}"\\s+href=")[^"]*`, 'g')
    html = fill(html, pattern, key === 'notes' ? 1 : 2, (_, start) => start + href)
  }
  return fill(html, /<!-- changes -->[\s\S]*?<!-- \/changes -->/g, 1, () =>
    [
      '<!-- changes -->',
      ...entries.map((entry, i) => renderRelease(entry, i, lang)),
      '<!-- /changes -->',
    ].join('\n          '),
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
  for (const code of codes) {
    const dir = join(output, code)
    mkdirSync(dir)
    writeFileSync(join(dir, 'index.html'), renderIndex(release, history, code))
    writeFileSync(join(dir, 'instrukcja.html'), renderGuide(stableVersion(release), code))
  }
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
