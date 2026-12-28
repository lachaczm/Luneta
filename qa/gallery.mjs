// Capture the shipping renderer with synthetic, language-specific demo data only.
import { chromium } from 'playwright-core'
import { initial } from '../src/main/controller.ts'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { tr } from '../src/i18n.ts'
import history from '../changelog.json' with { type: 'json' }
const examples = {
  pl: [
    'Obserwatorium',
    'Katalog obserwacji',
    'Ewidencja teleskopów',
    'Pomiary jasności',
    'Mapa nocnego nieba',
    'Sprawdź katalog obserwacji. Poproś agentów o niezależną kontrolę danych, terminów i jakości pomiarów.',
    'Przegląd katalogu',
    'W tabeli **observations.csv** znalazłem 184 obserwacje z trzech stanowisk. Sprawdzam, które wpisy wymagają korekty.',
    'Odczytano 184 rekordy',
    'Daty zapisano w czasie UTC',
    'Dwa wpisy wymagają weryfikacji',
    'Po zakończeniu kontroli przygotuję listę poprawek i zestawienie dla każdego stanowiska.',
    'Sprawdź, czy w katalogu są duplikaty. Porównaj identyfikatory i daty pomiarów.',
    'Zweryfikuj daty obserwacji.',
    'Sprawdź jakość pomiarów.',
    'Przygotuj zestawienie miesięczne.',
    'Narysuj wykres jasności gwiazd.',
  ],
  en: [
    'Observatory',
    'Observation catalog',
    'Telescope inventory',
    'Brightness readings',
    'Night sky map',
    'Review the observation catalog. Ask agents to independently check records, dates and measurement quality.',
    'Catalog review',
    'I found 184 observations from three sites in **observations.csv**. I’m checking which entries need corrections.',
    'Read 184 records',
    'Dates are in UTC',
    'Two entries need verification',
    'After the checks, I’ll list corrections and prepare a summary for each site.',
    'Find duplicates in the catalog. Compare identifiers and observation dates.',
    'Check the observation dates.',
    'Review measurement quality.',
    'Prepare a monthly summary.',
    'Plot stellar brightness.',
  ],
  ru: [
    'Обсерватория',
    'Каталог наблюдений',
    'Учёт телескопов',
    'Измерения яркости',
    'Карта ночного неба',
    'Проверь каталог наблюдений. Попроси агентов отдельно проверить данные, даты и качество измерений.',
    'Проверка каталога',
    'В таблице **observations.csv** я нашёл 184 наблюдения с трёх площадок. Проверяю, какие записи требуют исправлений.',
    'Прочитано 184 записи',
    'Время указано в UTC',
    'Две записи требуют проверки',
    'После проверки составлю список правок и подготовлю сводку по каждой площадке.',
    'Найди дубликаты в каталоге. Сравни идентификаторы и даты измерений.',
    'Проверь даты наблюдений.',
    'Оцени качество измерений.',
    'Подготовь сводку за месяц.',
    'Построй график яркости звёзд.',
  ],
}
const browser = await chromium.launch({ channel: 'msedge', headless: true })
try {
  for (const [lang, x] of Object.entries(examples)) {
    const dir = resolve(process.argv[2] || 'qa-results/gallery', lang)
    mkdirSync(dir, { recursive: true })
    const now = Date.now(),
      project = 'D:/' + x[0],
      at = now - 120000
    const state = {
      ...initial(),
      connection: 'online',
      tabId: '1',
      project,
      recent: [project, 'D:/Atlas', 'D:/Aurora'],
      favorite: [project],
      model: 'Astra',
      version: '0.180.0',
      effort: 'ultra',
      thread: '1',
      active: 'turn',
      runningTab: '1',
      models: [{ name: 'Astra', efforts: ['ultra', 'persistent'], default: true }],
      profiles: { list: [{ name: 'Codex CLI', kind: 'local', id: 'demo' }], local: [], active: 'demo' },
      sessions: x.slice(1, 5).map((name, i) => ({ name, at: at - i * 38100000, id: String(i + 1) })),
      tabs: [{ id: '1', thread: '1', title: x[1], project, status: 'running', waiting: 0 }],
      queue: x
        .slice(-2)
        .map((text, i) => ({
          id: String(i),
          tabId: '1',
          created: at,
          draft: { text, model: 'Astra', effort: 'Ultra' },
        })),
      turns: [
        {
          id: 'turn',
          status: 'inProgress',
          start: at,
          events: [],
          messages: [
            { id: 'a', who: 'user', text: x[5], at, live: false },
            {
              id: 'b',
              who: 'agent',
              text:
                '## ' +
                x[6] +
                '\n\n' +
                x[7] +
                '\n\n' +
                x
                  .slice(8, 11)
                  .map((s) => '- ' + s)
                  .join('\n') +
                '\n\n' +
                x[11],
              at: at + 5000,
              live: true,
            },
          ],
          agents: ['Vega', 'Altair', 'Deneb'].map((path, i) => ({
            id: path,
            path,
            status: 'running',
            assignment: x[12 + i],
            model: 'Astra',
            start: at + 10000 + i * 5000,
          })),
        },
      ],
    }
    state.prefs.right = 389
    const page = await browser.newPage({
      viewport: { width: 1441, height: 888 },
      reducedMotion: 'reduce',
      offline: true,
    })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.addInitScript(
      ({ state, lang, history }) => {
        window.luneta = {
          language: async () => ({ language: lang, remember: true, selected: true }),
          read: async () =>
            location.hash === '#profiles'
              ? { ...state, profiles: { active: '', list: [], local: [] } }
              : state,
          subscribe: () => () => {},
          update: async () => ({ status: 'idle', history }),
          onUpdate: () => () => {},
          history: async () => ({
            rows: state.sessions.map((r) => ({ ...r, source: 'Terminal', project: state.project })),
            more: false,
          }),
          prefs: async () => '',
        }
      },
      { state, lang, history },
    )
    const url = pathToFileURL(resolve('dist/index.html')).href
    const capture = async (name) => {
      await page.evaluate(() => document.fonts.ready)
      await page.mouse.move(0, 0)
      await page.waitForTimeout(200)
      await page.screenshot({ path: resolve(dir, name + '.png'), animations: 'disabled' })
      assert.deepEqual(errors, [])
    }
    await page.goto(url)
    await page.locator('.inspect .tabs button').nth(1).click()
    await page.locator('.agent-map').waitFor()
    await capture('agents')
    await page.locator('.inspect .tabs button').nth(3).click()
    await page.locator('.queue-jobs').waitFor()
    await capture('queue')
    await page.keyboard.press('Control+k')
    await page.getByRole('dialog').getByText(x[1], { exact: true }).first().waitFor()
    await capture('history')
    await page.goto(url + '?wizard#profiles')
    await page.getByLabel(tr('Nazwa dostawcy', lang), { exact: true }).waitFor()
    await capture('profiles')
    await page.close()
    console.log('Gallery', lang)
  }
} finally {
  await browser.close()
}
