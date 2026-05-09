// 预设图库聚合：扫描所有预设主题文件夹，按字母聚合成 { A: [url,...], ..., Z: [url,...] }
// 给 LetterLoader / 随机主题等需要"任意字母图"的场景使用
const folderModules = {
  tool: import.meta.glob('../../example/example_tool/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
  scarp: import.meta.glob('../../example/example_scarp/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
  garbage2: import.meta.glob('../../example/example_garbage2/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
  garbage: import.meta.glob('../../example/example_garbage/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
  architecture: import.meta.glob('../../example/example_architecture/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
}

export const ALL_PRESET_ASSETS = (() => {
  const out = {}
  for (let i = 0; i < 26; i++) out[String.fromCharCode(65 + i)] = []
  Object.values(folderModules).forEach((mod) => {
    Object.entries(mod).forEach(([filePath, url]) => {
      const fileName = filePath.split('/').pop() || ''
      const m = fileName.match(/^([a-zA-Z])/)
      if (!m) return
      out[m[1].toUpperCase()].push(url)
    })
  })
  return out
})()

// 工具：按字母拿一张随机图（拿不到返回 null）
export function pickRandomAssetForLetter(letter) {
  const pool = ALL_PRESET_ASSETS[letter] || []
  if (!pool.length) return null
  return pool[Math.floor(Math.random() * pool.length)]
}
