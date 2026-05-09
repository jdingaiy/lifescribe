import { Fragment, useMemo, useRef, useState, useEffect, useCallback } from 'react'
import ReactCrop from 'react-image-crop'
import 'react-image-crop/dist/ReactCrop.css'
import { flushSync } from 'react-dom'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import JSZip from 'jszip'
import { get as idbGet, set as idbSet } from 'idb-keyval'
import './App.css'
import { pickRandomHomeCopy } from './data/homeCopy'
import LetterLoader from './components/LetterLoader'
import iconArrowLeft from './assets/Arrow left.svg'
import iconAlignLeft from './assets/Align left.svg'
import iconAlignCenter from './assets/Align center.svg'
import iconAlignRight from './assets/Align right.svg'
import iconPlus from './assets/Plus.svg'
import iconRemoveBg from './assets/removebg.svg'
import iconClose from './assets/X.svg'
import iconRatio11 from './assets/1_1.svg'
import iconRatio34 from './assets/3_4.svg'
import iconRatio916 from './assets/9_16.svg'

// ── 预设主题模块加载 ──
const folderModules = {
  tool: import.meta.glob('../example/example_tool/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
  scarp: import.meta.glob('../example/example_scarp/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
  garbage2: import.meta.glob('../example/example_garbage2/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
  garbage: import.meta.glob('../example/example_garbage/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
  architecture: import.meta.glob('../example/example_architecture/*.{png,jpg,jpeg,webp,gif,svg}', { eager: true, import: 'default' }),
}

// ── 主题表 ──
// 单预设主题（每个对应一个文件夹）
const SINGLE_PRESET_THEMES = [
  { id: 'tool', name: '工具主题', folders: ['tool'] },
  { id: 'scarp', name: '裂缝主题', folders: ['scarp'] },
  { id: 'garbage2', name: '铁器主题', folders: ['garbage2'] },
  { id: 'garbage', name: '垃圾堆主题', folders: ['garbage'] },
  { id: 'architecture', name: '建筑主题', folders: ['architecture'] },
]
// 随机主题：独立分类，融合所有预设 + 我的主题资源
const RANDOM_THEME_ID = 'random'
const RANDOM_THEME_NAME = '随机主题'

function shuffleArray(arr) {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

// 把若干文件夹聚合成 { letter: [url,...] }
function buildThemeAssets(folders, { shuffle = false } = {}) {
  const out = {}
  folders.forEach((folder) => {
    Object.entries(folderModules[folder] || {}).forEach(([filePath, imageUrl]) => {
      const fileName = filePath.split('/').pop() || ''
      const letterMatch = fileName.match(/^([a-zA-Z])/)
      if (!letterMatch) return
      const letter = letterMatch[1].toUpperCase()
      if (!out[letter]) out[letter] = []
      out[letter].push(imageUrl)
    })
  })
  if (shuffle) {
    Object.keys(out).forEach((letter) => {
      out[letter] = shuffleArray(out[letter])
    })
  }
  return out
}

// 创建 26 个空字母的 assets
function createEmptyAssets() {
  const out = {}
  for (let i = 0; i < 26; i++) out[String.fromCharCode(65 + i)] = []
  return out
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

// 自动裁切透明边缘，返回紧贴主体的 blob
async function autoCropTransparent(blob) {
  const url = URL.createObjectURL(blob)
  try {
    const img = await loadImage(url)
    const canvas = document.createElement('canvas')
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0)

    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const { data, width, height } = imageData
    let minX = width, maxX = 0, minY = height, maxY = 0

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 8) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }

    if (minX > maxX || minY > maxY) return blob

    const cropW = maxX - minX + 1
    const cropH = maxY - minY + 1
    const out = document.createElement('canvas')
    out.width = cropW
    out.height = cropH
    out.getContext('2d').drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH)

    return new Promise((resolve) => out.toBlob(resolve, 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })
}

function buildCollageLines(inputText, fixedImages) {
  return inputText.split('\n').map((line, lineIndex) =>
    line.split('').map((char, charIndex) => {
      const upperChar = char.toUpperCase()
      const isLetter = upperChar >= 'A' && upperChar <= 'Z'
      const key = `${lineIndex}-${charIndex}`

      if (!isLetter) {
        return { key: `${key}-space`, type: 'space', value: char }
      }

      return {
        key: `${key}-${upperChar}`,
        type: 'letter',
        value: upperChar,
        image: fixedImages[key] || '',
      }
    }),
  )
}

async function computeCollageDimensions(collageLines) {
  const scale = 3
  const lineHeight = 86 * scale
  const lineGap = 8 * scale
  const placeholderWidth = 86 * scale
  const spaceWidth = 43 * scale
  const padding = 16 * scale

  const lineTotals = await Promise.all(
    collageLines.map(async (line) => {
      const widths = await Promise.all(
        line.map(async (item) => {
          if (item.type === 'space') return spaceWidth
          if (item.image) {
            const image = await loadImage(item.image)
            return Math.round((image.naturalWidth / image.naturalHeight) * lineHeight)
          }
          return placeholderWidth
        }),
      )
      return widths.reduce((sum, w) => sum + w, 0)
    }),
  )

  const contentWidth = Math.max(1, Math.max(...lineTotals))
  return {
    width: contentWidth + padding * 2,
    height: collageLines.length * lineHeight + Math.max(0, collageLines.length - 1) * lineGap + padding * 2,
  }
}

async function generateCollageBlob(collageLines, textAlign = 'left', fixedCanvasSize = null) {
  const scale = 3
  const lineHeight = 86 * scale
  const lineGap = 8 * scale
  const placeholderWidth = 86 * scale
  const spaceWidth = 43 * scale
  const padding = 16 * scale

  const lineMetrics = await Promise.all(
    collageLines.map(async (line) => {
      const widths = await Promise.all(
        line.map(async (item) => {
          if (item.type === 'space') {
            return spaceWidth
          }
          if (item.image) {
            const image = await loadImage(item.image)
            return Math.round((image.naturalWidth / image.naturalHeight) * lineHeight)
          }
          return placeholderWidth
        }),
      )
      return {
        widths,
        lineTotal: widths.reduce((sum, width) => sum + width, 0),
      }
    }),
  )

  const contentWidth = Math.max(1, Math.max(...lineMetrics.map((metric) => metric.lineTotal)))
  const canvasWidth = fixedCanvasSize ? fixedCanvasSize.width : contentWidth + padding * 2
  const canvasHeight = fixedCanvasSize
    ? fixedCanvasSize.height
    : collageLines.length * lineHeight + Math.max(0, collageLines.length - 1) * lineGap + padding * 2

  const canvas = document.createElement('canvas')
  canvas.width = canvasWidth
  canvas.height = canvasHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Unable to create canvas context')
  }

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvasWidth, canvasHeight)
  ctx.font = `${72 * scale}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
  ctx.textBaseline = 'middle'

  for (let lineIndex = 0; lineIndex < collageLines.length; lineIndex++) {
    const line = collageLines[lineIndex]
    const lineWidth = lineMetrics[lineIndex].lineTotal
    let startX = padding

    if (textAlign === 'center') {
      startX = (canvasWidth - lineWidth) / 2
    } else if (textAlign === 'right') {
      startX = canvasWidth - padding - lineWidth
    }

    let x = startX
    const y = padding + lineIndex * (lineHeight + lineGap)

    for (let itemIndex = 0; itemIndex < line.length; itemIndex++) {
      const item = line[itemIndex]
      const width = lineMetrics[lineIndex].widths[itemIndex]

      if (item.type === 'space') {
        x += width
        continue
      }

      if (item.image) {
        const image = await loadImage(item.image)
        ctx.drawImage(image, x, y, width, lineHeight)
        x += width
        continue
      }

      ctx.fillStyle = '#fff'
      ctx.fillRect(x, y, width, lineHeight)
      ctx.strokeStyle = '#bdbdbd'
      ctx.setLineDash([6 * scale, 6 * scale])
      ctx.strokeRect(x + 1, y + 1, width - 2, lineHeight - 2)
      ctx.fillStyle = '#111'
      ctx.textAlign = 'center'
      ctx.fillText(item.value, x + width / 2, y + lineHeight / 2)
      x += width
    }
  }

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        throw new Error('Unable to create image blob')
      }
      resolve(blob)
    }, 'image/png')
  })
}

async function generatePNGSequence(inputText, fixedImages, textAlign = 'left') {
  const zip = new JSZip()
  const textArray = inputText.split('\n').flatMap((line, lineIndex) =>
    line.split('').map((char, charIndex) => ({ char, lineIndex, charIndex })),
  )

  const finalCollageLines = buildCollageLines(inputText, fixedImages)
  const fixedCanvasSize = await computeCollageDimensions(finalCollageLines)

  for (let i = 1; i <= textArray.length; i++) {
    const currentChars = textArray.slice(0, i)
    const lineMap = {}

    currentChars.forEach(({ char, lineIndex, charIndex }) => {
      if (!lineMap[lineIndex]) {
        lineMap[lineIndex] = []
      }
      lineMap[lineIndex][charIndex] = char
    })

    const currentText = Object.keys(lineMap)
      .sort((a, b) => Number(a) - Number(b))
      .map((lineIdx) => {
        const chars = lineMap[lineIdx] || []
        return chars.join('')
      })
      .join('\n')

    const collageLines = buildCollageLines(currentText, fixedImages)
    const blob = await generateCollageBlob(collageLines, textAlign, fixedCanvasSize)
    const fileName = `${String(i).padStart(3, '0')}.png`
    zip.file(fileName, blob)
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' })
  return zipBlob
}

async function downloadPNGSequence(inputText, fixedImages, textAlign) {
  const zipBlob = await generatePNGSequence(inputText, fixedImages, textAlign)
  const url = URL.createObjectURL(zipBlob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'collage_sequence.zip'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

// ── 日期 hook：返回「5月8日 / 星期五」 ──
function useTodayDate() {
  return useMemo(() => {
    const now = new Date()
    const month = now.getMonth() + 1
    const day = now.getDate()
    const weekdays = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六']
    return {
      monthDay: `${month}月${day}日`,
      weekday: weekdays[now.getDay()],
    }
  }, [])
}

// 把 wttr.in 返回的英文天气描述映射成中文 + emoji
function mapWeather(text) {
  const t = text.trim().toLowerCase()
  const table = [
    { keys: ['sunny', 'clear'], desc: '晴', icon: '☀️' },
    { keys: ['partly cloudy'], desc: '多云', icon: '⛅️' },
    { keys: ['cloudy', 'overcast'], desc: '阴', icon: '☁️' },
    { keys: ['mist', 'fog', 'haze'], desc: '雾', icon: '🌫️' },
    { keys: ['light rain', 'drizzle', 'patchy rain'], desc: '小雨', icon: '🌦️' },
    { keys: ['rain', 'shower'], desc: '雨', icon: '🌧️' },
    { keys: ['thunder'], desc: '雷雨', icon: '⛈️' },
    { keys: ['snow', 'sleet', 'blizzard'], desc: '雪', icon: '🌨️' },
  ]
  for (const row of table) {
    if (row.keys.some((k) => t.includes(k))) return row
  }
  return { desc: '多云', icon: '⛅️' }
}

// ── 天气 hook：调用 wttr.in；失败时使用默认 ──
function useWeather() {
  const [weather, setWeather] = useState({ desc: '多云', icon: '⛅️' })
  useEffect(() => {
    let alive = true
    fetch('https://wttr.in/?format=%C')
      .then((r) => (r.ok ? r.text() : Promise.reject()))
      .then((text) => {
        if (!alive || !text) return
        setWeather(mapWeather(text))
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])
  return weather
}

// ── 自定义主题持久化（IndexedDB via idb-keyval；图片仍以 dataURL 内嵌） ──
// 选 IndexedDB 的理由：
// 1) 容量 ≫ sessionStorage（几 MB → 几百 MB ~ 几 GB），多张高清图也不会爆
// 2) 跨 tab 共享、刷新/关闭浏览器不会丢
// 3) 未来打包成 App（Capacitor / Tauri）时 WebView 直接复用同一套 API
const CUSTOM_THEMES_KEY = 'custom_themes_v1'

async function loadCustomThemes() {
  try {
    const fromIdb = await idbGet(CUSTOM_THEMES_KEY)
    if (Array.isArray(fromIdb)) {
      return fromIdb.map((t) => ({ ...t, assets: t.assets || createEmptyAssets() }))
    }
    // 一次性兼容老版本：把残留在 sessionStorage 里的数据迁移到 IndexedDB
    if (typeof sessionStorage !== 'undefined') {
      const legacy = sessionStorage.getItem(CUSTOM_THEMES_KEY)
      if (legacy) {
        try {
          const parsed = JSON.parse(legacy)
          if (Array.isArray(parsed)) {
            const normalized = parsed.map((t) => ({ ...t, assets: t.assets || createEmptyAssets() }))
            await idbSet(CUSTOM_THEMES_KEY, normalized)
            sessionStorage.removeItem(CUSTOM_THEMES_KEY)
            return normalized
          }
        } catch { /* ignore parse error */ }
      }
    }
    return []
  } catch (e) {
    console.warn('[customThemes] load failed:', e)
    return []
  }
}

async function saveCustomThemes(themes) {
  try {
    await idbSet(CUSTOM_THEMES_KEY, themes)
  } catch (e) {
    // IndexedDB 几乎不会爆配额，但保险起见仍兜底
    console.warn('[customThemes] save failed:', e)
  }
}

// 调试用：开发模式下打印一次本地存储占用，便于观察实际开销
async function logStorageUsage() {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return
  try {
    const { usage = 0, quota = 0 } = await navigator.storage.estimate()
    const mb = (n) => (n / 1024 / 1024).toFixed(1)
    console.info(`[storage] 本地已用 ${mb(usage)} MB / 上限约 ${mb(quota)} MB`)
  } catch { /* noop */ }
}

// 内联铅笔图标（编辑主题名）
function PencilIcon(props) {
  return (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true" {...props}>
      <path d="M11.207 2.207a1.5 1.5 0 1 1 2.121 2.121l-7.97 7.97-2.829.707.707-2.828 7.97-7.97z"
        stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" fill="none" />
    </svg>
  )
}

// ── 顶部 Header ──
function HomeHeader({ themes, activeThemeId, onPickTheme, onCreateTheme, onRenameTheme, onDeleteTheme, copy }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [stuck, setStuck] = useState(false)
  const date = useTodayDate()
  const weather = useWeather()
  const activeTheme = themes.find((t) => t.id === activeThemeId) || themes[0]
  const sentinelRef = useRef(null)

  // 点击外部关闭菜单
  useEffect(() => {
    if (!menuOpen) return
    const handler = (e) => {
      if (!e.target.closest('.home-theme-popover') && !e.target.closest('.home-theme-picker')) {
        setMenuOpen(false)
      }
    }
    document.addEventListener('click', handler)
    return () => document.removeEventListener('click', handler)
  }, [menuOpen])

  // 监听 sentinel 是否离开视口顶部 → 主题行进入吸顶状态
  // 注意：sentinel 高度为 0，intersectionRatio 永远是 0，必须用 isIntersecting 判断
  useEffect(() => {
    const el = sentinelRef.current
    if (!el) return
    const ob = new IntersectionObserver(
      ([entry]) => {
        // sentinel 在视口内 = 还没吸顶；完全离开视口 = 主题行已吸顶
        setStuck(!entry.isIntersecting)
      },
      { threshold: 0 },
    )
    ob.observe(el)
    return () => ob.disconnect()
  }, [])

  const randomTheme = themes.find((t) => t.kind === 'random')
  const presetThemes = themes.filter((t) => t.kind === 'preset')
  const customThemes = themes.filter((t) => t.kind === 'custom')

  // 用 Fragment：让 home-theme-row 直接成为 <main> 的子元素，
  // 这样 sticky 的"参考容器"是整个主页，而不是被高度只有自己的 header 限制
  return (
    <>
      <header className="home-header-top">
        <div className="home-header-meta">
          <span>{date.monthDay}</span>
          <span>{date.weekday}</span>
          <span className="home-weather">
            <span className="home-weather-icon" aria-hidden="true">{weather.icon}</span>
            {weather.desc}
          </span>
        </div>
        <h1 className="home-title">{copy?.title ?? '我是生活印诗机'}</h1>
        <p className="home-subtitle">{copy?.subtitle ?? '把日常字母印进诗里'}</p>
      </header>

      {/* 哨兵：放在 sticky 元素正上方，用 IO 检测吸顶时机 */}
      <div ref={sentinelRef} className="home-theme-sentinel" aria-hidden="true" />

      <div className={`home-theme-row ${stuck ? 'is-stuck' : ''}`}>
        {/* 吸顶时由 .home-theme-pill 自己呈现两个独立的毛玻璃气泡，并列展示 */}
        <div className="home-theme-pill">
          <button
            type="button"
            className="home-theme-picker"
            onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v) }}
          >
            <span>{activeTheme?.name || RANDOM_THEME_NAME}</span>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M2 4.5l4 4 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>

        <div className="home-theme-pill">
          <button type="button" className="home-theme-create" onClick={onCreateTheme}>
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </svg>
            <span>创建主题</span>
          </button>
        </div>

        {menuOpen ? (
          <div className="home-theme-popover" onClick={(e) => e.stopPropagation()}>
            {randomTheme ? (
              <button
                type="button"
                className={`home-theme-popover-item ${randomTheme.id === activeThemeId ? 'is-active' : ''}`}
                onClick={() => { onPickTheme(randomTheme.id); setMenuOpen(false) }}
              >
                {randomTheme.name}
              </button>
            ) : null}

            {presetThemes.length > 0 ? (
              <>
                <div className="home-theme-popover-section-title">预设主题</div>
                {presetThemes.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={`home-theme-popover-item ${t.id === activeThemeId ? 'is-active' : ''}`}
                    onClick={() => { onPickTheme(t.id); setMenuOpen(false) }}
                  >
                    {t.name}
                  </button>
                ))}
              </>
            ) : null}

            {customThemes.length > 0 ? (
              <>
                <div className="home-theme-popover-section-title">我的主题</div>
                {customThemes.map((t) => (
                  <div key={t.id} className={`home-theme-popover-item-row ${t.id === activeThemeId ? 'is-active' : ''}`}>
                    <button
                      type="button"
                      className="home-theme-popover-item home-theme-popover-item--in-row"
                      onClick={() => { onPickTheme(t.id); setMenuOpen(false) }}
                    >
                      {t.name}
                    </button>
                    <button
                      type="button"
                      className="home-theme-popover-icon-btn"
                      aria-label="重命名主题"
                      onClick={() => { setMenuOpen(false); onRenameTheme(t.id) }}
                    >
                      <PencilIcon />
                    </button>
                    <button
                      type="button"
                      className="home-theme-popover-icon-btn"
                      aria-label="删除主题"
                      onClick={() => { setMenuOpen(false); onDeleteTheme(t.id) }}
                    >
                      <img src={iconClose} width={12} height={12} alt="" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  )
}

// ── 通用：主题名称输入弹窗 ──
function ThemeNameModal({ mode, initialName = '', onClose, onSubmit }) {
  const [value, setValue] = useState(initialName)
  const inputRef = useRef(null)
  const title = mode === 'edit' ? '重命名主题' : '创建新主题'
  const confirmLabel = mode === 'edit' ? '保存' : '创建'

  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const trimmed = value.trim()
  const submit = () => {
    if (!trimmed) return
    onSubmit(trimmed)
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="confirm-card theme-name-card" onClick={(e) => e.stopPropagation()}>
        <p className="confirm-title">{title}</p>
        <input
          ref={inputRef}
          className="theme-name-input"
          value={value}
          maxLength={24}
          placeholder="主题名称"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); submit() }
            if (e.key === 'Escape') onClose()
          }}
        />
        <div className="confirm-actions">
          <button type="button" className="confirm-btn confirm-btn-cancel" onClick={onClose}>
            取消
          </button>
          <button type="button" className="confirm-btn confirm-btn-save" onClick={submit} disabled={!trimmed}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── 通用：删除主题确认弹窗 ──
function DeleteThemeModal({ themeName, onClose, onConfirm }) {
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="confirm-card" onClick={(e) => e.stopPropagation()}>
        <p className="confirm-title">删除主题「{themeName}」？</p>
        <p className="confirm-desc">该主题下的所有素材都将丢失，操作不可恢复。</p>
        <div className="confirm-actions">
          <button type="button" className="confirm-btn confirm-btn-cancel" onClick={onClose}>
            取消
          </button>
          <button type="button" className="confirm-btn confirm-btn-delete" onClick={onConfirm}>
            删除
          </button>
        </div>
      </div>
    </div>
  )
}

function CollectionPage({
  themes,
  activeThemeId,
  setActiveThemeId,
  assetsByLetter,
  setAssetsByLetter,
  onCreateTheme,
  onRenameTheme,
  onDeleteTheme,
  copy,
}) {
  const letters = useMemo(
    () => Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index)),
    [],
  )
  const activeTheme = themes.find((t) => t.id === activeThemeId) || themes[0]
  const isCustom = activeTheme?.kind === 'custom'
  const isRandomTheme = activeTheme?.kind === 'random'
  // 单预设主题不允许展开列表；只有 random 与 custom 可展开
  const allowExpand = isCustom || isRandomTheme
  // 仅自定义主题可上传/编辑
  const editable = isCustom

  const [activeLetter, setActiveLetter] = useState('')
  const [activeRowLastLetter, setActiveRowLastLetter] = useState('')
  const [closingLetter, setClosingLetter] = useState('')
  const [closingRowLastLetter, setClosingRowLastLetter] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [sheetClosing, setSheetClosing] = useState(false)
  const [swipeIndicatorVisible, setSwipeIndicatorVisible] = useState(false)

  const [contextAsset, setContextAsset] = useState(null)
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  const [bgRemoval, setBgRemoval] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const [cropState, setCropState] = useState(null)
  const [completedCrop, setCompletedCrop] = useState(null)
  const [flySave, setFlySave] = useState(null)

  // 橡皮擦：history 存 ImageData 快照（每 stroke 之前），用于撤销；strokeCount 仅用于触发重渲染
  const [eraseStrokeCount, setEraseStrokeCount] = useState(0)
  const eraseCanvasRef = useRef(null)
  const eraseHistoryRef = useRef([])
  const eraseStrokeRef = useRef({ active: false, lastX: 0, lastY: 0 })

  const cropImgRef = useRef(null)
  const imageProcImgRef = useRef(null)
  const bgRemovalJobRef = useRef(0)
  const bgRemovalWorkerRef = useRef(null)

  const uploadInputRef = useRef(null)
  const cameraInputRef = useRef(null)
  const cardRefs = useRef({})
  const uploadLetterRef = useRef('')
  const prevActiveLetterRef = useRef('')
  const prevAssetCountRef = useRef(0)
  const swipeRef = useRef(null)
  const swipeHideTimerRef = useRef(null)

  // 切换主题时收起任何展开面板与状态
  useEffect(() => {
    setActiveLetter('')
    setActiveRowLastLetter('')
    setClosingLetter('')
    setClosingRowLastLetter('')
  }, [activeThemeId])

  useEffect(() => () => {
    bgRemovalWorkerRef.current?.terminate()
    bgRemovalWorkerRef.current = null
  }, [])

  // 卸载时清掉滑动指示器的隐藏定时器
  useEffect(() => () => {
    if (swipeHideTimerRef.current) clearTimeout(swipeHideTimerRef.current)
  }, [])

  const showSwipeIndicator = useCallback(() => {
    if (swipeHideTimerRef.current) {
      clearTimeout(swipeHideTimerRef.current)
      swipeHideTimerRef.current = null
    }
    setSwipeIndicatorVisible(true)
  }, [])

  const scheduleHideSwipeIndicator = useCallback((delay = 700) => {
    if (swipeHideTimerRef.current) clearTimeout(swipeHideTimerRef.current)
    swipeHideTimerRef.current = setTimeout(() => {
      setSwipeIndicatorVisible(false)
      swipeHideTimerRef.current = null
    }, delay)
  }, [])

  // 弹层打开时禁止页面滚动
  useEffect(() => {
    const isOpen = pickerOpen || !!contextAsset || !!deleteConfirm || !!bgRemoval || !!flySave
    document.body.style.overflow = isOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [pickerOpen, contextAsset, deleteConfirm, bgRemoval, flySave])

  useEffect(() => {
    if (bgRemoval?.status !== 'loading') { setElapsed(0); return }
    setElapsed(0)
    const id = setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [bgRemoval?.status])

  const openSheet = (letter) => {
    if (!editable) return
    if (letter) uploadLetterRef.current = letter
    setSheetClosing(false)
    setPickerOpen(true)
  }
  const handlePickLibrary = () => {
    setPickerOpen(false)
    setSheetClosing(false)
    uploadInputRef.current?.click()
  }
  const handlePickCamera = () => {
    setPickerOpen(false)
    setSheetClosing(false)
    cameraInputRef.current?.click()
  }
  const closeSheet = () => { setSheetClosing(true) }
  const handleSheetAnimationEnd = () => {
    if (sheetClosing) { setPickerOpen(false); setSheetClosing(false) }
  }

  const showContextMenu = (letter, index, e) => {
    if (!editable) return
    e.stopPropagation()
    const x = e.clientX
    const y = e.clientY
    const CARD_W = 160
    const CARD_H = 158 // 三项菜单：编辑 / 设为封面 / 删除
    const GAP = 8
    const vw = window.innerWidth
    const vh = window.innerHeight
    const left = x + CARD_W + GAP > vw ? x - CARD_W - GAP : x + GAP
    const top  = y + CARD_H + GAP > vh ? y - CARD_H - GAP : y + GAP
    setContextAsset({ letter, index, left, top })
  }

  const dataUrlToBlob = (dataUrl) => {
    const [header, b64] = dataUrl.split(',')
    const mime = header.match(/:(.*?);/)[1]
    const binary = atob(b64)
    const u8 = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) u8[i] = binary.charCodeAt(i)
    return new Blob([u8], { type: mime })
  }

  // 把 blob: URL 转成可持久化的 dataURL
  // blob: URL 仅在当前页面会话内有效，刷新即失效；写入 IndexedDB 之前必须转成 dataURL
  const blobUrlToDataUrl = async (url) => {
    const blob = await fetch(url).then((r) => r.blob())
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error || new Error('FileReader failed'))
      reader.readAsDataURL(blob)
    })
  }

  const processNext = useCallback((queue, letter) => {
    if (!queue.length) { setBgRemoval(null); return }
    const [dataUrl, ...rest] = queue
    setBgRemoval({ status: 'preview', letter, dataUrl, queue: rest })
    setCropState(null)
    setCompletedCrop(null)
  }, [])

  const handleUpload = async (event) => {
    const files = Array.from(event.target.files || [])
    const letter = uploadLetterRef.current || activeLetter
    if (!letter || files.length === 0) return
    const imageFiles = files.filter((f) => f.type.startsWith('image/'))
    if (!imageFiles.length) return
    event.target.value = ''
    const dataUrls = await Promise.all(imageFiles.map(readFileAsDataURL))
    processNext(dataUrls, letter)
  }

  const startSaveFlyAnimation = useCallback(async (src, letter, queue, editIndex) => {
    // 同步捕获飞行起止 rect，避免 await 期间 DOM 节点被卸载
    const sourceRect = imageProcImgRef.current?.getBoundingClientRect()
    const targetRect = cardRefs.current[letter]?.getBoundingClientRect()
    const fallbackSize = 56
    const start = sourceRect || {
      left: window.innerWidth / 2 - fallbackSize,
      top: window.innerHeight / 2 - fallbackSize,
      width: fallbackSize * 2,
      height: fallbackSize * 2,
    }
    const target = targetRect || {
      left: window.innerWidth / 2 - fallbackSize / 2,
      top: window.innerHeight / 2 - fallbackSize / 2,
      width: fallbackSize,
      height: fallbackSize,
    }

    // 关键：去背景产出的是 blob: URL，刷新后失效，必须先转 dataURL 再持久化
    let persistableSrc = src
    if (typeof src === 'string' && src.startsWith('blob:')) {
      try {
        persistableSrc = await blobUrlToDataUrl(src)
      } catch (e) {
        // 转换失败时退回原 src（当前会话能用，但 IndexedDB 会留无效引用）
        console.error('[asset] blob → dataURL failed, will not persist correctly:', e)
      }
    }

    if (typeof editIndex === 'number') {
      // 编辑模式：替换原位置，不走飞行动画，直接关闭流程
      setAssetsByLetter((prev) => {
        const arr = [...(prev[letter] || [])]
        if (editIndex >= 0 && editIndex < arr.length) arr[editIndex] = persistableSrc
        return { ...prev, [letter]: arr }
      })
      setBgRemoval(null)
    } else {
      setAssetsByLetter((prev) => ({
        ...prev,
        [letter]: [persistableSrc, ...(prev[letter] || [])],
      }))
      setFlySave({ src: persistableSrc, letter, queue, start, target })
    }

    // 转换成功后回收原 blob URL，释放内存（preview 元素已不再使用）
    if (persistableSrc !== src && typeof src === 'string' && src.startsWith('blob:')) {
      URL.revokeObjectURL(src)
    }
  }, [setAssetsByLetter])

  const handleSaveFlyEnd = () => {
    if (!flySave) return
    const { letter, queue } = flySave
    setFlySave(null)
    processNext(queue, letter)
  }

  const handleSaveAsIs = () => {
    if (!bgRemoval || bgRemoval.status !== 'preview') return
    const { letter, dataUrl, queue, editIndex } = bgRemoval
    startSaveFlyAnimation(dataUrl, letter, queue, editIndex)
  }

  const handleSkipImage = () => {
    if (!bgRemoval || bgRemoval.status !== 'preview') return
    processNext(bgRemoval.queue, bgRemoval.letter)
  }

  const handleStartCrop = () => {
    if (!bgRemoval || (bgRemoval.status !== 'preview' && bgRemoval.status !== 'done')) return
    // 进入裁剪态时给一个默认 90% 中心裁剪框，让用户直接拖边缘调整即可，无需先框选
    setCropState({ unit: '%', x: 5, y: 5, width: 90, height: 90 })
    setCompletedCrop(null)
    if (bgRemoval.status === 'done') {
      setBgRemoval({
        ...bgRemoval,
        status: 'cropping',
        dataUrl: bgRemoval.processedUrl,
        cropSource: 'done',
      })
      return
    }
    setBgRemoval({ ...bgRemoval, status: 'cropping', cropSource: 'preview' })
  }

  // 裁剪图片加载完成后，把默认百分比 crop 换算成 px 给 completedCrop，
  // 这样用户即便不拖边缘直接「确认」，也能拿到一个合法的裁剪区域
  const handleCropImageLoad = (e) => {
    const img = e.currentTarget
    cropImgRef.current = img
    imageProcImgRef.current = img
    const w = img.width
    const h = img.height
    if (!w || !h) return
    setCompletedCrop({ unit: 'px', x: w * 0.05, y: h * 0.05, width: w * 0.9, height: h * 0.9 })
  }

  const handleCloseImageFlow = () => {
    bgRemovalJobRef.current += 1
    bgRemovalWorkerRef.current?.terminate()
    bgRemovalWorkerRef.current = null
    if (bgRemoval?.status === 'done' && bgRemoval.processedUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(bgRemoval.processedUrl)
    }
    if (bgRemoval?.status === 'cropping' && bgRemoval.cropSource === 'done' && bgRemoval.dataUrl?.startsWith('blob:')) {
      URL.revokeObjectURL(bgRemoval.dataUrl)
    }
    flushSync(() => {
      setBgRemoval(null)
      setCropState(null)
      setCompletedCrop(null)
    })
  }

  const handleCancelRemoveBg = () => {
    if (!bgRemoval || bgRemoval.status !== 'loading') return
    bgRemovalJobRef.current += 1
    bgRemovalWorkerRef.current?.terminate()
    bgRemovalWorkerRef.current = null
    flushSync(() => {
      setBgRemoval((prev) => ({ ...prev, status: 'preview' }))
    })
  }

  const handleCancelCrop = () => {
    if (!bgRemoval || bgRemoval.status !== 'cropping') return
    if (bgRemoval.cropSource === 'done') {
      // 裁剪源是 done：dataUrl（即裁剪入口的 processedUrl）原样回写到 processedUrl
      setBgRemoval((prev) => ({ ...prev, status: 'done', processedUrl: prev.dataUrl }))
    } else {
      // 裁剪源是 preview：dataUrl 不变
      setBgRemoval((prev) => ({ ...prev, status: 'preview' }))
    }
    setCropState(null)
    setCompletedCrop(null)
  }

  const handleConfirmCrop = () => {
    if (!bgRemoval || bgRemoval.status !== 'cropping') return
    const img = cropImgRef.current
    if (!img || !completedCrop?.width || !completedCrop?.height) {
      handleCancelCrop()
      return
    }
    const scaleX = img.naturalWidth / img.width
    const scaleY = img.naturalHeight / img.height
    const canvas = document.createElement('canvas')
    canvas.width = Math.floor(completedCrop.width * scaleX)
    canvas.height = Math.floor(completedCrop.height * scaleY)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(
      img,
      Math.floor(completedCrop.x * scaleX), Math.floor(completedCrop.y * scaleY),
      Math.floor(completedCrop.width * scaleX), Math.floor(completedCrop.height * scaleY),
      0, 0, canvas.width, canvas.height,
    )
    const croppedDataUrl = canvas.toDataURL('image/png')
    if (bgRemoval.cropSource === 'done') {
      if (bgRemoval.dataUrl?.startsWith('blob:')) URL.revokeObjectURL(bgRemoval.dataUrl)
      setBgRemoval((prev) => ({ ...prev, status: 'done', processedUrl: croppedDataUrl }))
    } else {
      setBgRemoval((prev) => ({ ...prev, status: 'preview', dataUrl: croppedDataUrl }))
    }
    setCropState(null)
    setCompletedCrop(null)
  }

  // ── 橡皮擦：以 canvas + destination-out 实现，按 stroke 入栈做撤销 ──
  const ERASE_RADIUS_DISPLAY = 22 // 笔刷显示半径（屏幕像素），换算到 canvas 内部坐标后绘制

  const handleStartErase = () => {
    if (!bgRemoval || (bgRemoval.status !== 'preview' && bgRemoval.status !== 'done')) return
    const eraseSource = bgRemoval.status === 'done' ? 'done' : 'preview'
    setBgRemoval((prev) => ({ ...prev, status: 'erasing', eraseSource }))
  }

  const handleCancelErase = () => {
    if (!bgRemoval || bgRemoval.status !== 'erasing') return
    eraseHistoryRef.current = []
    setEraseStrokeCount(0)
    if (bgRemoval.eraseSource === 'done') {
      setBgRemoval((prev) => ({ ...prev, status: 'done', eraseSource: undefined }))
    } else {
      setBgRemoval((prev) => ({ ...prev, status: 'preview', eraseSource: undefined }))
    }
  }

  const handleUndoErase = () => {
    if (!bgRemoval || bgRemoval.status !== 'erasing') return
    const canvas = eraseCanvasRef.current
    if (!canvas) return
    const history = eraseHistoryRef.current
    if (history.length === 0) return
    const snapshot = history.pop()
    const ctx = canvas.getContext('2d')
    ctx.putImageData(snapshot, 0, 0)
    setEraseStrokeCount((n) => Math.max(0, n - 1))
  }

  const handleConfirmErase = () => {
    if (!bgRemoval || bgRemoval.status !== 'erasing') return
    const canvas = eraseCanvasRef.current
    if (!canvas) return
    // 没擦过任何一笔，直接当取消处理
    if (eraseHistoryRef.current.length === 0) { handleCancelErase(); return }
    const erasedDataUrl = canvas.toDataURL('image/png')
    eraseHistoryRef.current = []
    setEraseStrokeCount(0)
    if (bgRemoval.eraseSource === 'done') {
      // 旧的 processedUrl 若是 blob: 释放掉
      if (bgRemoval.processedUrl?.startsWith('blob:')) URL.revokeObjectURL(bgRemoval.processedUrl)
      setBgRemoval((prev) => ({ ...prev, status: 'done', processedUrl: erasedDataUrl, eraseSource: undefined }))
    } else {
      setBgRemoval((prev) => ({ ...prev, status: 'preview', dataUrl: erasedDataUrl, eraseSource: undefined }))
    }
  }

  const drawEraseStroke = (canvas, ctx, x0, y0, x1, y1, radius) => {
    ctx.save()
    ctx.globalCompositeOperation = 'destination-out'
    ctx.lineWidth = radius * 2
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(x0, y0)
    ctx.lineTo(x1, y1)
    ctx.stroke()
    ctx.restore()
  }

  const getCanvasPoint = (e) => {
    const canvas = eraseCanvasRef.current
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / rect.width
    const scaleY = canvas.height / rect.height
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
      scale: Math.max(scaleX, scaleY),
    }
  }

  const handleErasePointerDown = (e) => {
    const canvas = eraseCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    // stroke 起点：先把当前画布快照入栈，作为撤销点
    const snapshot = ctx.getImageData(0, 0, canvas.width, canvas.height)
    eraseHistoryRef.current.push(snapshot)
    if (eraseHistoryRef.current.length > 30) eraseHistoryRef.current.shift()
    setEraseStrokeCount((n) => n + 1)

    const { x, y, scale } = getCanvasPoint(e)
    eraseStrokeRef.current = { active: true, lastX: x, lastY: y }
    const radius = Math.max(ERASE_RADIUS_DISPLAY * scale, 4)
    // 单点也擦一下
    drawEraseStroke(canvas, ctx, x, y, x, y, radius)

    e.currentTarget.setPointerCapture?.(e.pointerId)
    e.preventDefault()
  }

  const handleErasePointerMove = (e) => {
    if (!eraseStrokeRef.current.active) return
    const canvas = eraseCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    const { x, y, scale } = getCanvasPoint(e)
    const radius = Math.max(ERASE_RADIUS_DISPLAY * scale, 4)
    drawEraseStroke(canvas, ctx, eraseStrokeRef.current.lastX, eraseStrokeRef.current.lastY, x, y, radius)
    eraseStrokeRef.current.lastX = x
    eraseStrokeRef.current.lastY = y
    e.preventDefault()
  }

  const handleErasePointerUp = (e) => {
    if (!eraseStrokeRef.current.active) return
    eraseStrokeRef.current.active = false
    e.currentTarget.releasePointerCapture?.(e.pointerId)
  }

  // 进入 erasing 状态时把图加载到 canvas
  const eraseSourceUrl = bgRemoval?.status === 'erasing'
    ? (bgRemoval.eraseSource === 'done' ? bgRemoval.processedUrl : bgRemoval.dataUrl)
    : null
  useEffect(() => {
    if (!eraseSourceUrl) return
    const canvas = eraseCanvasRef.current
    if (!canvas) return
    const img = new Image()
    img.onload = () => {
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')
      ctx.clearRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(img, 0, 0)
      eraseHistoryRef.current = []
      setEraseStrokeCount(0)
    }
    img.src = eraseSourceUrl
  }, [eraseSourceUrl])

  // 编辑入口：把已保存的图重新塞回 bgRemoval preview，记录 editIndex 用于"替换原位置"
  const handleEditAsset = ({ letter, index }) => {
    const asset = assetsByLetter[letter]?.[index]
    if (!asset || typeof asset !== 'string') return
    setBgRemoval({
      status: 'preview',
      letter,
      dataUrl: asset,
      queue: [],
      editIndex: index,
    })
    setContextAsset(null)
  }

  const handleRemoveBg = async () => {
    if (!bgRemoval || bgRemoval.status !== 'preview') return
    const { letter, dataUrl, queue } = bgRemoval
    const jobId = bgRemovalJobRef.current + 1
    bgRemovalJobRef.current = jobId
    setBgRemoval((prev) => ({ ...prev, status: 'loading' }))
    try {
      bgRemovalWorkerRef.current?.terminate()
      const worker = new Worker(new URL('./bgRemoval.worker.js', import.meta.url), { type: 'module' })
      bgRemovalWorkerRef.current = worker
      const blob = dataUrlToBlob(dataUrl)
      const resultBlob = await new Promise((resolve, reject) => {
        worker.onmessage = (event) => {
          const data = event.data || {}
          // 进度消息只用于诊断，不阻塞流程
          if (data.type === 'progress') {
            console.log('[bg-removal] progress:', data.key, data.current, '/', data.total)
            return
          }
          // 兼容旧消息格式 + 新的 type:'result' 格式
          const { ok, blob: outputBlob, error, stack } = data
          if (ok) {
            resolve(outputBlob)
          } else {
            const err = new Error(error || 'Background removal failed')
            if (stack) err.stack = stack
            reject(err)
          }
        }
        worker.onerror = (e) => {
          // worker 自身解析/加载错误（脚本错、import 失败等）
          reject(new Error(e?.message || 'Worker initialization error'))
        }
        worker.postMessage({
          blob,
          config: {
            // 强制 CPU(wasm) 后端，绕开安卓 WebGPU 探测崩
            device: 'cpu',
            // 量化版模型，约 6MB，对移动端更友好
            model: 'isnet_quint8',
            output: { format: 'image/png', quality: 1, type: 'foreground' },
          },
        })
      })
      if (bgRemovalWorkerRef.current === worker) {
        worker.terminate()
        bgRemovalWorkerRef.current = null
      }
      if (jobId !== bgRemovalJobRef.current) return
      const croppedBlob = await autoCropTransparent(resultBlob)
      if (jobId !== bgRemovalJobRef.current) return
      const processedUrl = URL.createObjectURL(croppedBlob)
      setBgRemoval((prev) => prev ? { ...prev, status: 'done', processedUrl } : prev)
    } catch (err) {
      bgRemovalWorkerRef.current?.terminate()
      bgRemovalWorkerRef.current = null
      if (jobId !== bgRemovalJobRef.current) return
      const message = err instanceof Error ? err.message : String(err)
      console.error('[bg-removal] failed:', message, err)
      setBgRemoval((prev) => prev ? { ...prev, status: 'error', errorMessage: message } : prev)
    }
  }

  const handleBgSave = () => {
    if (!bgRemoval || bgRemoval.status !== 'done') return
    const { letter, processedUrl, queue, editIndex } = bgRemoval
    startSaveFlyAnimation(processedUrl, letter, queue, editIndex)
  }

  const handleBgDiscard = () => {
    if (!bgRemoval || bgRemoval.status !== 'done') return
    if (bgRemoval.processedUrl?.startsWith('blob:')) URL.revokeObjectURL(bgRemoval.processedUrl)
    processNext(bgRemoval.queue, bgRemoval.letter)
  }

  const handleBgSkip = () => {
    if (!bgRemoval || bgRemoval.status !== 'error') return
    const { letter, dataUrl, queue, editIndex } = bgRemoval
    startSaveFlyAnimation(dataUrl, letter, queue, editIndex)
  }

  const handleBgSkipDiscard = () => {
    if (!bgRemoval || bgRemoval.status !== 'error') return
    processNext(bgRemoval.queue, bgRemoval.letter)
  }

  const handleSetAsCover = ({ letter, index }) => {
    setAssetsByLetter((prev) => {
      const assets = [...(prev[letter] || [])]
      const [item] = assets.splice(index, 1)
      return { ...prev, [letter]: [item, ...assets] }
    })
    setContextAsset(null)
  }

  const handleDeleteAsset = ({ letter, index }) => {
    setAssetsByLetter((prev) => {
      const assets = [...(prev[letter] || [])]
      assets.splice(index, 1)
      return { ...prev, [letter]: assets }
    })
    setDeleteConfirm(null)
    setContextAsset(null)
  }

  useEffect(() => {
    const letter = activeLetter
    const count = letter ? (assetsByLetter[letter]?.length || 0) : 0

    if (
      letter &&
      prevActiveLetterRef.current === letter &&
      prevAssetCountRef.current > 0 &&
      count === 0
    ) {
      setClosingLetter(letter)
      setClosingRowLastLetter(activeRowLastLetter)
      setActiveLetter('')
      setPickerOpen(false)
    }

    prevActiveLetterRef.current = letter
    prevAssetCountRef.current = count
  }, [assetsByLetter, activeLetter, activeRowLastLetter])

  useEffect(() => {
    if (!activeLetter) { setActiveRowLastLetter(''); return }
    const cardEl = cardRefs.current[activeLetter]
    if (!cardEl) { setActiveRowLastLetter(activeLetter); return }
    const activeTop = cardEl.getBoundingClientRect().top
    let lastInRow = activeLetter
    letters.forEach((letter) => {
      const el = cardRefs.current[letter]
      if (!el) return
      if (Math.abs(el.getBoundingClientRect().top - activeTop) < 4) lastInRow = letter
    })
    setActiveRowLastLetter(lastInRow)
  }, [activeLetter, letters])

  // 空字母点击：自定义主题 → 打开上传；其它 → 不响应
  const handleEmptyLetterClick = (letter) => {
    if (!editable) return
    uploadLetterRef.current = letter
    openSheet()
  }

  const handleLetterToggle = (letter) => {
    if (!allowExpand) return // 单预设主题不可展开
    if (activeLetter === letter) {
      setClosingLetter(letter)
      setClosingRowLastLetter(activeRowLastLetter)
      setActiveLetter('')
      setPickerOpen(false)
    } else {
      setClosingLetter('')
      setClosingRowLastLetter('')
      setActiveLetter(letter)
    }
  }

  // ── 左右滑动切换主题 ─────────────────────────────────────────
  // 把主题排成一条线性序列：[...presets, random, ...customs]
  //   右滑（swipe-right）→ 沿序列往左移一格（preset 方向）
  //   左滑（swipe-left）  → 沿序列往右移一格（custom 方向）
  // random 位于中间，左右滑都能循环经过；越界时绕回另一端
  // 特殊：尚无任何自定义主题时，左滑直接触发"创建我的主题"
  const overlayActive = pickerOpen || !!contextAsset || !!deleteConfirm || !!bgRemoval || !!flySave

  // 提取主题序列（indicator 与 swipe 共用）
  const themeLinear = useMemo(() => {
    const customs = themes.filter((t) => t.kind === 'custom')
    const presets = themes.filter((t) => t.kind === 'preset')
    const random = themes.find((t) => t.kind === 'random')
    return [...presets, ...(random ? [random] : []), ...customs]
  }, [themes])

  const handleSwipe = useCallback((dir) => {
    const customs = themes.filter((t) => t.kind === 'custom')

    // 没有任何自定义主题时，左滑直接触发创建流程
    if (dir === 'left' && customs.length === 0) {
      onCreateTheme()
      return
    }

    if (themeLinear.length === 0) return

    const idx = themeLinear.findIndex((t) => t.id === activeThemeId)
    const fallback = themeLinear.findIndex((t) => t.kind === 'random')
    const cur = idx === -1 ? (fallback === -1 ? 0 : fallback) : idx

    const len = themeLinear.length
    const nextIdx = dir === 'right'
      ? (cur - 1 + len) % len  // 往 preset 方向（序列左侧）
      : (cur + 1) % len         // 往 custom 方向（序列右侧）
    setActiveThemeId(themeLinear[nextIdx].id)
  }, [themes, themeLinear, activeThemeId, setActiveThemeId, onCreateTheme])

  const handleTouchStart = (e) => {
    if (overlayActive) { swipeRef.current = null; return }
    if (e.touches.length !== 1) { swipeRef.current = null; return }
    const t = e.touches[0]
    swipeRef.current = { x: t.clientX, y: t.clientY, t: Date.now() }
  }

  // 触摸移动到一定横向距离时显示底部主题导航指示器
  const handleTouchMove = (e) => {
    const start = swipeRef.current
    if (!start) return
    const t = e.touches[0]
    if (!t) return
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    if (Math.abs(dx) > 24 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      showSwipeIndicator()
    }
  }

  const handleTouchEnd = (e) => {
    const start = swipeRef.current
    swipeRef.current = null
    if (!start) { scheduleHideSwipeIndicator(300); return }
    const t = e.changedTouches[0]
    if (!t) { scheduleHideSwipeIndicator(300); return }
    const dx = t.clientX - start.x
    const dy = t.clientY - start.y
    const dt = Date.now() - start.t
    const absDx = Math.abs(dx)
    const absDy = Math.abs(dy)
    const isHSwipe = dt <= 600 && absDx >= 60 && absDx >= absDy * 1.5
    if (isHSwipe) {
      handleSwipe(dx > 0 ? 'right' : 'left')
      showSwipeIndicator()
      scheduleHideSwipeIndicator(800)
    } else {
      scheduleHideSwipeIndicator(300)
    }
  }

  return (
    <main
      className="page page-collection"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      <HomeHeader
        themes={themes}
        activeThemeId={activeThemeId}
        onPickTheme={setActiveThemeId}
        onCreateTheme={onCreateTheme}
        onRenameTheme={onRenameTheme}
        onDeleteTheme={onDeleteTheme}
        copy={copy}
      />

      <section className="letter-grid" aria-label="A 到 Z 字母网格">
        {letters.map((letter) => {
          const hasAssets = (assetsByLetter[letter]?.length || 0) > 0
          const isSelected = activeLetter === letter
          const showEmptyCustomStyle = isCustom && !hasAssets
          // 单预设主题：cover 即唯一图，点击不展开；自定义主题空字母 → 灰底白字
          const onCardClick = () => {
            if (hasAssets) {
              if (allowExpand) handleLetterToggle(letter)
              // 单预设主题：不展开
            } else {
              if (editable) handleEmptyLetterClick(letter)
            }
          }

          return (
            <Fragment key={letter}>
              <article
                ref={(el) => { cardRefs.current[letter] = el }}
                className={`letter-card ${isSelected ? 'is-selected' : ''} ${showEmptyCustomStyle ? 'is-empty-custom' : ''}`}
                onClick={onCardClick}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    onCardClick()
                  }
                }}
              >
                <div className="letter-preview">
                  {hasAssets
                    ? <img className="letter-image" src={assetsByLetter[letter][0]} alt={`${letter}`} />
                    : (
                      <span
                        className={`letter-empty-label ${showEmptyCustomStyle ? 'letter-empty-label--custom' : ''}`}
                        aria-hidden="true"
                      >
                        {letter}
                      </span>
                    )
                  }
                </div>
              </article>

              {/* 展开面板：仅 random / custom 主题 */}
              {allowExpand && activeLetter && activeRowLastLetter === letter ? (
                <section className="letter-expand-panel" aria-label="素材列表">
                  <div className="assets-gallery">
                    {editable ? (
                      <button type="button" className="asset-add-button" onClick={() => openSheet(activeLetter)} aria-label="添加素材">
                        <img src={iconPlus} width={18} height={18} alt="" aria-hidden="true" />
                      </button>
                    ) : null}
                    {(assetsByLetter[activeLetter] || []).map((asset, index) => (
                      <div
                        key={`${activeLetter}-asset-${index}`}
                        className="asset-item"
                        onClick={(e) => showContextMenu(activeLetter, index, e)}
                      >
                        <img src={asset} alt={`${activeLetter} ${index + 1}`} />
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              {allowExpand && closingLetter && closingRowLastLetter === letter ? (
                <section
                  className="letter-expand-panel is-closing"
                  aria-hidden="true"
                  onAnimationEnd={() => { setClosingLetter(''); setClosingRowLastLetter('') }}
                >
                  <div className="assets-gallery">
                    {editable ? (
                      <button type="button" className="asset-add-button" tabIndex={-1}>
                        <img src={iconPlus} width={18} height={18} alt="" aria-hidden="true" />
                      </button>
                    ) : null}
                    {(assetsByLetter[closingLetter] || []).map((asset, index) => (
                      <div key={`closing-${closingLetter}-${index}`} className="asset-item">
                        <img src={asset} alt="" />
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </Fragment>
          )
        })}
      </section>

      <input ref={uploadInputRef} type="file" accept="image/*" multiple onChange={handleUpload} className="hidden-input" />
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={handleUpload} className="hidden-input" />

      {pickerOpen ? (
        <div
          className={`sheet-overlay ${sheetClosing ? 'is-closing' : ''}`}
          onClick={closeSheet}
          aria-modal="true"
          role="dialog"
        >
          <div
            className={`sheet-panel ${sheetClosing ? 'is-closing' : ''}`}
            onClick={(e) => e.stopPropagation()}
            onAnimationEnd={handleSheetAnimationEnd}
          >
            <div className="sheet-group">
              <button type="button" className="sheet-item" onClick={handlePickLibrary}>
                从相册选择
              </button>
              <div className="sheet-divider" />
              <button type="button" className="sheet-item" onClick={handlePickCamera}>
                拍照
              </button>
            </div>
            <div className="sheet-gap" />
            <div className="sheet-group">
              <button type="button" className="sheet-item" onClick={closeSheet}>取消</button>
            </div>
          </div>
        </div>
      ) : null}

      {contextAsset ? (
        <>
          <div className="context-backdrop" onClick={() => setContextAsset(null)} />
          <div
            className="context-card"
            style={{ left: contextAsset.left, top: contextAsset.top }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              className="context-item"
              onClick={() => handleEditAsset(contextAsset)}
            >
              编辑
            </button>
            <div className="context-divider" />
            <button
              type="button"
              className="context-item"
              onClick={() => handleSetAsCover(contextAsset)}
            >
              设为封面
            </button>
            <div className="context-divider" />
            <button
              type="button"
              className="context-item context-item-danger"
              onClick={() => { setDeleteConfirm(contextAsset); setContextAsset(null) }}
            >
              删除
            </button>
          </div>
        </>
      ) : null}

      {deleteConfirm ? (
        <div className="modal-overlay" onClick={() => setDeleteConfirm(null)}>
          <div className="confirm-card" onClick={(e) => e.stopPropagation()}>
            <p className="confirm-title">删除这张图片？</p>
            <div className="confirm-actions">
              <button type="button" className="confirm-btn confirm-btn-cancel" onClick={() => setDeleteConfirm(null)}>
                取消
              </button>
              <button type="button" className="confirm-btn confirm-btn-delete" onClick={() => handleDeleteAsset(deleteConfirm)}>
                删除
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {bgRemoval ? (
        <div className={`bg-removal-overlay ${flySave ? 'is-saving' : ''}`}>
          <div className={`bg-removal-card bg-removal-card--${bgRemoval.status}`}>
            <div className="imgproc-tool-row">
              {bgRemoval.status !== 'cropping' && bgRemoval.status !== 'loading' && bgRemoval.status !== 'erasing' ? (
                <>
                  <button
                    type="button"
                    className="imgproc-tool-btn"
                    onClick={bgRemoval.status === 'preview' ? handleRemoveBg : undefined}
                    disabled={bgRemoval.status !== 'preview'}
                  >
                    <img className="imgproc-tool-icon" src={iconRemoveBg} alt="" aria-hidden="true" />
                    去背景
                  </button>
                  <button
                    type="button"
                    className="imgproc-tool-btn"
                    onClick={(bgRemoval.status === 'preview' || bgRemoval.status === 'done') ? handleStartCrop : undefined}
                    disabled={bgRemoval.status !== 'preview' && bgRemoval.status !== 'done'}
                  >
                    {/* 取景框风格的裁剪 icon：四个角线条，识别度更高 */}
                    <svg className="imgproc-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 9 V4 H9" />
                      <path d="M15 4 H20 V9" />
                      <path d="M20 15 V20 H15" />
                      <path d="M9 20 H4 V15" />
                    </svg>
                    裁剪
                  </button>
                  <button
                    type="button"
                    className="imgproc-tool-btn"
                    onClick={handleStartErase}
                  >
                    <svg className="imgproc-tool-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M16.24 3.56 20.44 7.76a2 2 0 0 1 0 2.83l-9.19 9.19a2 2 0 0 1-2.83 0l-4.2-4.2a2 2 0 0 1 0-2.83l9.19-9.19a2 2 0 0 1 2.83 0Z" />
                      <path d="m9 11 4 4" />
                      <path d="M5 21h14" />
                    </svg>
                    擦除
                  </button>
                </>
              ) : <span className="imgproc-tool-spacer" />}
              <button
                type="button"
                className="imgproc-close-btn"
                onClick={handleCloseImageFlow}
                aria-label="关闭"
              >
                <img src={iconClose} alt="" aria-hidden="true" />
              </button>
            </div>

            {/* glass 背景：所有可能透明的图片状态都加 — done / erasing / 编辑入口的 preview / 编辑入口的 cropping，
                确保整个编辑流程的透明背景视觉数值一致 */}
            <div className="imgproc-stage">
              <div className={`imgproc-img-wrap ${(
                bgRemoval.status === 'done'
                || bgRemoval.status === 'erasing'
                || typeof bgRemoval.editIndex === 'number'
                || (bgRemoval.status === 'cropping' && bgRemoval.cropSource === 'done')
              ) ? 'imgproc-img-wrap--glass' : ''}`}>
                {bgRemoval.status === 'cropping' ? (
                  <ReactCrop
                    crop={cropState}
                    onChange={(c) => setCropState(c)}
                    onComplete={(c) => setCompletedCrop(c)}
                    style={{ width: '100%' }}
                  >
                    <img
                      src={bgRemoval.dataUrl}
                      alt="裁剪"
                      className="imgproc-img"
                      onLoad={handleCropImageLoad}
                    />
                  </ReactCrop>
                ) : bgRemoval.status === 'erasing' ? (
                  <canvas
                    ref={eraseCanvasRef}
                    className="imgproc-img imgproc-erase-canvas"
                    onPointerDown={handleErasePointerDown}
                    onPointerMove={handleErasePointerMove}
                    onPointerUp={handleErasePointerUp}
                    onPointerCancel={handleErasePointerUp}
                  />
                ) : bgRemoval.status === 'done' ? (
                  <img
                    ref={imageProcImgRef}
                    className="imgproc-img imgproc-img--transparent-bg"
                    src={bgRemoval.processedUrl}
                    alt="结果"
                  />
                ) : (
                  <img
                    ref={imageProcImgRef}
                    className={`imgproc-img${typeof bgRemoval.editIndex === 'number' ? ' imgproc-img--transparent-bg' : ''}`}
                    src={bgRemoval.dataUrl}
                    alt="预览"
                  />
                )}

                {bgRemoval.status === 'loading' ? (
                  <div className="imgproc-loading-overlay">
                    <p className="imgproc-loading-text">
                      {elapsed < 15 ? `预计还需 ${Math.max(3, 18 - elapsed)} 秒` : '即将完成…'}
                    </p>
                  </div>
                ) : null}
              </div>
            </div>

            {bgRemoval.status === 'loading' ? (
              <div className="imgproc-footer">
                <button type="button" className="imgproc-crop-action" onClick={handleCancelRemoveBg}>
                  取消去背景
                </button>
              </div>
            ) : bgRemoval.status === 'preview' ? (
              <div className="imgproc-footer">
                <button type="button" className="imgproc-save-btn" onClick={handleSaveAsIs}>
                  保存为我的 {bgRemoval.letter}
                </button>
              </div>
            ) : bgRemoval.status === 'cropping' ? (
              <div className="imgproc-crop-actions">
                <button type="button" className="imgproc-crop-action" onClick={handleCancelCrop}>
                  取消裁剪
                </button>
                <button type="button" className="imgproc-crop-action imgproc-crop-action--primary" onClick={handleConfirmCrop}>
                  确认
                </button>
              </div>
            ) : bgRemoval.status === 'erasing' ? (
              <div className="imgproc-crop-actions">
                <button
                  type="button"
                  className="imgproc-crop-action"
                  onClick={eraseStrokeCount === 0 ? handleCancelErase : handleUndoErase}
                >
                  {eraseStrokeCount === 0 ? '取消擦除' : '撤销'}
                </button>
                <button
                  type="button"
                  className="imgproc-crop-action imgproc-crop-action--primary"
                  onClick={handleConfirmErase}
                >
                  确认
                </button>
              </div>
            ) : bgRemoval.status === 'done' ? (
              <div className="imgproc-footer">
                <button type="button" className="imgproc-save-btn" onClick={handleBgSave}>
                  保存为我的 {bgRemoval.letter}
                </button>
              </div>
            ) : bgRemoval.status === 'error' ? (
              <div className="imgproc-footer">
                <p className="bg-removal-label">去背景失败</p>
                {bgRemoval.errorMessage ? (
                  <p className="bg-removal-error-detail" title={bgRemoval.errorMessage}>
                    {bgRemoval.errorMessage}
                  </p>
                ) : null}
                <button type="button" className="imgproc-save-btn" onClick={handleBgSkip}>
                  保存原图
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {flySave ? (
        <img
          className="save-fly-image"
          src={flySave.src}
          alt=""
          aria-hidden="true"
          onAnimationEnd={handleSaveFlyEnd}
          style={{
            '--fly-start-x': `${flySave.start.left}px`,
            '--fly-start-y': `${flySave.start.top}px`,
            '--fly-start-w': `${flySave.start.width}px`,
            '--fly-start-h': `${flySave.start.height}px`,
            '--fly-end-x': `${flySave.target.left}px`,
            '--fly-end-y': `${flySave.target.top}px`,
            '--fly-end-w': `${flySave.target.width}px`,
            '--fly-end-h': `${flySave.target.height}px`,
          }}
        />
      ) : null}

      {/* 滑动主题时浮现的底部导航指示器：去背景 + difference 混合自适应底色，
          形状区分主题类型：预设=圆点 / 我的=方块 / 随机=空心环（更突出），
          当前主题点拉长为胶囊高亮 */}
      {themeLinear.length > 1 ? (
        <div
          className={`swipe-indicator ${swipeIndicatorVisible ? 'is-visible' : ''}`}
          aria-hidden="true"
        >
          {themeLinear.map((t) => (
            <span
              key={t.id}
              className={`swipe-indicator-dot is-${t.kind} ${t.id === activeThemeId ? 'is-active' : ''}`}
            />
          ))}
        </div>
      ) : null}
    </main>
  )
}

const RATIO_OPTIONS = [
  { key: '1/1',  icon: iconRatio11,  w: 1,  h: 1,  downloadW: 1500, downloadH: 1500 },
  { key: '3/4',  icon: iconRatio34,  w: 3,  h: 4,  downloadW: 1500, downloadH: 2000 },
  { key: '9/16', icon: iconRatio916, w: 9,  h: 16, downloadW: 1080, downloadH: 1920 },
]

function PrintPage({ assetsByLetter, onInputChange }) {
  const [inputText, setInputText] = useState('')
  const [textAlign, setTextAlign] = useState('left')
  const [canvasRatio, setCanvasRatio] = useState('1/1')
  const [fixedImages, setFixedImages] = useState({})
  const [scale, setScale] = useState(1)
  const [cardWidth, setCardWidth] = useState(null)
  const navigate = useNavigate()
  const wrapRef = useRef(null)
  const previewRef = useRef(null)
  const contentRef = useRef(null)

  const currentRatio = RATIO_OPTIONS.find((r) => r.key === canvasRatio) || RATIO_OPTIONS[0]

  useEffect(() => {
    const prev = document.body.style.backgroundColor
    document.body.style.backgroundColor = '#fdf6ee'
    return () => { document.body.style.backgroundColor = prev }
  }, [])

  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return

    const pad = 32
    const { w: rw, h: rh } = currentRatio

    const calc = () => {
      const availW = wrap.clientWidth - pad
      const availH = wrap.clientHeight - pad
      let w = availW
      if (w * rh / rw > availH) {
        w = availH * rw / rh
      }
      setCardWidth(Math.max(1, Math.floor(w)))
    }

    calc()

    const observer = new ResizeObserver(calc)
    observer.observe(wrap)

    return () => observer.disconnect()
  }, [currentRatio])

  const handleTextInput = (event) => {
    const sanitized = event.target.value.replace(/[^a-zA-Z \n]/g, '')

    setFixedImages((prevFixed) => {
      const newFixed = {}

      sanitized.split('\n').forEach((line, lineIndex) => {
        line.split('').forEach((char, charIndex) => {
          const upperChar = char.toUpperCase()
          const isLetter = upperChar >= 'A' && upperChar <= 'Z'
          const key = `${lineIndex}-${charIndex}`

          if (!isLetter) {
            return
          }

          if (key in prevFixed) {
            newFixed[key] = prevFixed[key]
          } else {
            const assetPool = assetsByLetter[upperChar] || []
            const randomIndex = assetPool.length > 0 ? Math.floor(Math.random() * assetPool.length) : -1
            newFixed[key] = randomIndex >= 0 ? assetPool[randomIndex] : ''
          }
        })
      })

      return newFixed
    })

    setInputText(sanitized)
    onInputChange?.(sanitized)
  }

  const collageLines = useMemo(
    () => buildCollageLines(inputText, fixedImages),
    [inputText, fixedImages],
  )

  useEffect(() => {
    const container = previewRef.current
    const content = contentRef.current
    if (!container || !content) return

    const recalc = () => {
      const cW = container.clientWidth
      const cH = container.clientHeight
      const contentW = content.scrollWidth
      const contentH = content.scrollHeight
      const scaleX = contentW > cW ? cW / contentW : 1
      const scaleY = contentH > cH ? cH / contentH : 1
      setScale(Math.min(scaleX, scaleY))
    }

    recalc()

    const observer = new ResizeObserver(recalc)
    observer.observe(content)
    observer.observe(container)

    return () => observer.disconnect()
  }, [collageLines, textAlign, canvasRatio])

  const hasInput = inputText.trim().length > 0

  const handleDownload = async () => {
    if (!hasInput) return

    const { downloadW: CANVAS_W, downloadH: CANVAS_H } = currentRatio

    const naturalBlob = await generateCollageBlob(collageLines, textAlign)
    const naturalUrl = URL.createObjectURL(naturalBlob)

    try {
      const naturalImg = await loadImage(naturalUrl)

      const fitScale = Math.min(CANVAS_W / naturalImg.width, CANVAS_H / naturalImg.height)
      const scaledW = Math.round(naturalImg.width * fitScale)
      const scaledH = Math.round(naturalImg.height * fitScale)

      const canvas = document.createElement('canvas')
      canvas.width = CANVAS_W
      canvas.height = CANVAS_H
      const ctx = canvas.getContext('2d')

      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

      let drawX
      if (textAlign === 'left') drawX = 0
      else if (textAlign === 'right') drawX = CANVAS_W - scaledW
      else drawX = Math.round((CANVAS_W - scaledW) / 2)

      const drawY = Math.round((CANVAS_H - scaledH) / 2)

      ctx.drawImage(naturalImg, drawX, drawY, scaledW, scaledH)

      const outBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
      const url = URL.createObjectURL(outBlob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = 'collage.png'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } finally {
      URL.revokeObjectURL(naturalUrl)
    }
  }

  const handleDownloadSequence = async () => {
    if (!hasInput) return
    await downloadPNGSequence(inputText, fixedImages, textAlign)
  }

  return (
    <main className="page-print">
      <header className="print-toolbar">
        <button type="button" className="back-home-button" onClick={() => navigate('/')} aria-label="返回首页">
          <img src={iconArrowLeft} width={20} height={20} alt="" aria-hidden="true" />
        </button>

        <div className="align-controls" role="group" aria-label="画布比例">
          <span
            className="align-indicator"
            style={{
              transform: `translateX(${RATIO_OPTIONS.findIndex((r) => r.key === canvasRatio) * 30}px)`,
            }}
            aria-hidden="true"
          />
          {RATIO_OPTIONS.map((ratio) => (
            <button
              key={ratio.key}
              type="button"
              className={`align-button ${canvasRatio === ratio.key ? 'is-active' : ''}`}
              onClick={() => setCanvasRatio(ratio.key)}
              aria-label={`比例 ${ratio.key}`}
            >
              <img src={ratio.icon} width={18} height={18} alt="" aria-hidden="true" />
            </button>
          ))}
        </div>

        <div className="align-controls" role="group" aria-label="拼贴对齐方式">
          <span
            className="align-indicator"
            style={{
              transform: `translateX(${textAlign === 'left' ? 0 : textAlign === 'center' ? 30 : 60}px)`,
            }}
            aria-hidden="true"
          />
          <button
            type="button"
            className={`align-button ${textAlign === 'left' ? 'is-active' : ''}`}
            onClick={() => setTextAlign('left')}
            aria-label="左对齐"
          >
            <img src={iconAlignLeft} width={18} height={18} alt="" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`align-button ${textAlign === 'center' ? 'is-active' : ''}`}
            onClick={() => setTextAlign('center')}
            aria-label="居中"
          >
            <img src={iconAlignCenter} width={18} height={18} alt="" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`align-button ${textAlign === 'right' ? 'is-active' : ''}`}
            onClick={() => setTextAlign('right')}
            aria-label="右对齐"
          >
            <img src={iconAlignRight} width={18} height={18} alt="" aria-hidden="true" />
          </button>
        </div>
        <button
          type="button"
          className="download-button"
          onClick={handleDownload}
          disabled={!hasInput}
          aria-label="保存"
        >
          保存
        </button>
      </header>

      <section className="print-preview-wrap" ref={wrapRef} aria-label="拼贴结果区域">
        <div
          className="print-preview-card"
          ref={previewRef}
          style={{
            aspectRatio: `${currentRatio.w} / ${currentRatio.h}`,
            width: cardWidth ? `${cardWidth}px` : undefined,
            justifyContent:
              textAlign === 'left' ? 'flex-start'
              : textAlign === 'right' ? 'flex-end'
              : 'center',
          }}
        >
          <div
            ref={contentRef}
            className="collage-output"
            style={{
              transform: `scale(${scale})`,
              transformOrigin:
                textAlign === 'left' ? 'left center'
                : textAlign === 'right' ? 'right center'
                : 'center center',
            }}
          >
            {collageLines.map((line, lineIndex) => (
              <div
                key={`line-${lineIndex}`}
                className={`collage-line ${
                  textAlign === 'center'
                    ? 'align-center'
                    : textAlign === 'right'
                      ? 'align-right'
                      : 'align-left'
                }`}
              >
                {line.length === 0 ? <span className="collage-line-empty" /> : null}
                {line.map((item) => {
                  if (item.type === 'space') {
                    return <span key={item.key} className="collage-space" aria-hidden="true" />
                  }
                  if (item.image) {
                    return <img key={item.key} className="collage-tile-image" src={item.image} alt={`${item.value} 素材`} />
                  }
                  return (
                    <span key={item.key} className="collage-tile-placeholder">
                      {item.value}
                    </span>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="print-input-bar">
        <div className="print-input-wrap">
          <textarea
            className="print-input-textarea"
            value={inputText}
            onChange={handleTextInput}
            placeholder="输入字母（A-Z），支持多行"
            rows={2}
          />
        </div>
      </div>
    </main>
  )
}

// 主页底部的伪输入框：点击直接跳转到 /print
function HomeBottomInput({ placeholder }) {
  const navigate = useNavigate()
  const location = useLocation()
  if (location.pathname !== '/') return null

  return (
    <footer className="home-bottom-bar">
      <button
        type="button"
        className="home-input-fake"
        onClick={() => navigate('/print')}
        aria-label="去打印"
      >
        <span className="home-input-placeholder">{placeholder ?? '输入印刷你的生活'}</span>
      </button>
    </footer>
  )
}

function App() {
  // 单预设主题数据：模块加载后只构建一次
  const presetThemesData = useMemo(() => {
    const data = {}
    SINGLE_PRESET_THEMES.forEach((t) => {
      data[t.id] = buildThemeAssets(t.folders)
    })
    return data
  }, [])

  // 异步水合：初始用空数组占位，挂载后从 IndexedDB 拉取真实数据
  const [customThemes, setCustomThemes] = useState([])
  const [themesHydrated, setThemesHydrated] = useState(false)
  const [activeThemeId, setActiveThemeId] = useState(RANDOM_THEME_ID)

  // 主页文案：进入应用时随机抽一组（标题 / 副标题 / 输入框引导语）
  const [homeCopy] = useState(() => pickRandomHomeCopy())

  // 开屏 loading：3s 字母动画结束 → 触发白场淡出 → 过渡结束后真正卸载
  const [bootLoading, setBootLoading] = useState(true)
  const [splashLeaving, setSplashLeaving] = useState(false)
  const handleBootDone = useCallback(() => setSplashLeaving(true), [])
  const handleSplashTransitionEnd = useCallback((e) => {
    if (e.propertyName === 'opacity') setBootLoading(false)
  }, [])

  // 弹窗状态
  const [themeNameModal, setThemeNameModal] = useState(null) // { mode:'create'|'edit', id?, initialName }
  const [deleteThemeModal, setDeleteThemeModal] = useState(null) // { id, name }

  // 挂载时从 IndexedDB 异步水合自定义主题（含从 sessionStorage 一次性迁移）
  useEffect(() => {
    let alive = true
    loadCustomThemes().then((list) => {
      if (!alive) return
      if (list.length) setCustomThemes(list)
      setThemesHydrated(true)
      if (import.meta.env?.DEV) logStorageUsage()
    })
    return () => { alive = false }
  }, [])

  // 仅在水合完成之后才持久化，避免初始空数组覆盖真实数据
  useEffect(() => {
    if (!themesHydrated) return
    saveCustomThemes(customThemes)
  }, [customThemes, themesHydrated])

  // 主题列表（含 kind 字段）：随机 / 预设 / 自定义
  const themes = useMemo(() => [
    { id: RANDOM_THEME_ID, name: RANDOM_THEME_NAME, kind: 'random' },
    ...SINGLE_PRESET_THEMES.map((t) => ({ id: t.id, name: t.name, kind: 'preset' })),
    ...customThemes.map((t) => ({ id: t.id, name: t.name, kind: 'custom' })),
  ], [customThemes])

  // 随机主题数据：合并所有预设 + 自定义主题资源
  const randomAssets = useMemo(() => {
    const out = createEmptyAssets()
    Object.values(presetThemesData).forEach((data) => {
      Object.entries(data).forEach(([letter, urls]) => {
        if (out[letter]) out[letter].push(...urls)
      })
    })
    customThemes.forEach((t) => {
      Object.entries(t.assets || {}).forEach(([letter, urls]) => {
        if (out[letter]) out[letter].push(...urls)
      })
    })
    Object.keys(out).forEach((letter) => {
      out[letter] = shuffleArray(out[letter])
    })
    return out
  }, [presetThemesData, customThemes])

  // 当前主题的 assets
  const activeTheme = themes.find((t) => t.id === activeThemeId) || themes[0]
  const assetsByLetter = useMemo(() => {
    if (!activeTheme) return createEmptyAssets()
    if (activeTheme.kind === 'random') return randomAssets
    if (activeTheme.kind === 'preset') return presetThemesData[activeTheme.id] || createEmptyAssets()
    const ct = customThemes.find((t) => t.id === activeTheme.id)
    return ct?.assets || createEmptyAssets()
  }, [activeTheme, presetThemesData, customThemes, randomAssets])

  // 仅自定义主题可写
  const setAssetsByLetter = useCallback((updater) => {
    if (!activeTheme || activeTheme.kind !== 'custom') return
    setCustomThemes((prev) => prev.map((t) => {
      if (t.id !== activeTheme.id) return t
      const next = typeof updater === 'function' ? updater(t.assets) : updater
      return { ...t, assets: next }
    }))
  }, [activeTheme])

  const handleCreateTheme = useCallback(() => {
    setThemeNameModal({ mode: 'create', initialName: '我的主题' })
  }, [])

  const handleRenameTheme = useCallback((id) => {
    const target = customThemes.find((t) => t.id === id)
    if (!target) return
    setThemeNameModal({ mode: 'edit', id, initialName: target.name })
  }, [customThemes])

  const handleSubmitThemeName = useCallback((name) => {
    if (!themeNameModal) return
    if (themeNameModal.mode === 'create') {
      const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
      const newTheme = { id, name, assets: createEmptyAssets() }
      setCustomThemes((prev) => [...prev, newTheme])
      setActiveThemeId(id)
    } else if (themeNameModal.mode === 'edit') {
      setCustomThemes((prev) => prev.map((t) => (t.id === themeNameModal.id ? { ...t, name } : t)))
    }
    setThemeNameModal(null)
  }, [themeNameModal])

  const handleRequestDeleteTheme = useCallback((id) => {
    const target = customThemes.find((t) => t.id === id)
    if (!target) return
    setDeleteThemeModal({ id, name: target.name })
  }, [customThemes])

  const handleConfirmDeleteTheme = useCallback(() => {
    if (!deleteThemeModal) return
    const id = deleteThemeModal.id
    setCustomThemes((prev) => prev.filter((t) => t.id !== id))
    setActiveThemeId((cur) => (cur === id ? RANDOM_THEME_ID : cur))
    setDeleteThemeModal(null)
  }, [deleteThemeModal])

  // 主页内容容器的状态：splash 还没结束 → 隐藏；splash 离开中 → 整页淡入；splash 卸载完 → 正常
  const contentClassName = !bootLoading
    ? 'app-content'
    : splashLeaving
      ? 'app-content is-revealing'
      : 'app-content is-pre-splash'

  return (
    <div className="app-shell">
      <div className={contentClassName}>
        <Routes>
          <Route
            path="/"
            element={
              <CollectionPage
                themes={themes}
                activeThemeId={activeThemeId}
                setActiveThemeId={setActiveThemeId}
                assetsByLetter={assetsByLetter}
                setAssetsByLetter={setAssetsByLetter}
                onCreateTheme={handleCreateTheme}
                onRenameTheme={handleRenameTheme}
                onDeleteTheme={handleRequestDeleteTheme}
                copy={homeCopy}
              />
            }
          />
          <Route
            path="/print"
            element={<PrintPage assetsByLetter={assetsByLetter} />}
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <HomeBottomInput placeholder={homeCopy?.placeholder} />

        {themeNameModal ? (
          <ThemeNameModal
            mode={themeNameModal.mode}
            initialName={themeNameModal.initialName}
            onClose={() => setThemeNameModal(null)}
            onSubmit={handleSubmitThemeName}
          />
        ) : null}

        {deleteThemeModal ? (
          <DeleteThemeModal
            themeName={deleteThemeModal.name}
            onClose={() => setDeleteThemeModal(null)}
            onConfirm={handleConfirmDeleteTheme}
          />
        ) : null}
      </div>

      {bootLoading ? (
        <div
          className={`splash-overlay${splashLeaving ? ' is-leaving' : ''}`}
          onTransitionEnd={handleSplashTransitionEnd}
        >
          <LetterLoader
            cycles={1}
            loop={false}
            showCaption={false}
            onDone={handleBootDone}
          />
        </div>
      ) : null}
    </div>
  )
}

export default App
