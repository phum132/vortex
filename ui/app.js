'use strict'
const $ = (id) => document.getElementById(id)
const invoke = window.__TAURI__?.core.invoke
const icon = (name) => '<i data-lucide="' + name + '"></i>'
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[s],
  )
const num = (n) => n.toLocaleString('en-US')
function size(n) {
  let unit = 0
  while (n >= 1024 && unit < 5) {
    n /= 1024
    unit++
  }
  return Number(n.toFixed(n < 10 ? 2 : 1)) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB', 'PB'][unit]
}
const categories = [
  ['Videos', 'film', '#4969f4', 'mov mp4 mkv avi webm wmv m4v flv mts'],
  ['Images', 'image', '#9465e9', 'jpeg jpg png gif bmp svg heic avif webp psd tiff tif raw dng'],
  ['Archives', 'archive', '#1aafa2', 'zip rar tar gz 7z bz2 xz zst iso'],
  ['Documents', 'file-text', '#f5a34b', 'doc docx xls xlsx csv txt md pdf ppt pptx rtf epub odt'],
  ['Audio', 'music', '#ef7188', 'mp3 wav flac aac m4a ogg opus aiff wma'],
  [
    'Code',
    'code-2',
    '#529ade',
    'rs toml java py ts tsx js mjs go html css json yaml yml c cpp h jsx sql sh xml',
  ],
  ['Other', 'box', '#8794aa', ''],
].map(([name, icon, color, list], id) => ({ name, icon, color, list: list.split(' '), id }))
const sections = [
  ['Overview', 'layout-dashboard'],
  ['All files', 'files'],
  ['Duplicates', 'copy'],
  ['Similar images', 'images'],
]
let data,
  files,
  stats,
  total,
  extra,
  copies,
  view = 0,
  filter = -1,
  page = 0,
  order = 'size',
  query = '',
  matches = null,
  version = 0,
  timer,
  scanning = false,
  toastTimer,
  previewQueue = [],
  loading = 0
