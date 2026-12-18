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
  add('Films/North Atlantic - Final Cut.mov', 4280)
  add('Travel/Iceland/Midnight Sun.mp4', 2980)
  pair('Studio/Showreel 2026.mp4', 1660, 'Archive/Showreel - copy.mp4')
  add('Design/Brand assets.zip', 1450)
  add('Recordings/Launch keynote.mkv', 1250)
  add('Design/Product renders.psd', 1130)
  pair('Backups/Source bundle.zip', 865, 'Downloads/source (1).zip')
  pair('Music/Studio session.wav', 418, 'Archive/Studio session.wav')
  pair('Design/Lookbook.pdf', 116, 'Downloads/lookbook-final.pdf', 'campaign identity typography')
  add('Notes/Project brief.md', 0.34, 'photography campaign budget concept and timeline')
  const scenes = [
    'Dune study',
    'Alpine dusk',
    'Pacific coast',
    'Blue hour',
    'Desert light',
    'Forest lake',
  ]
  scenes.forEach((name, i) =>
    similar.push(
      [0, 1, 2].map((j) =>
        add('Photos/' + name + ['.jpg', ' - edit.jpg', ' - small.webp'][j], 42 - i * 2 - j * 8, '', i),
      ),
    ),
  )
  const batches = [
    ['Footage', 'Sequence', 'mov', 13, 195],
    ['Photos', 'Frame', 'jpg', 352, 16],
    ['Music', 'Track', 'flac', 72, 31],
    ['Archive', 'Snapshot', 'zip', 9, 205],
    ['Research', 'Field notes', 'pdf', 129, 23],
    ['Projects', 'Module', 'rs', 215, 0.09],
    ['Materials', 'Texture', 'bin', 14, 62],
    ['Projects', 'Terrain', 'obj', 6, 55],
  ]
  for (const [dir, prefix, ext, count, mb] of batches) {
    for (let i = 0; i < count; i++) {
      const file = prefix + ' ' + String(i + 1).padStart(3, '0') + '.' + ext
      const n = mb * (1 + ((i * 53) % 91) / 190)
      if (i % 27 === 18) pair(dir + '/' + file, n, 'Backup/' + file)
      else add(dir + '/' + file, n, ext === 'rs' ? 'fn main render geometry vertex vector' : '')
    }
  }
  return {
    root: 'Studio workspace',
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
