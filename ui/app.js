'use strict'
const $ = (id) => document.getElementById(id)
const invoke = window.__TAURI__?.core.invoke
const icon = (name) => '<i data-lucide="' + name + '"></i>'
const esc = (v) =>
  String(v).replace(
    /[&<>"']/g,
    (s) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[s],
  )
const num = (n) => n.toLocaleString('th-TH')
function size(n) {
  let unit = 0
  while (n >= 1024 && unit < 5) {
    n /= 1024
    unit++
  }
  return Number(n.toFixed(n < 10 ? 2 : 1)) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB', 'PB'][unit]
}
const categories = [
  ['วิดีโอ', 'film', '#4969f4', 'mov mp4 mkv avi webm wmv m4v flv mts ogv'],
  ['รูปภาพ', 'image', '#9465e9', 'jpeg jpg png gif bmp svg heic avif webp psd tiff tif raw dng'],
  ['ไฟล์บีบอัด', 'archive', '#1aafa2', 'zip rar tar gz 7z bz2 xz zst iso'],
  ['เอกสาร', 'file-text', '#f5a34b', 'doc docx xls xlsx csv txt md pdf ppt pptx rtf epub odt'],
  ['เสียง', 'music', '#ef7188', 'mp3 wav flac aac m4a ogg opus aiff wma'],
  [
    'โค้ด',
    'code-2',
    '#529ade',
    'rs toml java py ts tsx js mjs go html css json yaml yml c cpp h jsx sql sh xml',
  ],
  ['อื่น ๆ', 'box', '#8794aa', ''],
].map(([name, icon, color, list], id) => ({ name, icon, color, list: list.split(' '), id }))
const sections = [
  ['ภาพรวม', 'layout-dashboard'],
  ['ไฟล์ทั้งหมด', 'files'],
  ['ไฟล์ซ้ำ', 'copy'],
  ['ภาพคล้ายกัน', 'images'],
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
let machineGroup = null,
  fetchToken = 0
const needsCheck = (section) => data.machine && !(section === 2 ? data.checkedDup : data.checkedPix)
const ids = (g) => g.map((i) => files[i])
const sum = (rows) => rows.reduce((s, f) => s + f.size, 0)
function decorate(f, id) {
  const path = f.path.replaceAll('\\', '/')
  const name = path.split('/').pop()
  const ext = name.includes('.') ? name.split('.').pop().toLowerCase() : ''
  const type = ext
    ? categories.find((c) => c.list.includes(ext)) || categories.at(-1)
    : categories.at(-1)
  return { ...f, id, name, ext, dir: path.slice(0, -name.length - 1), type }
}
function load(report) {
  data = report
  if (data.machine) Object.assign(data, { duplicates: [], similar: [], hashErrors: 0, photoErrors: 0 })
  files = data.files.map(decorate)
  total = sum(files)
  stats = categories.map((c) => {
    if (data.machine) return { ...c, count: data.totals[c.id][0], bytes: data.totals[c.id][1] }
    const group = files.filter((f) => f.type === c)
    return { ...c, bytes: sum(group), count: group.length }
  })
  if (data.machine) total = stats.reduce((n, c) => n + c.bytes, 0)
  $('query').placeholder = data.machine
    ? 'ค้นหาชื่อไฟล์หรือพาธทุกไดรฟ์…'
    : 'ค้นหาชื่อไฟล์หรือข้อความในไฟล์…'
  extra = data.duplicates.reduce((n, g) => n + files[g[0]].size * (g.length - 1), 0)
  copies = data.duplicates.reduce((n, g) => n + g.length - 1, 0)
  $('rescan').hidden = !!(data.sample || data.noFolder)
  $('query').disabled = !!data.noFolder
  document.querySelector('.foot [data-action="details"]').disabled = !!data.noFolder
  go(0)
}
function go(section, type = -1, group = null) {
  machineGroup = data.machine ? group : null
  selectedFiles.clear()
  selectionBar()
  version++
  clearTimeout(timer)
  view = section
  filter = type
  page = 0
  order = 'size'
  matches = !data.machine && group ? new Set(group) : null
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
            (needsCheck(i) ? '–' : num(i === 2 ? data.duplicates.length : data.similar.length)) +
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
  const title = query ? 'ผลการค้นหา' : filter >= 0 ? categories[filter].name : sections[view][0]
  const hint = data.sample
    ? '<span class="tag">ข้อมูลตัวอย่าง</span>'
    : data.machine && data.skipped
      ? '<span class="tag warn">ข้าม ' + num(data.skipped) + ' รายการ</span>'
      : data.truncated || data.skipped || data.photoErrors || data.textSkipped || data.hashErrors
        ? '<span class="tag warn">สแกนได้บางส่วน</span>'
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
      ? '<button class="outline" data-action="help">' + icon('info') + 'เกี่ยวกับตัวอย่าง</button>'
      : !data.sample
        ? '<button class="outline" data-action="details">' +
          icon('check-circle-2') +
          'สแกนเสร็จใน ' +
          (data.elapsedMs / 1000).toFixed(2) +
          ' วินาที</button>'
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
    metric(
      'ขนาดรวม',
      size(total),
      num(data.count ?? files.length) + ' ไฟล์ที่สแกน',
      'hard-drive',
      '#4969f4',
      1,
    ) +
    metric(
      'ขนาดไฟล์ซ้ำ',
      needsCheck(2) ? 'ตรวจสอบ' : size(extra),
      needsCheck(2) ? 'ยังไม่ได้ตรวจ' : num(copies) + ' สำเนา',
      'copy',
      '#ed8c31',
      2,
    ) +
    metric(
      'ภาพคล้ายกัน',
      needsCheck(3) ? 'ตรวจสอบ' : num(data.similar.reduce((n, g) => n + g.length, 0)),
      needsCheck(3) ? 'ยังไม่ได้ตรวจ' : num(data.similar.length) + ' กลุ่มที่ควรตรวจ',
      'images',
      '#925de8',
      3,
    ) +
    '</section>' +
    '<section class="panel mapcard"><div class="panelhead"><h2>แผนที่การใช้พื้นที่</h2><button data-action="mapinfo" title="วิธีอ่านแผนที่">' +
    icon('info') +
    '</button><div class="grow"></div><small>แยกตามประเภทไฟล์</small></div><div class="distribution"><div class="map">' +
    (types.length ? treemap(types) : '<div class="empty">ไม่มีข้อมูลขนาดไฟล์</div>') +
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
    '</div></div></section><section class="panel table"><div class="panelhead"><h2>ไฟล์ขนาดใหญ่ที่สุด</h2><div class="grow"></div><button class="link" data-view="1">ดูทั้งหมด ' +
    icon('arrow-right') +
    '</button></div>' +
    table(
      data.machine ? files.slice(0, 6) : [...files].sort((a, b) => b.size - a.size).slice(0, 6),
      false,
    ) +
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
    ? new Date(f.modified * 1000).toLocaleDateString('th-TH', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      })
    : '—'
}
function fileButton(f) {
  return (
    '<button class="file grid" data-file="' +
    f.id +
    '" title="' +
    esc(f.path) +
    '">' +
    mini(f) +
    '<b>' +
    esc(f.name) +
    '</b><span>' +
    esc(f.dir || 'โฟลเดอร์หลัก') +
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
      ['name', 'ชื่อไฟล์'],
      ['dir', 'โฟลเดอร์'],
      ['date', 'แก้ไขล่าสุด'],
      ['size', 'ขนาด'],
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
        'ก่อนหน้า</button>หน้า ' +
        (page + 1) +
        ' จาก ' +
        Math.ceil(count / limit) +
        '<button data-page="1" ' +
        ((page + 1) * limit >= count ? 'disabled' : '') +
        '>ถัดไป' +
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
    '</p><button class="outline" data-view="0">กลับไปที่ภาพรวม</button></div>'
  )
}
function explorer() {
  if (query && matches === null) return '<div class="empty panel">กำลังค้นหา…</div>'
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
      'ไม่พบไฟล์ที่ตรงกัน',
      query ? 'ลองลดจำนวนคำหรือพิมพ์ชื่อไฟล์เพียงบางส่วน' : 'ยังไม่มีไฟล์ประเภทนี้',
    )
  return (
    '<section class="panel table"><div class="panelhead"><h2>' +
    num(rows.length) +
    ' ไฟล์</h2><div class="grow"></div><small>' +
    size(sum(rows)) +
    (query ? ' · ค้นจากตำแหน่งและข้อความในไฟล์' : '') +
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
      photos ? 'ไม่พบภาพที่คล้ายกัน' : 'ไม่พบไฟล์ซ้ำ',
      'ดูจำนวนไฟล์ที่ตรวจแล้วและไฟล์ที่ข้ามในหน้ารายละเอียดการสแกน',
      photos ? 'images' : 'copy-check',
    )
  const summary = photos
    ? data.machine
      ? 'อาจมีทั้งภาพเหมือนและภาพที่ต่างกัน กดที่ภาพเพื่อเปิดตรวจสอบก่อนเลือก'
      : 'ภาพในกลุ่มนี้อาจเป็นคนละภาพกัน กดที่ภาพเพื่อดูขนาดใหญ่ ส่วนไฟล์ที่เหมือนกันอยู่ในเมนูไฟล์ซ้ำ'
    : 'ไฟล์ในกลุ่มเดียวกันมีขนาดและค่าแฮช BLAKE3 ตรงกัน สำเนามีขนาดรวม ' + size(extra) + ' ตามขนาดไฟล์'
  return (
    '<p class="summary">' +
    summary +
    '</p>' +
    list
      .slice(page * 8, page * 8 + 8)
      .map((g, j) => {
        const set = ids(data.machine ? g.slice(0, 8) : g),
          limit = photos ? 6 : 8
        return (
          '<section class="panel group"><div class="panelhead"><h2>กลุ่มที่ ' +
          String(page * 8 + j + 1).padStart(2, '0') +
          '</h2><span class="tag">' +
          g.length +
          (photos ? ' ภาพ' : ' ไฟล์') +
          '</span><div class="grow"></div><small>' +
          (photos
            ? set.length < g.length
              ? 'กดดูทั้งหมดด้านล่าง'
              : 'รวม ' + size(sum(set))
            : 'ซ้ำ ' + size(set[0].size * (g.length - 1))) +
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
              '">ดูทั้งหมด ' +
              g.length +
              ' ไฟล์</button>'
            : '') +
          '</section>'
        )
      })
      .join('') +
    paginate(list.length, 8)
  )
}
async function machineView(token) {
  let body
  const main = $('main')
  main.innerHTML = heading() + '<p class="summary" role="status">กำลังโหลดรายการ…</p>'
  try {
    if (view === 1) {
      const result = await invoke('computer_page', { query, filter, order, page, subset: machineGroup })
      if (token !== fetchToken) return
      const rows = result.rows.map(([id, f]) => (files[id] = decorate(f, id)))
      body = rows.length
        ? '<section class="panel table"><div class="panelhead"><h2>' +
          num(result.count) +
          ' ไฟล์</h2><div class="grow"></div><small>' +
          size(result.bytes) +
          (query ? ' · ค้นจากชื่อและพาธ' : '') +
          '</small></div>' +
          table(rows) +
          paginate(result.count, pageSize) +
          '</section>'
        : empty(
            'ไม่พบไฟล์ที่ตรงกัน',
            query ? 'ลองค้นด้วยชื่อไฟล์บางส่วนหรือชื่อไดรฟ์' : 'ยังไม่มีไฟล์ประเภทนี้',
          )
    } else if (needsCheck(view)) {
      const photos = view === 3
      body =
        '<section class="empty panel">' +
        icon(photos ? 'images' : 'copy') +
        '<h2>' +
        (photos ? 'เปรียบเทียบภาพทุกไดรฟ์' : 'ตรวจไฟล์ซ้ำข้ามไดรฟ์') +
        '</h2><p>' +
        (photos
          ? 'ตรวจภาพ JPEG, PNG, WebP และ BMP ขนาดไม่เกิน 40 MiB ต่อภาพ'
          : 'เทียบเนื้อหาด้วย BLAKE3 เฉพาะไฟล์ที่มีขนาดเท่ากันและไม่ว่าง') +
        '</p><button class="primary" data-action="deep">' +
        icon('search') +
        (photos ? 'เริ่มเปรียบเทียบภาพ' : 'เริ่มตรวจไฟล์ซ้ำ') +
        '</button><p>อาจใช้เวลานาน ยกเลิกได้ทุกเมื่อ ไม่มีการลบอัตโนมัติ</p></section>'
    } else {
      const list = view === 2 ? data.duplicates : data.similar
      const ids = list.slice(page * 8, page * 8 + 8).flatMap((g) => g.slice(0, 8))
      const rows = ids.length ? await invoke('computer_entries', { ids }) : []
      if (token !== fetchToken) return
      for (const [id, f] of rows) files[id] = decorate(f, id)
      body = groups()
    }
  } catch (e) {
    if (token !== fetchToken) return
    body = empty('อ่านรายการไม่ได้', 'กรุณาสแกนอีกครั้ง')
    notify(String(e))
  }
  main.innerHTML = heading() + body
  main.scrollTop = 0
  drawIcons()
  queuePreviews(main)
}
function paint() {
  ++fetchToken
  nav()
  if (data.machine && view > 0) return machineView(fetchToken)
  if (data.noFolder) {
    document.querySelectorAll('nav button').forEach((b) => (b.disabled = true))
    $('main').innerHTML =
      '<section class="empty panel">' +
      icon('folder-open') +
      '<h2>เลือกโฟลเดอร์ในเครื่องของคุณ</h2><p>ค้นหาไฟล์ ดูรูปและวิดีโอ หรือตรวจไฟล์ซ้ำในโฟลเดอร์ที่เลือก</p>' +
      '<button class="primary" data-action="computer">' +
      icon('hard-drive') +
      'สแกนทั้งเครื่อง</button>' +
      '<small>แอปจะไม่ย้ายไฟล์จนกว่าคุณจะเลือกและยืนยัน</small></section>'
    drawIcons()
    return
  }
  $('main').innerHTML =
    heading() +
    (!files.length
      ? empty('โฟลเดอร์นี้ว่าง', 'เลือกโฟลเดอร์อื่นเพื่อเริ่มสแกน', 'folder-open')
      : view === 0
        ? overview()
        : view === 1
          ? explorer()
          : groups())
  $('main').scrollTop = 0
  drawIcons()
  queuePreviews($('main'))
}
function queuePreviews(root) {
  previewQueue.push(...root.querySelectorAll('[data-thumb],[data-frame]'))
  pump()
}
function pump() {
  while (loading < 2 && previewQueue.length) {
    const node = previewQueue.shift()
    if (!node.isConnected) continue
    loading++
    if (node.dataset.frame != null) {
      videoFrame(node).finally(() => {
        loading--
        pump()
      })
      continue
    }
    invoke('preview', { id: +node.dataset.thumb })
      .then((bytes) => {
        if (!node.isConnected) return
        const img = new Image()
        img.src = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }))
        img.onload = img.onerror = () => URL.revokeObjectURL(img.src)
        node.replaceChildren(img)
      })
      .catch(() => (node.textContent = 'แสดงตัวอย่างไม่ได้'))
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
  releaseMedia()
  $('modal').innerHTML =
    '<div class="panelhead"><h2 id="title">' +
    esc(title) +
    '</h2><div class="grow"></div>' +
    (scanning || deleting
      ? ''
      : '<button data-action="close" aria-label="ปิด">' + icon('x') + '</button>') +
    '</div>' +
    body
  if (!$('modal').open) $('modal').showModal()
  drawIcons()
  if (invoke) queuePreviews($('modal'))
}
const selectedFiles = new Set()
let activeFile = null,
  browsing = [],
  deleting = false