const pageSize = 40
const ids = (g) => g.map((i) => files[i])
const sum = (rows) => rows.reduce((s, f) => s + f.size, 0)
function load(report) {
  data = report
  files = data.files.map((f, id) => {
    const path = f.path.replaceAll('\\', '/')
    const name = path.split('/').pop()
    const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : ''
    const type = ext
      ? categories.find((c) => c.list.includes(ext)) || categories.at(-1)
      : categories.at(-1)
    return { ...f, id, name, ext, dir: path.slice(0, -name.length - 1), type }
  })
  total = sum(files)
  stats = categories.map((c) => {
    const group = files.filter((f) => f.type === c)
    return { ...c, bytes: sum(group), count: group.length }
  })
  extra = data.duplicates.reduce((n, g) => n + files[g[0]].size * (g.length - 1), 0)
  copies = data.duplicates.reduce((n, g) => n + g.length - 1, 0)
  $('rescan').hidden = !!data.sample
  go(0)
}
function go(section, type = -1) {
  version++
  clearTimeout(timer)
  view = section
  filter = type
  page = 0
  order = 'size'
  matches = null
  query = ''
  $('query').value = ''
  paint()
}
function nav() {
  $('nav').innerHTML = sections
    .map(
      ([title, symbol], i) =>
        '<button class="' +
        (view === i && filter < 0 ? 'selected' : '') +
        '" data-view="' +
        i +
        '">' +
        icon(symbol) +
        title +
        (i > 1
          ? '<span class="badge">' +
            num(i === 2 ? data.duplicates.length : data.similar.length) +
            '</span>'
          : '') +
        '</button>',
    )
    .join('')
  $('types').innerHTML = stats
    .map(
      (t) =>
        '<button data-filter="' +
        t.id +
        '" class="' +
        (filter === t.id ? 'selected' : '') +
        '"><b class="dot" style="background:' +
        t.color +
        '"></b>' +
        t.name +
        '<span>' +
        num(t.count) +
        '</span></button>',
    )
    .join('')
}
function heading() {
  const title = query ? 'Search results' : filter >= 0 ? categories[filter].name : sections[view][0]
  const hint = data.sample
    ? '<span class="tag">Sample data</span>'
    : data.truncated || data.skipped || data.photoErrors || data.textSkipped || data.hashErrors
      ? '<span class="tag warn">Check coverage</span>'
      : ''
  return (
    '<div class="heading"><div><h1>' +
    title +
    '</h1><button class="crumb" data-action="details">' +
    icon('folder') +
    '<span title="' +
    esc(data.root) +
    '">' +
    esc(data.root) +
    '</span>' +
    hint +
    '</button></div>' +
    (data.sample && !invoke
      ? '<button class="outline" data-action="help">' + icon('info') + 'About preview</button>'
      : !data.sample
        ? '<button class="outline" data-action="details">' +
          icon('check-circle-2') +
          'Scanned in ' +
          (data.elapsedMs / 1000).toFixed(2) +
          ' s</button>'
        : '') +
    '</div>'
  )
}
function metric(title, value, hint, symbol, color, section) {
  return (
    '<button class="metric panel" style="--tone:' +
    color +
    '" data-view="' +
    section +
    '"><div class="square">' +
    icon(symbol) +
    '</div><div><label>' +
    title +
    '</label><strong>' +
    value +
    '</strong><small>' +
    hint +
    '</small></div>' +
    icon('arrow-up-right') +
    '</button>'
  )
}
function tile(t, x, y, w, h) {
  const show = w >= 15 && h >= 11
  const title = t.name + ' · ' + size(t.bytes)
  return (
    '<button title="' +
    title +
    '" aria-label="' +
    title +
    '" data-filter="' +
    t.id +
    '" class="tile" style="left:' +
    x +
    '%;top:' +
    y +
    '%;width:' +
    w +
    '%;height:' +
    h +
    '%;--tone:' +
    t.color +
    '"><span>' +
    icon(t.icon) +
    (show ? '<b>' + t.name + '</b><small>' + size(t.bytes) + '</small>' : '') +
    '</span></button>'
  )
}
// Binary treemap. Split close to half along the longest display dimension.
function treemap(items, x = 0, y = 0, w = 100, h = 100) {
  if (items.length === 1) return tile(items[0], x, y, w, h)
  const amount = items.reduce((a, t) => a + t.bytes, 0)
  let n = 1,
    part = items[0].bytes
  while (
    n < items.length - 1 &&
    Math.abs(part + items[n].bytes - amount / 2) < Math.abs(part - amount / 2)
  )
    part += items[n++].bytes
  const r = part / amount,
    a = items.slice(0, n),
    b = items.slice(n)
  return w * 2 > h
    ? treemap(a, x, y, w * r, h) + treemap(b, x + w * r, y, w * (1 - r), h)
    : treemap(a, x, y, w, h * r) + treemap(b, x, y + h * r, w, h * (1 - r))
}
function overview() {
  const types = stats.filter((t) => t.bytes > 0).sort((a, b) => b.bytes - a.bytes)
  return (
    '<section class="metrics">' +
    metric('Total size', size(total), num(files.length) + ' files scanned', 'hard-drive', '#4969f4', 1) +
    metric('Duplicate size', size(extra), num(copies) + ' extra copies', 'copy', '#ed8c31', 2) +
    metric(
      'Similar images',
      num(data.similar.flat().length),
      num(data.similar.length) + ' groups to review',
      'images',
      '#925de8',
      3,
    ) +
    '</section>' +
    '<section class="panel mapcard"><div class="panelhead"><h2>Storage map</h2><button data-action="mapinfo" title="How to read the map">' +
    icon('info') +
    '</button><div class="grow"></div><small>By file type</small></div><div class="distribution"><div class="map">' +
    (types.length ? treemap(types) : '<div class="empty">No file bytes to map</div>') +
    '</div><div class="key">' +
    types
      .map(
        (t) =>
          '<button data-filter="' +
          t.id +
          '"><b class="dot" style="background:' +
          t.color +
          '"></b>' +
          t.name +
          '<strong>' +
          size(t.bytes) +
          '</strong><small>' +
          ((100 * t.bytes) / total < 0.1 ? '&lt;0.1' : ((100 * t.bytes) / total).toFixed(1)) +
          '%</small></button>',
      )
      .join('') +
    '</div></div></section><section class="panel table"><div class="panelhead"><h2>Largest files</h2><div class="grow"></div><button class="link" data-view="1">View all ' +
    icon('arrow-right') +
    '</button></div>' +
    table([...files].sort((a, b) => b.size - a.size).slice(0, 6), false) +
    '</section>'
  )
}
function glyph(f) {
  return (
    '<span class="glyph" style="--tone:' +
    f.type.color +
    '">' +
    icon(
      ['file-video', 'file-image', 'file-archive', 'file-text', 'file-audio', 'file-code-2', 'file'][
        f.type.id
      ],
    ) +
    '</span>'
  )
}
function date(f) {
  return f.modified
    ? new Date(f.modified * 1000).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '—'
}
function row(f) {
  return (
    '<button class="file grid" data-file="' +
    f.id +
    '" title="' +
    esc(f.path) +
    '">' +
    glyph(f) +
    '<b>' +
    esc(f.name) +
    '</b><span>' +
    esc(f.dir || 'Root folder') +
    '</span><span>' +
    date(f) +
    '</span><strong>' +
    size(f.size) +
    '</strong>' +
    icon('chevron-right') +
    '</button>'
  )
}
function table(rows, sort = true) {
  return (
    '<div class="labels grid">' +
    [
      ['name', 'Name'],
      ['dir', 'Folder'],
      ['date', 'Modified'],
      ['size', 'Size'],
    ]
      .map(
        ([k, s]) =>
          '<button ' +
          (sort ? 'data-sort="' + k + '"' : 'disabled') +
          '>' +
          s +
          (order.replace('-', '') === k
            ? icon((k === 'name' || k === 'dir') !== order.startsWith('-') ? 'arrow-up' : 'arrow-down')
            : '') +
          '</button>',
      )
      .join('') +
    '</div>' +
    rows.map(row).join('')
  )
}
function paginate(count, limit) {
  return count <= limit
    ? ''
    : '<div class="pagination"><button data-page="-1" ' +
        (page === 0 ? 'disabled' : '') +
        '>' +
        icon('chevron-left') +
        'Previous</button>Page ' +
        (page + 1) +
        ' of ' +
        Math.ceil(count / limit) +
        '<button data-page="1" ' +
        ((page + 1) * limit >= count ? 'disabled' : '') +
        '>Next' +
        icon('chevron-right') +
        '</button></div>'
}
function empty(label, description, symbol = 'search') {
  return (
    '<div class="empty panel">' +
    icon(symbol) +
    '<h2>' +
    label +
    '</h2><p>' +
    description +
    '</p><button class="outline" data-view="0">Back to overview</button></div>'
  )
}
function explorer() {
  if (query && matches === null) return '<div class="empty panel">Searching…</div>'
  const rows = files.filter(
    (f) => (filter < 0 || f.type.id === filter) && (!matches || matches.has(f.id)),
  )
  const key = order.replace('-', '')
  rows.sort(
    (a, b) =>
      (order.startsWith('-') ? -1 : 1) *
      (key === 'size'
        ? b.size - a.size
        : key === 'date'
          ? b.modified - a.modified
          : a[key].localeCompare(b[key], undefined, { numeric: true })),
  )
  if (!rows.length)
    return empty(
      'No matching files',
      query ? 'Try fewer words or part of a file name.' : 'This category is empty.',
    )
  return (
    '<section class="panel table"><div class="panelhead"><h2>' +
    num(rows.length) +
    ' files</h2><div class="grow"></div><small>' +
    size(sum(rows)) +
    (query ? ' · Paths and indexed text' : '') +
    '</small></div>' +
    table(rows.slice(page * pageSize, (page + 1) * pageSize)) +
    paginate(rows.length, pageSize) +
    '</section>'
  )
}
function image(f) {
  if (data.sample) {
    const shades = [
      ['#f7b679', '#cd7858', '#653446'],
      ['#cfb7fb', '#6b75ad', '#202849'],
      ['#a3dded', '#488abb', '#0f4d68'],
      ['#6986c4', '#394c9f', '#1a2153'],
      ['#ffd57c', '#c36a51', '#593238'],
      ['#acddbe', '#4e947f', '#164944'],
    ][f.art ?? 1]
    return (
      '<svg viewBox="0 0 300 168" class="art" style="filter:saturate(' +
      (0.85 + (f.id % 3) * 0.15) +
      ')"><rect width="300" height="168" fill="' +
      shades[0] +
      '"/><circle cx="186" cy="61" r="28" fill="#ffefd6"/><path d="M0 95L80 35L136 88L178 72L300 117V168H0Z" fill="' +
      shades[1] +
      '"/><path d="M0 135L67 104L135 130L240 68L300 106V168H0Z" fill="' +
      shades[2] +
      '"/></svg>'
    )
  }
  return '<div class="thumb" data-thumb="' + f.id + '">' + icon('image') + '</div>'
}
function groups() {
  const photos = view === 3,
    list = photos ? data.similar : data.duplicates
  if (!list.length)
    return empty(
      photos ? 'No similar images found' : 'No duplicate groups found',
      'Check Scan details for coverage and skipped files.',
      photos ? 'images' : 'copy-check',
    )
  const summary = photos
    ? 'Visual matches are estimates. Exact copies are grouped separately.'
    : 'Same size and BLAKE3 digest. Extra copies total ' + size(extra) + ' in logical bytes.'
  return (
    '<p class="summary">' +
    summary +
    '</p>' +
    list
      .slice(page * 8, page * 8 + 8)
      .map((g, j) => {
        const set = ids(g),
          limit = photos ? 6 : 8
        return (
          '<section class="panel group"><div class="panelhead"><h2>Group ' +
          String(page * 8 + j + 1).padStart(2, '0') +
          '</h2><span class="tag">' +
          g.length +
          (photos ? ' images' : ' copies') +
          '</span><div class="grow"></div><small>' +
          (photos ? size(sum(set)) + ' total' : size(set[0].size * (g.length - 1)) + ' extra') +
          '</small></div>' +
          (photos
            ? '<div class="gallery">' +
              set
                .slice(0, limit)
                .map(
                  (f) =>
                    '<button data-file="' +
                    f.id +
                    '">' +
                    image(f) +
                    '<b>' +
                    esc(f.name) +
                    '</b><small>' +
                    size(f.size) +
                    '</small></button>',
                )
                .join('') +
              '</div>'
            : table(set.slice(0, limit), false)) +
          (g.length > limit
            ? '<button class="link more" data-group="' +
              (page * 8 + j) +
              '">View all ' +
              g.length +
              ' files</button>'
            : '') +
          '</section>'
        )
      })
      .join('') +
    paginate(list.length, 8)
  )
}
function paint() {
  nav()
  $('main').innerHTML =
    heading() +
    (!files.length
      ? empty('This folder is empty', 'Select a different folder to start a new scan.', 'folder-open')
      : view === 0
        ? overview()
        : view === 1
          ? explorer()
          : groups())
  $('main').scrollTop = 0
  drawIcons()
  if (invoke) queuePreviews($('main'))
}
function queuePreviews(root) {
  previewQueue.push(...root.querySelectorAll('[data-thumb]'))
  pump()
}
function pump() {
  while (loading < 2 && previewQueue.length) {
    const node = previewQueue.shift()
    if (!node.isConnected) continue
    loading++
    invoke('preview', { id: +node.dataset.thumb })
      .then((bytes) => {
        if (!node.isConnected) return
        const img = new Image()
        img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))
        img.onload = img.onerror = () => URL.revokeObjectURL(img.src)
        node.replaceChildren(img)
      })
      .catch(() => (node.textContent = 'Preview unavailable'))
      .finally(() => {
        loading--
        pump()
      })
  }
}
function notify(message) {
  clearTimeout(toastTimer)
  $('toast').textContent = message
  $('toast').hidden = false
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3600)
}
function modal(title, body) {
  $('modal').innerHTML =
    '<div class="panelhead"><h2 id="title">' +
    esc(title) +
    '</h2><div class="grow"></div>' +
    (scanning ? '' : '<button data-action="close" aria-label="Close">' + icon('x') + '</button>') +
    '</div>' +
    body
  if (!$('modal').open) $('modal').showModal()
  drawIcons()
  if (invoke) queuePreviews($('modal'))
}
function inspect(f) {
  const preview =
    f.type.id === 1 && (data.sample ? f.art != null : /^(jpeg|jpg|png|webp|bmp)$/.test(f.ext))
  modal(
    'File details',
    '<div class="detail">' +
      (preview ? image(f) : glyph(f)) +
      '<h2>' +
      esc(f.name) +
      '</h2><p>' +
      esc(f.path) +
      '</p><p>' +
      size(f.size) +
      ' · ' +
      num(f.size) +
      ' bytes · ' +
      date(f) +
      '</p>' +
      (data.sample
        ? '<small>Sample entry · No local file attached</small>'
        : '<button class="primary" data-reveal="' +
          f.id +
          '">' +
          icon('folder-open') +
          'Show in folder</button>') +
      '</div>',
  )
}
function details() {
  const items = [
    ['Files scanned', num(files.length)],
    ['Text files indexed', num(data.indexed)],
    ['Text files skipped', num(data.textSkipped)],
    ['Skipped paths', num(data.skipped)],
    ['Unreadable hash candidates', num(data.hashErrors)],
    ['Image previews skipped', num(data.photoErrors)],
  ]
  modal(
    'Scan details',
    '<p>' +
      esc(data.root) +
      '</p>' +
      (data.sample ? '<p>These are fictional sample records for exploring Vortex.</p>' : '') +
      (data.truncated ? '<p>Partial scan. The 100,000 file limit was reached.</p>' : '') +
      items.map(([k, v]) => '<div class="pair">' + k + '<strong>' + v + '</strong></div>').join('') +
      '<p>Text search covers common UTF-8 text and source files up to 512 KB each and 64 MB in total. Image analysis supports JPEG, PNG, WebP and BMP up to 40 MB each.</p>',
  )
}
function help() {
  modal(
    'Quick guide',
    '<p><b>' +
      (!invoke ? 'Portfolio preview.' : 'Start with Choose folder.') +
      '</b> ' +
      (!invoke
        ? 'This browser preview uses sample records. Run Vortex.exe on Windows to scan a real folder.'
        : 'Choose a folder you trust. Vortex builds its index in memory and never deletes files. Rescan after changes.') +
      '</p><p><b>Search.</b> Press Ctrl K to find part of a path or whole words in supported text files. Click a file to see details.</p><p><b>Storage map.</b> Select a colored area to inspect that file type. Sizes are logical bytes. Hard links and compression can affect physical disk use.</p><p><b>Review.</b> Duplicates use file hashes. Similar images use a visual fingerprint and may include false matches.</p>',
  )
}
async function start(refresh, startup = false) {
  if (scanning) return
  if (!invoke) {
    help()
    return
  }
  scanning = true
  modal(
    'Choose a folder',
    '<p id="stage">Waiting for the folder picker…</p><progress id="bar"></progress><button id="stop" class="outline" data-action="cancel" hidden>Cancel scan</button>',
  )
  const interval = setInterval(async () => {
    const status = await invoke('progress').catch(() => null)
    if (!status || !$('stage') || !scanning) return
    const [step, n, total] = status
    $('stop').hidden = false
    $('stage').textContent =
      ['Preparing', 'Finding files', 'Indexing text', 'Verifying duplicates', 'Comparing images'][step] +
      ' · ' +
      num(n) +
      (total ? ' / ' + num(total) : '')
    if (total) {
      $('bar').max = total
      $('bar').value = n
    } else $('bar').removeAttribute('value')
  }, 220)
  try {
    const report = await invoke('scan', { refresh, startup })
    if (report) {
      load(report)
      notify(
        'Scan complete · ' +
          num(files.length) +
          ' files' +
          (report.truncated ? ' · Partial results' : ''),
      )
    }
  } catch (e) {
    notify(String(e))
  } finally {
    scanning = false
    clearInterval(interval)
    $('modal').close()
  }
}
$('modal').oncancel = (e) => {
  if (scanning) e.preventDefault()
}
$('modal').onclose = () => {
  if (!$('modal').open) $('modal').replaceChildren()
}
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button')
  if (!b || b.disabled) return
  const d = b.dataset
  if (d.view != null) go(+d.view)
  if (d.filter != null) go(1, +d.filter)
  if (d.file != null) inspect(files[+d.file])
  if (d.sort) {
    order = order === d.sort ? '-' + d.sort : d.sort
    page = 0
    paint()
  }
  if (d.page) {
    page += +d.page
    paint()
  }
  if (d.group != null) {
    const group = (view === 2 ? data.duplicates : data.similar)[+d.group]
    go(1)
    matches = new Set(group)
    paint()
  }
  if (d.reveal != null) {
    try {
      await invoke('reveal', { id: +d.reveal })
      $('modal').close()
    } catch (err) {
      $('modal').close()
      notify(String(err))
    }
  }
  switch (d.action) {
    case 'help':
      help()
      break
    case 'mapinfo':
      modal(
        'Storage map',
        '<p>Each area represents the share of total file bytes taken up by a file type. Click a block or its legend to see matching files, largest first.</p>',
      )
      break
    case 'details':
      details()
      break
    case 'choose':
      start(false)
      break
    case 'refresh':
      start(true)
      break
    case 'cancel':
      b.disabled = true
      b.textContent = 'Stopping…'
      await invoke('cancel')
      break
    case 'close':
      $('modal').close()
      break
  }
})
$('query').oninput = () => {
  clearTimeout(timer)
  const token = ++version
  query = $('query').value.trim()
  if (!query) {
    go(1)
    return
  }
  view = 1
  filter = -1
  page = 0
  matches = null
  timer = setTimeout(async () => {
    try {
      const q = query.toLowerCase()
      const result = data.sample
        ? files
            .filter((f) => f.path.toLowerCase().includes(q) || f.body.toLowerCase().includes(q))
            .map((f) => f.id)
        : await invoke('search', { query })
      if (token === version) {
        matches = new Set(result)
        paint()
      }
    } catch (e) {
      if (token === version) notify(String(e))
    }
  }, 160)
}
document.addEventListener('keydown', (e) => {
  if ($('modal').open) return
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    $('query').focus()
    $('query').select()
  }
  if (e.key === 'Escape' && query) go(1)
})
if (!invoke) $('choose').hidden = true
load(window.sampleReport())
async function boot() {
  const mode = await invoke('startup_mode')
  if (mode === 'sample') return
  await start(false, true)
  if (mode !== 'test') return
  let passed = false
  try {
    const result = await invoke('search', { query: 'quartzneedle' })
    const rendered = document.querySelectorAll('.file').length
    const thumbnail = files.find((f) => f.ext === 'png')
    const jpeg = thumbnail ? await invoke('preview', { id: thumbnail.id }) : null
    passed =
      !data.sample &&
      rendered === Math.min(files.length, 6) &&
      result.length === 2 &&
      data.duplicates.length === 1 &&
      (!thumbnail || jpeg.byteLength > 20)
  } finally {
    await invoke('test_result', { passed })
  }
}
if (invoke) boot().catch((e) => notify(String(e)))
