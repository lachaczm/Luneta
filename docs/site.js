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