function isPicture(f) {
  return /^(jpe?g|gif|webp|bmp|png|avif)$/.test(f.ext)
}
function isClip(f) {
  return /^(mp4|mov|m4v|webm|mkv|avi|ogv)$/.test(f.ext)
}
function mediaUrl(f) {
  return data.sample ? 'demo.mp4' : window.__TAURI__.core.convertFileSrc(String(f.id), 'vortexmedia')
}
function mini(f) {
  if (isPicture(f)) {
    if (data.sample) return '<span class="mini">' + image({ ...f, art: f.art ?? f.id % 6 }) + '</span>'
    if (/^(png|bmp|jpe?g|webp)$/.test(f.ext))
      return '<span class="mini" data-thumb="' + f.id + '">' + icon('image') + '</span>'
  }
  if (isClip(f))
    return '<span class="mini videoIcon" data-frame="' + f.id + '">' + icon('play') + '</span>'
  return glyph(f)
}
function videoFrame(node) {
  return new Promise((resolve) => {
    const v = document.createElement('video')
    v.muted = true
    v.playsInline = true
    v.preload = 'auto'
    let finished = false
    const end = () => {
      if (finished) return
      finished = true
      clearTimeout(timeout)
      v.onloadedmetadata = v.onseeked = v.onerror = null
      v.removeAttribute('src')
      v.load()
      resolve()
    }
    const timeout = setTimeout(end, 5500)
    v.onerror = end
    v.onloadedmetadata = () => {
      v.currentTime = Math.min(1, v.duration * 0.25 || 0)
    }
    v.onseeked = () => {
      if (node.isConnected && v.videoWidth) {
        const canvas = document.createElement('canvas')
        canvas.width = 120
        canvas.height = 80
        const scale = Math.max(120 / v.videoWidth, 80 / v.videoHeight)
        const w = v.videoWidth * scale,
          h = v.videoHeight * scale
        canvas.getContext('2d').drawImage(v, (120 - w) / 2, (80 - h) / 2, w, h)
        node.prepend(canvas)
      }
      end()
    }
    v.src = mediaUrl(files[+node.dataset.frame])
  })
}
function releaseMedia() {
  const v = $('modal').querySelector('video')
  if (v) {
    v.pause()
    v.onerror = null
    v.removeAttribute('src')
    v.load()
  }
}
function inspect(f, keep = false) {
  if (!keep)
    browsing = [...new Set([...$('main').querySelectorAll('[data-file]')].map((n) => +n.dataset.file))]
  activeFile = f.id
  const picture = isPicture(f),
    clip = isClip(f)
  const large = picture || clip
  const idx = browsing.indexOf(f.id)
  const media = picture
    ? data.sample
      ? image({ ...f, art: f.art ?? f.id % 6 })
      : '<img id="picture" alt="' + esc(f.name) + '">'
    : clip
      ? '<video controls playsinline preload="metadata" id="viewerVideo" aria-label="เครื่องเล่นวิดีโอ"></video>'
      : glyph(f)
  const warning = picture
    ? 'ไม่สามารถเปิดรูปได้ รูปอาจใหญ่เกิน 40 MiB หรือเป็นชนิดที่เครื่องไม่รองรับ'
    : 'ไม่สามารถเล่นคลิปนี้ได้ โปรดตรวจสอบรูปแบบไฟล์หรือตัวถอดรหัสของเครื่อง'
  const nav = (delta, symbol, label) =>
    '<button aria-label="' +
    label +
    '" title="' +
    label +
    '" data-cycle="' +
    delta +
    '" ' +
    (browsing.length < 2 ? 'disabled' : '') +
    '>' +
    icon(symbol) +
    '</button>'
  modal(
    large ? (picture ? 'ดูรูปภาพ' : 'เล่นวิดีโอ') : 'รายละเอียดไฟล์',
    '<div class="detail ' +
      (large ? 'viewer' : '') +
      '">' +
      (large
        ? '<div class="stage">' + media + '<span hidden id="broken">' + warning + '</span></div>'
        : media) +
      '<div class="viewnav">' +
      nav(-1, 'chevron-left', 'ไฟล์ก่อนหน้า') +
      '<div><h2>' +
      esc(f.name) +
      '</h2><small>' +
      size(f.size) +
      ' · ' +
      date(f) +
      (idx >= 0 ? ' · ' + (idx + 1) + ' / ' + browsing.length : '') +
      '</small></div>' +
      nav(1, 'chevron-right', 'ไฟล์ถัดไป') +
      '</div>' +
      '<p>' +
      esc(f.path) +
      '</p>' +
      (data.sample ? '<small>สื่อจำลองสำหรับลองใช้งาน · ไม่มีผลกับไฟล์จริง</small>' : '') +
      '<div class="actions">' +
      (picture
        ? '<button class="outline" data-action="zoom">' + icon('maximize') + 'ขยายภาพ</button>'
        : '') +
      (!data.sample
        ? '<button class="primary" data-reveal="' +
          f.id +
          '">' +
          icon('folder-open') +
          'เปิดตำแหน่งไฟล์</button>'
        : '') +
      '<button class="danger" data-remove="' +
      f.id +
      '">' +
      icon('trash-2') +
      'ลบไฟล์</button></div></div>',
  )
  const el = $('picture') || $('viewerVideo')
  if (el) {
    el.onerror = () => {
      el.hidden = true
      if ($('broken')) $('broken').hidden = false
    }
    el.src = mediaUrl(f)
  }
  if ($('picture')) $('picture').onclick = () => toggleZoom()
  $('modal').scrollTop = 0
}
function toggleZoom() {
  const stage = $('modal').querySelector('.stage')
  if (!stage) return
  const on = stage.classList.toggle('zoom')
  $('modal').querySelector('[data-action="zoom"]').innerHTML =
    icon(on ? 'minimize' : 'maximize') + (on ? 'ย่อภาพ' : 'ขยายภาพ')
  drawIcons()
}
function cycle(step) {
  if (browsing.length < 2) return
  const idx = (browsing.indexOf(activeFile) + step + browsing.length) % browsing.length
  inspect(files[browsing[idx]], true)
}
document.addEventListener('keydown', (e) => {
  if (
    !$('modal').open ||
    !$('modal').querySelector('.viewnav') ||
    e.target.matches('video,input') ||
    document.fullscreenElement
  )
    return
  if (['ArrowRight', 'ArrowLeft'].includes(e.key)) {
    e.preventDefault()
    cycle(e.key === 'ArrowRight' ? 1 : -1)
  }
})
function row(f) {
  return (
    '<div class="rowwrap"><input type="checkbox" data-mark="' +
    f.id +
    '" aria-label="เลือก ' +
    esc(f.name) +
    '" ' +
    (selectedFiles.has(f.id) ? 'checked' : '') +
    '>' +
    fileButton(f) +
    '</div>'
  )
}
function selectionBar() {
  const bar = $('selection')
  bar.hidden = !selectedFiles.size
  if (!bar.hidden) {
    bar.innerHTML =
      '<span>เลือก ' +
      num(selectedFiles.size) +
      ' ไฟล์ · ' +
      size(sum(ids([...selectedFiles]))) +
      '</span><button data-action="unselect">ยกเลิก</button><button class="danger" data-action="discard">' +
      icon('trash-2') +
      'ลบที่เลือก</button>'
    drawIcons()
  }
}
document.addEventListener('change', (e) => {
  if (e.target.dataset.mark == null) return
  const id = +e.target.dataset.mark
  if (e.target.checked && selectedFiles.size >= 100) {
    e.target.checked = false
    notify('เลือกได้ครั้งละไม่เกิน 100 ไฟล์')
    return
  }
  if (e.target.checked) selectedFiles.add(id)
  else selectedFiles.delete(id)
  selectionBar()
})
let pendingIds = []
function askDelete(selected) {
  if (!selected.length || deleting) return
  pendingIds = [...selected]
  const sameGroup = data.duplicates.some((g) => g.every((id) => selected.includes(id)))
  modal(
    data.sample ? 'ลบรายการตัวอย่าง?' : 'ย้ายไปถังรีไซเคิล?',
    '<p><b>' +
      selected.length +
      ' ไฟล์ · ' +
      size(sum(ids(selected))) +
      '</b></p>' +
      '<div class="removeList">' +
      ids(selected)
        .map((f) => '<div>' + esc(f.path) + '<small>' + size(f.size) + '</small></div>')
        .join('') +
      '</div>' +
      (sameGroup ? '<p class="red">คุณเลือกทุกสำเนาในกลุ่มไฟล์ซ้ำอย่างน้อยหนึ่งกลุ่ม</p>' : '') +
      (data.sample
        ? '<p>การทดลองนี้จะซ่อนเฉพาะรายการจำลอง เปิดหน้านี้ใหม่เพื่อคืนค่าตัวอย่าง</p>'
        : '<p>ตรวจสอบชื่อไฟล์ก่อนยืนยัน แอปจะขอย้ายไฟล์ไปถังรีไซเคิลของ Windows หาก Windows เตือนว่าจะลบถาวร ให้กดยกเลิก</p>') +
      '<div class="actions"><button class="outline" data-action="close">ยกเลิก</button><button id="confirmDelete" class="danger" data-action="confirm">' +
      icon('trash-2') +
      (data.sample ? 'ลบตัวอย่าง' : 'ย้ายไปถังรีไซเคิล') +
      '</button></div>',
  )
  $('modal').querySelector('.outline').focus()
}
function removeSample(items) {
  const kept = [],
    map = new Map()
  data.files.forEach((f, i) => {
    if (!items.includes(i)) {
      map.set(i, kept.length)
      kept.push(f)
    }
  })
  const update = (list) =>
    list.map((g) => g.filter((i) => map.has(i)).map((i) => map.get(i))).filter((g) => g.length > 1)
  load({
    ...data,
    files: kept,
    duplicates: update(data.duplicates),
    similar: update(data.similar),
    indexed: kept.filter((f) => f.body).length,
  })
}
async function confirmDelete() {
  if (deleting || !pendingIds.length || !$('confirmDelete')) return
  const target = pendingIds
  pendingIds = []
  if (data.sample) {
    $('modal').close()
    removeSample(target)
    notify('ลบเฉพาะรายการตัวอย่างแล้ว')
    return
  }
  if (!invoke) return
  deleting = true
  modal('กำลังย้ายไฟล์', '<p>กำลังติดต่อถังรีไซเคิลของ Windows…</p><progress></progress>')
  let message
  try {
    const count = await invoke('recycle_files', { rows: target.map((id) => [id, files[id].path]) })
    message =
      count === target.length
        ? 'ย้ายไปถังรีไซเคิลแล้ว ' + count + ' ไฟล์'
        : 'ย้ายสำเร็จ ' + count + ' จาก ' + target.length + ' ไฟล์'
  } catch (e) {
    message = String(e)
  } finally {
    deleting = false
    $('modal').close()
  }
  await start(true)
  notify(message)
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button')
  if (!b || b.disabled) return
  const d = b.dataset
  if (d.cycle) cycle(+d.cycle)
  if (d.remove != null) askDelete([+d.remove])
  if (d.action === 'zoom') toggleZoom()
  if (d.action === 'discard') askDelete([...selectedFiles])
  if (d.action === 'unselect') {
    selectedFiles.clear()
    document.querySelectorAll('[data-mark]').forEach((x) => (x.checked = false))
    selectionBar()
  }
  if (d.action === 'confirm') confirmDelete()
})

