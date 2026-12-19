// Synthetic records keep the portfolio preview independent of the user's disk.
window.sampleReport = function () {
  const files = [],
    duplicates = [],
    similar = []
  const add = (path, mb, body = '', art = null) => {
    const id = files.length
    files.push({
      path,
      size: Math.round(mb * 1048576),
      modified: 1778889600 - ((id * 58419) % 13680000),
      body,
      art,
    })
    return id
  }
  const pair = (path, size, other, body = '') => {
    const id = add(path, size, body)
    duplicates.push([id, add(other, size, body)])
  }
  add('ภาพยนตร์/แอตแลนติกเหนือ - ฉบับตัดต่อ.mov', 4280)
  add('ท่องเที่ยว/ไอซ์แลนด์/พระอาทิตย์เที่ยงคืน.mp4', 2980)
  pair('สตูดิโอ/รวมผลงาน 2026.mp4', 1660, 'คลังงาน/รวมผลงาน - สำเนา.mp4')
  add('งานออกแบบ/ชุดโลโก้.zip', 1450)
  add('บันทึกงาน/เปิดตัวสินค้า.mkv', 1250)
  add('งานออกแบบ/ภาพสินค้า.psd', 1130)
  pair('สำรอง/ซอร์สโค้ด.zip', 865, 'ดาวน์โหลด/ซอร์สโค้ด (1).zip')
  pair('เพลง/บันทึกเสียง.wav', 418, 'คลังงาน/บันทึกเสียง.wav')
  pair('งานออกแบบ/แคตตาล็อก.pdf', 116, 'ดาวน์โหลด/แคตตาล็อกฉบับจริง.pdf', 'campaign identity typography')
  add('บันทึก/รายละเอียดโครงการ.md', 0.34, 'งบประมาณโครงการถ่ายภาพและกำหนดส่งงาน photography campaign budget concept and timeline')
  const scenes = [
    'เนินทราย',
    'พลบค่ำบนเขา',
    'ชายฝั่งแปซิฟิก',
    'ยามโพล้เพล้',
    'แสงกลางทะเลทราย',
    'ทะเลสาบกลางป่า',
  ]
  scenes.forEach((name, i) =>
    similar.push(
      [0, 1, 2].map((j) =>
        add('ภาพถ่าย/' + name + ['.jpg', ' - แต่งสี.jpg', ' - ย่อขนาด.webp'][j], 42 - i * 2 - j * 8, '', i),
      ),
    ),
  )
  const batches = [
    ['คลิปวิดีโอ', 'ฉาก', 'mov', 13, 195],
    ['ภาพถ่าย', 'ภาพ', 'jpg', 352, 16],
    ['เพลง', 'เพลงที่', 'flac', 72, 31],
    ['คลังงาน', 'สำเนา', 'zip', 9, 205],
    ['งานวิจัย', 'บันทึกภาคสนาม', 'pdf', 129, 23],
    ['โครงการ', 'โมดูล', 'rs', 215, 0.09],
    ['วัสดุ', 'พื้นผิว', 'bin', 14, 62],
    ['โครงการ', 'ภูมิประเทศ', 'obj', 6, 55],
  ]
  for (const [dir, prefix, ext, count, mb] of batches) {
    for (let i = 0; i < count; i++) {
      const file = prefix + ' ' + String(i + 1).padStart(3, '0') + '.' + ext
      const n = mb * (1 + ((i * 53) % 91) / 190)
      if (i % 27 === 18) pair(dir + '/' + file, n, 'สำรอง/' + file)
      else add(dir + '/' + file, n, ext === 'rs' ? 'fn main render geometry vertex vector' : '')
    }
  }
  return {
    root: 'โฟลเดอร์งานสตูดิโอ',
    files,
    duplicates,
    similar,
    indexed: files.filter((f) => f.body).length,
    skipped: 0,
    textSkipped: 0,
    hashErrors: 0,
    photoErrors: 0,
    elapsedMs: 0,
    sample: true,
  }
}
