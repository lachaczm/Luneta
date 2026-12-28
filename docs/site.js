// Each locale also has a complete static document for browsers without storage or scripts.
function initLanguage() {
  const dialog = document.querySelector('.language-dialog')
  if (!dialog) return
  const copy = {
    pl: ['Wybierz język', 'Zapamiętaj mój wybór', 'Dalej'],
    en: ['Choose your language', 'Remember my choice', 'Continue'],
    ru: ['Выберите язык', 'Запомнить мой выбор', 'Продолжить'],
  }
  const current = document.documentElement.lang
  const root = document.documentElement.dataset.entry === 'root'
  const button = document.querySelector('.language-change')
  const key = 'luneta.language'
  function read(store) {
    try {
      const value = window[store].getItem(key)
      return Object.hasOwn(copy, value) ? value : null
    } catch {
      return null
    }
  }
  function save(store, lang) {
    try {
      if (lang) window[store].setItem(key, lang)
      else window[store].removeItem(key)
    } catch {
      /* Navigation still works. */
    }
  }
  const saved = read('localStorage')
  const session = read('sessionStorage')
  const suggested = navigator.language.toLowerCase().split('-')[0]
  const form = dialog.querySelector('form')
  const base = root ? './' : '../'
  const url = (lang) => base + lang + '/index.html' + location.search + location.hash
  if (!dialog.showModal) {
    button.hidden = false
    button.onclick = () => {
      location.href = url(current === 'pl' ? 'en' : current === 'en' ? 'ru' : 'pl')
    }
    return
  }
  const update = () => {
    const lang = form.elements.language.value
    dialog.lang = lang
    const [heading, remember, next] = copy[lang]
    dialog.querySelector('h2').textContent = heading
    dialog.querySelector('label span').textContent = remember
    dialog.querySelector('button').textContent = next
  }
  function open(lang) {
    form.elements.language.value = lang
    form.elements.remember.checked = !session
    update()
    dialog.showModal()
    dialog.querySelector(':checked').focus()
  }
  form.addEventListener('change', update)
  let initial = root && !session && !saved
  dialog.addEventListener('cancel', (event) => {
    if (initial) event.preventDefault()
  })
  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const lang = form.elements.language.value
    const remember = form.elements.remember.checked
    save('localStorage', remember ? lang : null)
    save('sessionStorage', remember ? null : lang)
    initial = false
    if (lang === current && !root) dialog.close()
    else location.replace(url(lang))
  })
  button.hidden = false
  button.onclick = () => open(current)
  if (root) {
    if (session || saved) location.replace(url(session || saved))
    else open(Object.hasOwn(copy, suggested) ? suggested : 'pl')
  }
}
initLanguage()

const toggle = document.querySelector('.toggle')
const navigation = document.querySelector('#nawigacja')
function menu(open) {
  toggle.setAttribute('aria-expanded', String(open))
  toggle.querySelector('use').setAttribute('href', open ? '#close' : '#menu')
}

toggle.hidden = false
toggle.addEventListener('click', () => {
  const open = toggle.getAttribute('aria-expanded') !== 'true'
  menu(open)
  if (open) navigation.querySelector('a').focus({ preventScroll: true })
})
document.addEventListener('click', (event) => {
  if (toggle.getAttribute('aria-expanded') === 'true' && !toggle.contains(event.target)) menu(false)
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && toggle.getAttribute('aria-expanded') === 'true') {
    menu(false)
    toggle.focus()
  }
})
navigation.addEventListener('focusout', (event) => {
  if (!navigation.contains(event.relatedTarget) && event.relatedTarget !== toggle) menu(false)
})

// Without JavaScript all four screenshots remain ordinary links to the full images.
const gallery = document.querySelector('.gallery')
const tabs = [...gallery.querySelectorAll('[role=tab]')]
const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')))
const viewer = gallery.querySelector('dialog')
const magnifier = viewer.querySelector('.magnifier')
const large = magnifier.querySelector('img')
const zoomButton = viewer.querySelector('.zoom-toggle')
let current = 0

function select(index) {
  current = (index + tabs.length) % tabs.length
  tabs.forEach((tab, i) => {
    tab.setAttribute('aria-selected', String(i === current))
    tab.tabIndex = i === current ? 0 : -1
    panels[i].hidden = i !== current
  })
  if (viewer.open) renderViewer()
}

function renderViewer() {
  const image = panels[current].querySelector('img')
  zoom(false)
  large.src = image.src
  large.alt = image.alt
  viewer.querySelector('strong').textContent = tabs[current].textContent
}

function expand() {
  viewer.showModal()
  renderViewer()
}

tabs.forEach((tab, index) => {
  const panel = panels[index]
  panel.setAttribute('role', 'tabpanel')
  panel.setAttribute('aria-labelledby', tab.id)
  tab.addEventListener('click', () => select(index))
  panel.querySelector('a').addEventListener('click', (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || !viewer.showModal) return
    event.preventDefault()
    expand()
  })
})
select(0)
gallery.querySelector('.toolbar').hidden = false
gallery.querySelector('.expand').addEventListener('click', expand)
viewer.querySelector('.previous').addEventListener('click', () => select(current - 1))
viewer.querySelector('.next').addEventListener('click', () => select(current + 1))
viewer.querySelector('.close').addEventListener('click', () => viewer.close())
viewer.addEventListener('click', (event) => {
  if (event.target === viewer) viewer.close()
})
viewer.addEventListener('close', () => {
  if (document.activeElement === document.body) tabs[current].focus({ preventScroll: true })
})
function zoom(enabled, x = 0.5, y = 0.5) {
  zoomButton.setAttribute('aria-pressed', String(enabled))
  magnifier.classList.toggle('zoom', enabled)
  if (enabled) {
    magnifier.scrollLeft = x * large.clientWidth - magnifier.clientWidth / 2
    magnifier.scrollTop = y * large.clientHeight - magnifier.clientHeight / 2
  }
}
zoomButton.addEventListener('click', () => zoom(!magnifier.classList.contains('zoom')))
large.addEventListener('click', (event) => {
  zoom(
    !magnifier.classList.contains('zoom'),
    event.offsetX / large.clientWidth,
    event.offsetY / large.clientHeight,
  )
})
gallery.addEventListener('keydown', (event) => {
  if (!viewer.open && !tabs.includes(event.target)) return
  if (event.target === magnifier && magnifier.classList.contains('zoom')) return
  const choices = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: tabs.length - 1 }
  if (!Object.hasOwn(choices, event.key)) return
  event.preventDefault()
  select(choices[event.key])
  if (!viewer.open) tabs[current].focus()
})