function details() {
  if (data.machine) {
    modal(
      'รายละเอียดการสแกน',
      '<p>รวม ' +
        num(data.count) +
        ' ไฟล์ · ' +
        size(total) +
        '</p>' +
        data.drives
          .map(
            (d) =>
              '<div class="pair">' +
              esc(d.root) +
              ' · ' +
              num(d.count) +
              ' ไฟล์ · ข้าม ' +
              num(d.skipped) +
              ' รายการ<strong>' +
              size(d.bytes) +
              '</strong></div>',
          )
          .join('') +
        '<p>ข้ามไฟล์หรือโฟลเดอร์ที่เข้าไม่ได้ ลิงก์ จุดเชื่อมต่อ ไฟล์ออฟไลน์ ถังรีไซเคิล และ System Volume Information</p>' +
        '<p>ค้นจากชื่อและพาธ หากต้องการค้นข้อความในไฟล์ ให้เลือกสแกนเฉพาะโฟลเดอร์</p>' +
        '<p>ไฟล์ซ้ำ · ' +
        (data.checkedDup
          ? num(data.duplicates.length) + ' กลุ่ม ข้าม ' + num(data.hashErrors) + ' ไฟล์'
          : 'ยังไม่ได้ตรวจ') +
        '<br>ภาพคล้ายกัน · ' +
        (data.checkedPix
          ? num(data.similar.length) + ' กลุ่ม ข้าม ' + num(data.photoErrors) + ' ไฟล์'
          : 'ยังไม่ได้ตรวจ') +
        '</p>',
    )
    return
  }
  const items = [
    ['ไฟล์ที่สแกน', num(files.length)],
    ['ไฟล์ที่ค้นหาเนื้อหาได้', num(data.indexed)],
    ['ไฟล์ข้อความที่ข้าม', num(data.textSkipped)],
    ['รายการที่ข้าม', num(data.skipped)],
    ['ไฟล์ที่อ่านเพื่อเทียบแฮชไม่ได้', num(data.hashErrors)],
    ['รูปภาพที่ข้ามการวิเคราะห์', num(data.photoErrors)],
  ]
  modal(
    'รายละเอียดการสแกน',
    '<p>' +
      esc(data.root) +
      '</p>' +
      (data.sample ? '<p>รายการเหล่านี้เป็นข้อมูลจำลองสำหรับทดลองใช้ Vortex</p>' : '') +
      (data.truncated ? '<p>แสดงเพียงบางส่วน เพราะสแกนครบขีดจำกัด 100,000 ไฟล์แล้ว</p>' : '') +
      items.map(([k, v]) => '<div class="pair">' + k + '<strong>' + v + '</strong></div>').join('') +
      '<p>ค้นหาเนื้อหาในไฟล์ข้อความและโค้ด UTF-8 ขนาดไม่เกิน 512 KiB ต่อไฟล์ รวม 64 MiB ต่อรอบ วิเคราะห์ภาพ JPEG, PNG, WebP และ BMP ขนาดไม่เกิน 40 MiB ต่อภาพ</p>',
  )
}
function help() {
  modal(
    'วิธีใช้งาน',
    '<p><b>' +
      (!invoke
        ? 'ตัวอย่างสำหรับลองใช้งาน'
        : 'ปุ่ม “ทั้งเครื่อง” ค้นจากชื่อและพาธทุกไดรฟ์ภายใน กด “ไฟล์ซ้ำ” หรือ “ภาพคล้ายกัน” เพื่อเริ่มตรวจเนื้อหาแยกต่างหาก ใช้ “เลือกโฟลเดอร์” เพื่อค้นข้อความในไฟล์') +
      '</b> ' +
      (!invoke
        ? 'หน้านี้ใช้ข้อมูลและคลิปจำลอง หากต้องการดูไฟล์ในเครื่อง ให้เปิด Vortex.exe บน Windows'
        : 'เลือกโฟลเดอร์ที่เชื่อถือได้ แอปเก็บดัชนีในหน่วยความจำ กดช่องเลือกหน้าไฟล์เพื่อย้ายหลายรายการไปถังรีไซเคิล กรุณาตรวจชื่อก่อนยืนยัน') +
      '</p><p><b>ค้นหา</b> กด Ctrl K แล้วพิมพ์ชื่อไฟล์หรือข้อความ กดชื่อไฟล์เพื่อเปิดดูรูปหรือเล่นคลิป ใช้ปุ่มลูกศรซ้ายขวาเพื่อเปลี่ยนไฟล์ และกด Esc เพื่อปิด</p><p><b>แผนที่การใช้พื้นที่</b> กดพื้นที่สีเพื่อดูไฟล์แต่ละประเภท ขนาดไฟล์อาจต่างจากพื้นที่ดิสก์ที่ใช้จริง</p><p><b>ตรวจไฟล์ซ้ำ</b> แอปเทียบค่าแฮชเพื่อหาไฟล์ซ้ำ ส่วนภาพคล้ายกันเป็นผลประมาณจากลักษณะภาพ ควรเปิดเปรียบเทียบด้วยตาอีกครั้ง</p>',
  )
}
async function start(refresh, startup = false, whole = false, deep = false) {
  if (scanning) return
  if (!invoke) {
    help()
    return
  }
  scanning = true
  const machine = whole || (refresh && data.machine)
  const pictures = view === 3
  modal(
    deep ? (pictures ? 'เปรียบเทียบภาพ' : 'ตรวจไฟล์ซ้ำ') : machine ? 'สแกนทั้งเครื่อง' : 'เลือกโฟลเดอร์',
    '<p id="stage">' +
      (deep ? 'กำลังเตรียมข้อมูล…' : machine ? 'กำลังสำรวจไดรฟ์ภายใน…' : 'กำลังรอให้เลือกโฟลเดอร์…') +
      '</p><progress id="bar"></progress><button id="stop" class="outline" data-action="cancel" hidden>ยกเลิกการสแกน</button>',
  )
  const interval = setInterval(async () => {
    const status = await invoke('progress').catch(() => null)
    if (!status || !$('stage') || !scanning) return
    const [step, n, total] = status
    $('stop').hidden = false
    $('stage').textContent =
      [
        'กำลังเตรียมข้อมูล',
        'กำลังค้นหาไฟล์',
        'กำลังสร้างดัชนีข้อความ',
        'กำลังตรวจไฟล์ซ้ำ',
        'กำลังเปรียบเทียบภาพ',
        'กำลังจัดเรียงไฟล์',
      ][step] +
      ' · ' +
      num(n) +
      (total ? ' / ' + num(total) : '')
    if (total) {
      $('bar').max = total
      $('bar').value = n
    } else $('bar').removeAttribute('value')
  }, 220)
  try {
    if (deep) {
      const result = await invoke('analyze_computer', { pictures })
      if (pictures) {
        data.checkedPix = true
        data.photoErrors = result.errors
        data.similar = result.groups
      } else {
        data.checkedDup = true
        data.hashErrors = result.errors
        data.duplicates = result.groups
        extra = result.extra
        copies = result.groups.reduce((n, g) => n + g.length - 1, 0)
      }
      paint()
      notify('พบ ' + num(result.groups.length) + ' กลุ่ม · ข้าม ' + num(result.errors) + ' ไฟล์')
      return
    }
    const report = machine ? await invoke('scan_computer') : await invoke('scan', { refresh, startup })
    if (report) {
      load(report)
      await invoke('displayed')
      notify(
        'สแกนเสร็จแล้ว · ' +
          num(data.count ?? files.length) +
          ' ไฟล์' +
          (report.truncated ? ' · ผลลัพธ์บางส่วน' : ''),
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
  if (scanning || deleting) e.preventDefault()
}
$('modal').onclose = () => {
  if (!$('modal').open) {
    releaseMedia()
    $('modal').replaceChildren()
  }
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
    go(1, -1, group)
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
        'แผนที่การใช้พื้นที่',
        '<p>ขนาดของแต่ละบล็อกแสดงสัดส่วนพื้นที่ของไฟล์แต่ละประเภท กดบล็อกสีหรือชื่อประเภทเพื่อดูรายการเรียงจากไฟล์ใหญ่ไปเล็ก</p>',
      )
      break
    case 'details':
      details()
      break
    case 'computer':
      start(false, false, true)
      break
    case 'deep':
      start(false, false, false, true)
      break
    case 'choose':
      start(false)
      break
    case 'refresh':
      start(true)
      break
    case 'cancel':
      b.disabled = true
      b.textContent = 'กำลังหยุด…'
      await invoke('cancel')
      break
    case 'close':
      $('modal').close()
      break
  }
})
$('query').oninput = () => {
  clearTimeout(timer)
  selectedFiles.clear()
  selectionBar()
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
      if (data.machine) {
        machineGroup = null
        paint()
        return
      }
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
if (!invoke) {
  $('choose').hidden = true
  load(window.sampleReport())
} else {
  $('computer').hidden = false
  load({ noFolder: true, files: [], duplicates: [], similar: [] })
}
async function boot() {
  const mode = await invoke('startup_mode')
  if (mode === 'all') return start(false, false, true)
  if (mode === 'choose') return start(false)
  await start(false, true)
  if (mode !== 'test') return
  let passed = false
  try {
    const result = await invoke('search', { query: 'quartzneedle' })
    const rendered = document.querySelectorAll('.file').length
    const thumbnail = files.find((f) => f.ext === 'png')
    const jpeg = thumbnail ? await invoke('preview', { id: thumbnail.id }) : null
    const clip = files.find((f) => f.ext === 'mp4')
    if (thumbnail) {
      inspect(thumbnail)
      await $('picture').decode()
      if (!$('picture').naturalWidth) throw Error('Image check failed')
    }
    if (clip) {
      inspect(clip)
      const v = $('viewerVideo')
      v.muted = true
      await new Promise((ok, fail) => {
        v.addEventListener('loadedmetadata', ok, { once: true })
        v.addEventListener('error', fail, { once: true })
      })
      await new Promise((ok, fail) => {
        v.addEventListener('seeked', ok, { once: true })
        v.addEventListener('error', fail, { once: true })
        v.currentTime = v.duration * 0.7
      })
      const pos = v.currentTime
      await v.play()
      await new Promise((ok) => setTimeout(ok, 550))
      if (!(v.currentTime > pos && v.videoWidth > 0)) throw Error('Playback check failed')
      v.pause()
    }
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
