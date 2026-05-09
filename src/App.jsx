import { Fragment, useMemo, useRef, useState, useEffect } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import JSZip from 'jszip'
import './App.css'
import iconArrowLeft from './assets/Arrow left.svg'
import iconAlignLeft from './assets/Align left.svg'
import iconAlignCenter from './assets/Align center.svg'
import iconAlignRight from './assets/Align right.svg'
import iconPlus from './assets/Plus.svg'
import iconRatio11 from './assets/1_1.svg'
import iconRatio34 from './assets/3_4.svg'
import iconRatio916 from './assets/9_16.svg'
import iconShareNew from './assets/share_new_b.svg'

// example_garbage 优先（用作默认封面），其余 example 全部加载
const garbageModules = import.meta.glob('../example/example_garbage/*.{png,jpg,jpeg,webp,gif,svg}', {
  eager: true,
  import: 'default',
})

const allExampleModules = import.meta.glob('../example/**/*.{png,jpg,jpeg,webp,gif,svg}', {
  eager: true,
  import: 'default',
})

function createExampleAssets() {
  const seeded = {}

  // 先存 garbage（确保排在最前，作为封面）
  Object.entries(garbageModules).forEach(([filePath, imageUrl]) => {
    const fileName = filePath.split('/').pop() || ''
    const letterMatch = fileName.match(/^([a-zA-Z])/)
    if (!letterMatch) return
    const letter = letterMatch[1].toUpperCase()
    if (!seeded[letter]) seeded[letter] = []
    seeded[letter].push(imageUrl)
  })

  // 再追加其余 example（去重，不重复添加已有的 URL）
  Object.entries(allExampleModules).forEach(([filePath, imageUrl]) => {
    // garbage 里已经处理过的跳过
    if (filePath.includes('/example_garbage/')) return
    const fileName = filePath.split('/').pop() || ''
    const letterMatch = fileName.match(/^([a-zA-Z])/)
    if (!letterMatch) return
    const letter = letterMatch[1].toUpperCase()
    if (!seeded[letter]) seeded[letter] = []
    seeded[letter].push(imageUrl)
  })

  return seeded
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
        // alpha 通道：index = (y * width + x) * 4 + 3
        if (data[(y * width + x) * 4 + 3] > 8) {
          if (x < minX) minX = x
          if (x > maxX) maxX = x
          if (y < minY) minY = y
          if (y > maxY) maxY = y
        }
      }
    }

    // 全透明或没有内容时原样返回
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
  const tileH = 42 * scale
  const rowH = 58 * scale           // 与 generateCollageBlob 和 CSS 一致
  const placeholderWidth = 42 * scale
  const spaceWidth = 21 * scale
  const paddingX = 24 * scale
  const paddingY = 14 * scale

  const lineTotals = await Promise.all(
    collageLines.map(async (line) => {
      const widths = await Promise.all(
        line.map(async (item) => {
          if (item.type === 'space') return spaceWidth
          if (item.image) {
            const image = await loadImage(item.image)
            return Math.round((image.naturalWidth / image.naturalHeight) * tileH)
          }
          return placeholderWidth
        }),
      )
      return widths.reduce((sum, w) => sum + w, 0)
    }),
  )

  const contentWidth = Math.max(1, Math.max(...lineTotals))
  return {
    width: contentWidth + paddingX * 2,
    height: collageLines.length * rowH + paddingY * 2,
  }
}

async function generateCollageBlob(collageLines, textAlign = 'left', fixedCanvasSize = null) {
  const scale = 3
  const tileH = 42 * scale         // 素材高度
  const rowH = 58 * scale           // 行高 = 42 + 上下各 8px（与 CSS .collage-line 一致）
  const tileOffsetY = 8 * scale     // 素材在行内的垂直偏移 (58-42)/2 = 8
  const placeholderWidth = 42 * scale
  const spaceWidth = 21 * scale
  const paddingX = 24 * scale
  const paddingY = 14 * scale

  const lineMetrics = await Promise.all(
    collageLines.map(async (line) => {
      const widths = await Promise.all(
        line.map(async (item) => {
          if (item.type === 'space') {
            return spaceWidth
          }
          if (item.image) {
            const image = await loadImage(item.image)
            return Math.round((image.naturalWidth / image.naturalHeight) * tileH)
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
  const canvasWidth = fixedCanvasSize ? fixedCanvasSize.width : contentWidth + paddingX * 2
  const contentH = collageLines.length * rowH + paddingY * 2
  const canvasHeight = fixedCanvasSize ? fixedCanvasSize.height : contentH

  const canvas = document.createElement('canvas')
  canvas.width = canvasWidth
  canvas.height = canvasHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Unable to create canvas context')
  }

  // 暖色信纸背景（与生成页 #FAF9F2 一致）
  ctx.fillStyle = '#FAF9F2'
  ctx.fillRect(0, 0, canvasWidth, canvasHeight)

  // 信纸横线：画在每行底部（与 CSS border-bottom 一致），铺满整个画布
  ctx.strokeStyle = 'rgba(170, 150, 120, 0.15)'
  ctx.lineWidth = 1 * scale
  const totalLines = Math.ceil(canvasHeight / rowH)
  for (let i = 0; i < totalLines; i++) {
    const lineY = paddingY + (i + 1) * rowH
    if (lineY >= canvasHeight) break
    ctx.beginPath()
    ctx.moveTo(0, lineY)
    ctx.lineTo(canvasWidth, lineY)
    ctx.stroke()
  }

  ctx.font = `${32 * scale}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
  ctx.textBaseline = 'middle'

  // 顺序渲染每一行、每个字符
  for (let lineIndex = 0; lineIndex < collageLines.length; lineIndex++) {
    const line = collageLines[lineIndex]
    const lineWidth = lineMetrics[lineIndex].lineTotal
    let startX = paddingX

    if (textAlign === 'center') {
      startX = (canvasWidth - lineWidth) / 2
    } else if (textAlign === 'right') {
      startX = canvasWidth - paddingX - lineWidth
    }

    let x = startX
    // 素材在行内垂直居中
    const y = paddingY + lineIndex * rowH + tileOffsetY

    for (let itemIndex = 0; itemIndex < line.length; itemIndex++) {
      const item = line[itemIndex]
      const width = lineMetrics[lineIndex].widths[itemIndex]

      if (item.type === 'space') {
        x += width
        continue
      }

      if (item.image) {
        const image = await loadImage(item.image)
        ctx.drawImage(image, x, y, width, tileH)
        x += width
        continue
      }

      // 无素材占位格
      ctx.fillStyle = 'rgba(255, 255, 255, 0.5)'
      ctx.fillRect(x, y, width, tileH)
      ctx.strokeStyle = '#bdbdbd'
      ctx.setLineDash([6 * scale, 6 * scale])
      ctx.strokeRect(x + 1, y + 1, width - 2, tileH - 2)
      ctx.setLineDash([])
      ctx.fillStyle = '#111'
      ctx.textAlign = 'center'
      ctx.fillText(item.value, x + width / 2, y + tileH / 2)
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

  // 先计算最终帧（全部文字）的画布尺寸，所有帧统一使用该尺寸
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

function CollectionPage({ assetsByLetter, setAssetsByLetter }) {
  const letters = useMemo(
    () => Array.from({ length: 26 }, (_, index) => String.fromCharCode(65 + index)),
    [],
  )
  const [activeLetter, setActiveLetter] = useState('')
  const [activeRowLastLetter, setActiveRowLastLetter] = useState('')
  const [closingLetter, setClosingLetter] = useState('')
  const [closingRowLastLetter, setClosingRowLastLetter] = useState('')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [sheetClosing, setSheetClosing] = useState(false)

  // 长按上下文菜单：{ letter, index }
  const [contextAsset, setContextAsset] = useState(null)
  // 删除确认：{ letter, index }
  const [deleteConfirm, setDeleteConfirm] = useState(null)
  // 背景去除状态：null | { status: 'loading' } | { status: 'done', letter, processedUrl, queue }
  const [bgRemoval, setBgRemoval] = useState(null)
  // 处理耗时计数（秒）
  const [elapsed, setElapsed] = useState(0)

  const uploadInputRef = useRef(null)
  const cameraInputRef = useRef(null)
  const cardRefs = useRef({})
  // 记录本次上传/处理图片归属哪个字母（不影响面板展开）
  const uploadLetterRef = useRef('')
  // 用于判断「素材是否从有到无」的辅助 ref
  const prevActiveLetterRef = useRef('')
  const prevAssetCountRef = useRef(0)

  // 弹层打开时禁止页面滚动
  useEffect(() => {
    const isOpen = pickerOpen || !!contextAsset || !!deleteConfirm || !!bgRemoval
    document.body.style.overflow = isOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [pickerOpen, contextAsset, deleteConfirm, bgRemoval])

  // 处理中计时
  useEffect(() => {
    if (bgRemoval?.status !== 'loading') { setElapsed(0); return }
    setElapsed(0)
    const id = setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [bgRemoval?.status])

  const openSheet = (letter) => {
    if (letter) uploadLetterRef.current = letter
    setSheetClosing(false)
    setPickerOpen(true)
  }
  // 选相册 / 拍照：必须在用户手势同步上下文里调用 input.click()，
  // iOS Safari 不允许在 setTimeout / animationend 回调里触发 file input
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

  // ── 点击弹出上下文卡片，记录点击坐标用于定位 ──
  const showContextMenu = (letter, index, e) => {
    e.stopPropagation()
    const x = e.clientX
    const y = e.clientY
    const CARD_W = 160
    const CARD_H = 110
    const GAP = 8
    const vw = window.innerWidth
    const vh = window.innerHeight
    const left = x + CARD_W + GAP > vw ? x - CARD_W - GAP : x + GAP
    const top  = y + CARD_H + GAP > vh ? y - CARD_H - GAP : y + GAP
    setContextAsset({ letter, index, left, top })
  }

  // ── 把 data URL 转成 Blob（不依赖 fetch，兼容 iOS Safari）──
  const dataUrlToBlob = (dataUrl) => {
    const [header, b64] = dataUrl.split(',')
    const mime = header.match(/:(.*?);/)[1]
    const binary = atob(b64)
    const u8 = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) u8[i] = binary.charCodeAt(i)
    return new Blob([u8], { type: mime })
  }

  // ── 背景去除队列处理 ──
  const processNext = async (queue, letter) => {
    if (!queue.length) { setBgRemoval(null); return }
    const [dataUrl, ...rest] = queue
    setBgRemoval({ status: 'loading', letter, dataUrl, queue: rest })
    try {
      const { removeBackground } = await import('@imgly/background-removal')
      const blob = dataUrlToBlob(dataUrl)
      const resultBlob = await removeBackground(blob, {
        // small 模型（u2netp ~4 MB），比默认 medium 快 10x，移动端约 10-20s
        model: 'small',
        output: { format: 'image/png', quality: 1 },
      })
      const croppedBlob = await autoCropTransparent(resultBlob)
      const processedUrl = URL.createObjectURL(croppedBlob)
      setBgRemoval({ status: 'done', letter, processedUrl, queue: rest })
    } catch (err) {
      console.error('[bg-removal] failed:', err)
      setBgRemoval({ status: 'error', letter, dataUrl, queue: rest })
    }
  }

  // ── 上传处理（改为触发背景去除） ──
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

  // 保存当前处理结果，继续下一张
  const handleBgSave = () => {
    if (!bgRemoval || bgRemoval.status !== 'done') return
    const { letter, processedUrl, queue } = bgRemoval
    setAssetsByLetter((prev) => ({
      ...prev,
      [letter]: [...(prev[letter] || []), processedUrl],
    }))
    processNext(queue, letter)
  }

  // 丢弃当前处理结果，继续下一张
  const handleBgDiscard = () => {
    if (!bgRemoval || bgRemoval.status !== 'done') return
    URL.revokeObjectURL(bgRemoval.processedUrl)
    processNext(bgRemoval.queue, bgRemoval.letter)
  }

  // 错误时：保存原图并继续
  const handleBgSkip = () => {
    if (!bgRemoval || bgRemoval.status !== 'error') return
    const { letter, dataUrl, queue } = bgRemoval
    setAssetsByLetter((prev) => ({
      ...prev,
      [letter]: [...(prev[letter] || []), dataUrl],
    }))
    processNext(queue, letter)
  }

  // 错误时：直接丢弃并继续
  const handleBgSkipDiscard = () => {
    if (!bgRemoval || bgRemoval.status !== 'error') return
    processNext(bgRemoval.queue, bgRemoval.letter)
  }

  // ── 素材操作 ──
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

  // 当前展开字母的素材从「有」变「无」时，自动收起并取消选中
  // 注意：activeLetter 切换到原本就没有素材的字母时不应触发收起
  useEffect(() => {
    const letter = activeLetter
    const count = letter ? (assetsByLetter[letter]?.length || 0) : 0

    // activeLetter 没变：同一字母素材从 >0 降为 0 → 收起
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

  // 在 activeLetter 变化后重新计算该字母所在行的最后一个字母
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

  // 空字母点击：只记录目标字母，不展开面板
  const handleEmptyLetterClick = (letter) => {
    uploadLetterRef.current = letter
    openSheet()
  }

  const handleLetterToggle = (letter) => {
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

  return (
    <main className="page page-collection">
      <section className="letter-grid" aria-label="A to Z letter grid">
        {letters.map((letter) => {
          const hasAssets = (assetsByLetter[letter]?.length || 0) > 0
          const isSelected = activeLetter === letter

          return (
            <Fragment key={letter}>
              <article
                ref={(el) => { cardRefs.current[letter] = el }}
                className={`letter-card ${isSelected ? 'is-selected' : ''}`}
                onClick={() => hasAssets ? handleLetterToggle(letter) : handleEmptyLetterClick(letter)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    hasAssets ? handleLetterToggle(letter) : handleEmptyLetterClick(letter)
                  }
                }}
              >
                <div className="letter-preview">
                  {hasAssets
                    ? <img className="letter-image" src={assetsByLetter[letter][0]} alt={`${letter}`} />
                    : <span className="letter-empty-label" aria-hidden="true">{letter}</span>
                  }
                </div>
              </article>

              {/* 展开面板 */}
              {activeLetter && activeRowLastLetter === letter ? (
                <section className="letter-expand-panel" aria-label="assets">
                  <div className="assets-gallery">
                    <button type="button" className="asset-add-button" onClick={() => openSheet(activeLetter)} aria-label="Add">
                      <img src={iconPlus} width={18} height={18} alt="" aria-hidden="true" />
                    </button>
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

              {/* 关闭动画面板 */}
              {closingLetter && closingRowLastLetter === letter ? (
                <section
                  className="letter-expand-panel is-closing"
                  aria-hidden="true"
                  onAnimationEnd={() => { setClosingLetter(''); setClosingRowLastLetter('') }}
                >
                  <div className="assets-gallery">
                    <button type="button" className="asset-add-button" tabIndex={-1}>
                      <img src={iconPlus} width={18} height={18} alt="" aria-hidden="true" />
                    </button>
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

      {/* ── Bottom Sheet ── */}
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
                从相册选取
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

      {/* ── 长按上下文菜单：无蒙层，跟随触摸点悬浮 ── */}
      {contextAsset ? (
        <>
          {/* 透明点击捕获层，点击任意位置关闭 */}
          <div className="context-backdrop" onClick={() => setContextAsset(null)} />
          <div
            className="context-card"
            style={{ left: contextAsset.left, top: contextAsset.top }}
            onClick={(e) => e.stopPropagation()}
          >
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

      {/* ── 删除确认 ── */}
      {deleteConfirm ? (
        <div className="modal-overlay" onClick={() => setDeleteConfirm(null)}>
          <div className="confirm-card" onClick={(e) => e.stopPropagation()}>
            <p className="confirm-title">确定删除这张照片？</p>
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

      {/* ── 背景去除加载 / 结果 / 错误 ── */}
      {bgRemoval ? (
        <div className="bg-removal-overlay">
          {bgRemoval.status === 'loading' ? (
            <div className="bg-removal-card bg-removal-card--loading">
              <div className="bg-removal-spinner" />
              <p className="bg-removal-label">正在去除背景…</p>
              <p className="bg-removal-time">
                {elapsed < 3
                  ? '正在启动…'
                  : elapsed < 15
                    ? `大约还需 ${Math.max(3, 18 - elapsed)} 秒`
                    : '即将完成…'}
              </p>
            </div>
          ) : bgRemoval.status === 'error' ? (
            <div className="bg-removal-card bg-removal-card--error">
              <p className="bg-removal-label">背景去除失败</p>
              <p className="bg-removal-time">保存原图还是丢弃？</p>
              <div className="bg-removal-actions">
                <button type="button" className="confirm-btn confirm-btn-cancel" onClick={handleBgSkipDiscard}>
                  丢弃
                </button>
                <button type="button" className="confirm-btn confirm-btn-save" onClick={handleBgSkip}>
                  保存原图
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-removal-card bg-removal-card--done">
              <img className="bg-removal-preview" src={bgRemoval.processedUrl} alt="Result" />
              <div className="bg-removal-actions">
                <button type="button" className="confirm-btn confirm-btn-cancel" onClick={handleBgDiscard}>
                  丢弃
                </button>
                <button type="button" className="confirm-btn confirm-btn-save" onClick={handleBgSave}>
                  保存
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}
    </main>
  )
}

// 比例配置：key → { label, widthRatio, heightRatio, icon, downloadW, downloadH }
const RATIO_OPTIONS = [
  { key: '1/1',  label: '1:1',  icon: iconRatio11,  w: 1,  h: 1,  downloadW: 1500, downloadH: 1500 },
  { key: '3/4',  label: '3:4',  icon: iconRatio34,  w: 3,  h: 4,  downloadW: 1500, downloadH: 2000 },
  { key: '9/16', label: '9:16', icon: iconRatio916, w: 9,  h: 16, downloadW: 1080, downloadH: 1920 },
]

function PrintPage({ assetsByLetter, onInputChange }) {
  const [inputText, setInputText] = useState('')
  const [textAlign, setTextAlign] = useState('center')
  const [canvasRatio, setCanvasRatio] = useState('9/16')
  const [fixedImages, setFixedImages] = useState({})
  const [scale, setScale] = useState(1)
  const [extraLineCount, setExtraLineCount] = useState(0)
  const [aiPrompt, setAiPrompt] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [animatingPoem, setAnimatingPoem] = useState(false)
  const [capsuleExpanded, setCapsuleExpanded] = useState(false)
  const [shareImageUrl, setShareImageUrl] = useState(null)
  const [shareBlob, setShareBlob] = useState(null)
  const [showRatioMenu, setShowRatioMenu] = useState(false)
  const [showAlignMenu, setShowAlignMenu] = useState(false)
  const [toolbarScrolled, setToolbarScrolled] = useState(false)
  const navigate = useNavigate()
  const wrapRef = useRef(null)    // print-preview-wrap
  const previewRef = useRef(null) // print-preview-card（内容 scale 用）
  const contentRef = useRef(null)
  const promptInputRef = useRef(null) // 底部展开输入框 textarea

  const currentRatio = RATIO_OPTIONS.find((r) => r.key === canvasRatio) || RATIO_OPTIONS[0]

  // Print 页挂载时把 body 背景换成暖色（防止键盘弹起时露出灰色），卸载时还原
  useEffect(() => {
    const prev = document.body.style.backgroundColor
    document.body.style.backgroundColor = '#FAF9F2'
    return () => { document.body.style.backgroundColor = prev }
  }, [])

  const applyText = (rawText) => {
    const sanitized = rawText.replace(/[^a-zA-Z \n]/g, '')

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

  const handleTextInput = (event) => {
    applyText(event.target.value)
  }

  const handleGeneratePoem = async () => {
    if (!aiPrompt.trim() || aiLoading) return

    setAiLoading(true)
    try {
      const response = await fetch('/api/generate-poem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiPrompt }),
      })

      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(data.error || `Server error ${response.status}`)
      }

      const { poem } = await response.json()
      if (!poem) throw new Error('Empty response')
      applyText(poem)
      setAnimatingPoem(true)
      setCapsuleExpanded(false)
    } catch (err) {
      console.error('AI generation failed:', err)
      alert('生成失败，请重试')
    } finally {
      setAiLoading(false)
    }
  }

  const collageLines = useMemo(
    () => buildCollageLines(inputText, fixedImages),
    [inputText, fixedImages],
  )

  // 内容宽度溢出时等比缩小（仅按宽度缩放，高度溢出由滚动处理）
  // 同时监听卡片（previewRef）和内容（contentRef）：
  //   - 卡片缩小（键盘弹起）→ 重算 scale
  //   - 内容扩展（图片加载完）→ 重算 scale
  useEffect(() => {
    const container = previewRef.current
    const content = contentRef.current
    if (!container || !content) return

    const LINE_H = 58

    const recalc = () => {
      // 减去容器 padding，得到真实可用内容区域
      const cs = getComputedStyle(container)
      const cW = container.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
      const cH = container.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
      // transform 不影响 scrollWidth，可直接读取真实展开尺寸
      const contentW = content.scrollWidth
      const scaleX = contentW > cW ? cW / contentW : 1
      setScale(scaleX)

      // 计算填满可见区域所需的最小行数，补充额外空行使横线铺满屏幕
      const minContentH = cH / scaleX          // 缩放前需要的最小内容高度
      const minLines = Math.ceil(minContentH / LINE_H)
      setExtraLineCount(Math.max(0, minLines - collageLines.length))

      // transform: scale() 不改变文档流占位。先重置高度读取自然尺寸，
      // 再用负 margin 收回缩放后多余的空白，让滚动范围精确匹配视觉高度。
      content.style.height = 'auto'
      const contentH = content.scrollHeight
      content.style.height = `${contentH}px`
      content.style.marginBottom = `${contentH * (scaleX - 1)}px`
    }

    recalc()

    const observer = new ResizeObserver(recalc)
    observer.observe(content)   // 内容尺寸变化（图片加载）
    observer.observe(container) // 卡片尺寸变化（键盘弹起 / 比例切换）

    return () => observer.disconnect()
  }, [collageLines, textAlign, canvasRatio])

  // 诗歌生成动画完成后自动重置
  useEffect(() => {
    if (!animatingPoem) return
    const totalTiles = collageLines.reduce((sum, line) =>
      sum + line.filter(i => i.type !== 'space').length, 0)
    const timer = setTimeout(() => setAnimatingPoem(false), totalTiles * 15 + 650)
    return () => clearTimeout(timer)
  }, [animatingPoem, collageLines])

  const hasInput = inputText.trim().length > 0

  // 展开输入框时自动聚焦 textarea
  useEffect(() => {
    if (capsuleExpanded && promptInputRef.current) {
      // 延迟一帧让过渡动画开始后再聚焦，避免移动端键盘弹起时打断动画
      requestAnimationFrame(() => promptInputRef.current?.focus())
    }
  }, [capsuleExpanded])

  // 监听滚动区域，内容滚到工具栏下方时添加背景模糊
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return
    const onScroll = () => setToolbarScrolled(wrap.scrollTop > 0)
    wrap.addEventListener('scroll', onScroll, { passive: true })
    return () => wrap.removeEventListener('scroll', onScroll)
  }, [hasInput])

  // 清空所有内容，回到空输入框状态
  const handleClear = () => {
    setInputText('')
    setFixedImages({})
    setAiPrompt('')
    setScale(1)
    onInputChange?.('')
  }

  // 生成分享图片并弹出分享页
  const handleShare = async () => {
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

      ctx.fillStyle = '#FAF9F2'
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

      // 外层画布也绘制信纸横线，铺满整个画布
      const outerRowH = 58 * 3  // 与 generateCollageBlob 一致
      ctx.strokeStyle = 'rgba(170, 150, 120, 0.15)'
      ctx.lineWidth = 3
      for (let ly = outerRowH; ly < CANVAS_H; ly += outerRowH) {
        ctx.beginPath()
        ctx.moveTo(0, ly)
        ctx.lineTo(CANVAS_W, ly)
        ctx.stroke()
      }

      let drawX
      if (textAlign === 'left') drawX = 0
      else if (textAlign === 'right') drawX = CANVAS_W - scaledW
      else drawX = Math.round((CANVAS_W - scaledW) / 2)

      const drawY = Math.round((CANVAS_H - scaledH) / 2)
      ctx.drawImage(naturalImg, drawX, drawY, scaledW, scaledH)

      const outBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
      const previewUrl = URL.createObjectURL(outBlob)
      setShareBlob(outBlob)
      setShareImageUrl(previewUrl)
    } finally {
      URL.revokeObjectURL(naturalUrl)
    }
  }

  const handleCloseShare = () => {
    if (shareImageUrl) URL.revokeObjectURL(shareImageUrl)
    setShareImageUrl(null)
    setShareBlob(null)
  }

  const handleSaveImage = () => {
    if (!shareImageUrl) return
    const anchor = document.createElement('a')
    anchor.href = shareImageUrl
    anchor.download = 'collage-poem.png'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  }

  const handleNativeShare = async () => {
    if (!shareBlob) return
    try {
      const file = new File([shareBlob], 'collage-poem.png', { type: 'image/png' })
      await navigator.share({ files: [file], title: aiPrompt || '我的拼贴诗' })
    } catch (err) {
      if (err.name !== 'AbortError') {
        // 不支持分享文件时回退为保存
        handleSaveImage()
      }
    }
  }

  const handleDownloadSequence = async () => {
    if (!hasInput) return
    await downloadPNGSequence(inputText, fixedImages, textAlign)
  }

  let flatTileIdx = 0

  return (
    <main className="page-print">
      {/* 顶部工具栏：仅在有内容时显示，悬浮于页面最顶部 */}
      {hasInput && (
        <header className={`print-toolbar${toolbarScrolled ? ' toolbar-scrolled' : ''}`}>
          {/* 左侧：圆形关闭按钮 */}
          <button type="button" className="print-circle-btn" onClick={handleClear} aria-label="关闭">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>

          {/* 中间胶囊：画幅比例 + 对齐方式 */}
          <div className="print-toolbar-capsule">
            {/* 画幅比例 */}
            <div className="toolbar-dropdown-wrap">
              <button
                type="button"
                className="toolbar-capsule-btn"
                onClick={() => { setShowRatioMenu((v) => !v); setShowAlignMenu(false) }}
                aria-label="画幅比例"
              >
                <img src={currentRatio.icon} width={18} height={18} alt="" aria-hidden="true" />
              </button>
              {showRatioMenu && (
                <>
                  <div className="toolbar-dropdown-backdrop" onClick={() => setShowRatioMenu(false)} />
                  <div className="toolbar-dropdown-menu">
                    <div className="toolbar-dropdown-group">
                      {RATIO_OPTIONS.map((ratio) => (
                        <button
                          key={ratio.key}
                          type="button"
                          className={`toolbar-dropdown-item${canvasRatio === ratio.key ? ' is-active' : ''}`}
                          onClick={() => { setCanvasRatio(ratio.key); setShowRatioMenu(false) }}
                        >
                          <img src={ratio.icon} width={18} height={18} alt="" aria-hidden="true" />
                          <span>{ratio.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* 对齐方式 */}
            <div className="toolbar-dropdown-wrap">
              <button
                type="button"
                className="toolbar-capsule-btn"
                onClick={() => { setShowAlignMenu((v) => !v); setShowRatioMenu(false) }}
                aria-label="对齐方式"
              >
                <img
                  src={textAlign === 'left' ? iconAlignLeft : textAlign === 'right' ? iconAlignRight : iconAlignCenter}
                  width={18} height={18} alt="" aria-hidden="true"
                />
              </button>
              {showAlignMenu && (
                <>
                  <div className="toolbar-dropdown-backdrop" onClick={() => setShowAlignMenu(false)} />
                  <div className="toolbar-dropdown-menu">
                    <div className="toolbar-dropdown-group">
                      <button
                        type="button"
                        className={`toolbar-dropdown-item${textAlign === 'left' ? ' is-active' : ''}`}
                        onClick={() => { setTextAlign('left'); setShowAlignMenu(false) }}
                      >
                        <img src={iconAlignLeft} width={18} height={18} alt="" aria-hidden="true" />
                        <span>左对齐</span>
                      </button>
                      <button
                        type="button"
                        className={`toolbar-dropdown-item${textAlign === 'center' ? ' is-active' : ''}`}
                        onClick={() => { setTextAlign('center'); setShowAlignMenu(false) }}
                      >
                        <img src={iconAlignCenter} width={18} height={18} alt="" aria-hidden="true" />
                        <span>居中</span>
                      </button>
                      <button
                        type="button"
                        className={`toolbar-dropdown-item${textAlign === 'right' ? ' is-active' : ''}`}
                        onClick={() => { setTextAlign('right'); setShowAlignMenu(false) }}
                      >
                        <img src={iconAlignRight} width={18} height={18} alt="" aria-hidden="true" />
                        <span>右对齐</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* 右侧：圆形分享按钮 */}
          <button
            type="button"
            className="print-circle-btn"
            onClick={handleShare}
            disabled={!hasInput}
            aria-label="分享"
          >
            <img src={iconShareNew} width={20} height={20} alt="" aria-hidden="true" />
          </button>
        </header>
      )}

      {hasInput ? (
        <>
          {/* 预览区 */}
          <section className="print-preview-wrap" ref={wrapRef} aria-label="拼贴结果区域">
            <div
              className="print-preview-card"
              ref={previewRef}
              style={{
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
                    textAlign === 'left' ? 'left top'
                    : textAlign === 'right' ? 'right top'
                    : 'center top',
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
                      const tIdx = flatTileIdx++
                      const animCls = animatingPoem ? ' tile-animate-in' : ''
                      const animStyle = animatingPoem ? {
                        '--fly-x': (tIdx * 73 + 41) % 161 - 80,
                        '--fly-y': (tIdx * 137 + 59) % 161 - 80,
                        '--fly-r': (tIdx * 37 + 17) % 61 - 30,
                        animationDelay: `${tIdx * 15}ms`,
                      } : undefined
                      if (item.image) {
                        return <img key={item.key} className={`collage-tile-image${animCls}`} style={animStyle} src={item.image} alt={`${item.value} 素材`} />
                      }
                      return (
                        <span key={item.key} className={`collage-tile-placeholder${animCls}`} style={animStyle}>
                          {item.value}
                        </span>
                      )
                    })}
                  </div>
                ))}
                {/* 额外空行：填满可见区域，让横线铺满整个信纸 */}
                {extraLineCount > 0 && Array.from({ length: extraLineCount }, (_, i) => (
                  <div key={`extra-${i}`} className="collage-line collage-line-filler" />
                ))}
              </div>
            </div>
          </section>

          {/* 底部胶囊/展开输入：两个元素始终存在，通过 CSS 过渡切换 */}
          <div className={`print-input-bar${capsuleExpanded ? ' is-expanded' : ''}`}>
            {/* 胶囊形式 */}
            <div className="print-input-capsule" onClick={() => setCapsuleExpanded(true)} role="button" tabIndex={0}>
              <span className="capsule-text">{aiPrompt || '换个主题试试…'}</span>
              <span className="capsule-icon">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none">
                  <path d="M19.43 20.9898H4.56998C4.06998 20.9898 3.66998 20.5898 3.66998 20.0898C3.66998 19.5898 4.06998 19.1898 4.56998 19.1898H19.43C19.93 19.1898 20.33 19.5898 20.33 20.0898C20.33 20.5898 19.93 20.9898 19.43 20.9898ZM9.46998 17.6598C10.1 17.5898 10.69 17.2998 11.14 16.8498L20.12 7.78978C21.2382 6.67153 21.2382 4.80804 20.12 3.68979C18.99 2.55979 17.15 2.55979 16.02 3.68979L7.01998 12.7698C6.57998 13.2098 6.29998 13.7998 6.22998 14.4198L6.02998 16.1998C5.97998 16.6598 6.13998 17.1098 6.45998 17.4398C6.74998 17.7198 7.12998 17.8798 7.51998 17.8798C8.16727 17.8798 8.82812 17.7391 9.46998 17.6598ZM18.84 4.97979C19.2638 5.40361 19.2658 6.12374 18.83 6.53979L9.84998 15.5998C9.68998 15.7598 9.47998 15.8598 9.25998 15.8798L7.85998 16.0398L8.01998 14.6298C8.03998 14.4098 8.13998 14.1998 8.29998 14.0498L17.29 4.97979C17.72 4.54979 18.42 4.54979 18.84 4.97979Z" fill="currentColor" fillOpacity="0.8" />
                </svg>
              </span>
            </div>
            {/* 展开输入 */}
            <div className="print-input-wrap">
              <textarea
                ref={promptInputRef}
                className="ai-prompt-input"
                placeholder="请输入"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); handleGeneratePoem() } }}
                disabled={aiLoading}
                rows={3}
              />
              <div className="ai-prompt-actions">
                <button type="button" className="capsule-collapse-btn" onClick={() => setCapsuleExpanded(false)} aria-label="收起">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="6 9 12 15 18 9" />
                  </svg>
                </button>
                <button
                  type="button"
                  className="ai-generate-btn"
                  onClick={handleGeneratePoem}
                  disabled={aiLoading || !aiPrompt.trim()}
                  aria-label="生成"
                >
                  {aiLoading ? (
                    <span className="ai-btn-loading" />
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="12" y1="19" x2="12" y2="5" />
                      <polyline points="5 12 12 5 19 12" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : (
        <>
          {/* 顶部栏：返回 + 标题 */}
          <header className="print-default-header">
            <button type="button" className="print-circle-btn" onClick={() => navigate('/')} aria-label="返回首页">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6" />
              </svg>
            </button>
            <h1 className="print-page-title">生活印诗机</h1>
            {/* 右侧占位，保持标题居中 */}
            <span className="print-header-spacer" />
          </header>

          {/* 居中布局：提示 + 输入框 */}
          <div className="print-center-layout">
            <div className="print-empty-hint">
              <p className="print-empty-icon">✦</p>
              <p className="print-empty-text">将生活碎片演变成诗</p>
            </div>
            <div className="print-input-wrap print-input-centered">
              <textarea
                className="ai-prompt-input"
                placeholder="请输入"
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); handleGeneratePoem() } }}
                disabled={aiLoading}
                rows={2}
              />
              <div className="ai-prompt-actions">
                <button
                  type="button"
                  className="ai-generate-btn"
                  onClick={handleGeneratePoem}
                  disabled={aiLoading || !aiPrompt.trim()}
                  aria-label="生成"
                >
                  {aiLoading ? (
                    <span className="ai-btn-loading" />
                  ) : (
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                      <line x1="12" y1="19" x2="12" y2="5" />
                      <polyline points="5 12 12 5 19 12" />
                    </svg>
                  )}
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* 分享浮窗：全屏上下布局 */}
      {shareImageUrl && (
        <div className="share-overlay">
          <button type="button" className="share-close-btn" onClick={handleCloseShare} aria-label="关闭">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>

          {/* 上部：预览图 */}
          <div className="share-image-wrap">
            <img className="share-image" src={shareImageUrl} alt="拼贴诗预览" />
          </div>

          {/* 下部：提示 + 操作按钮 */}
          <div className="share-bottom">
            <p className="share-hint">长按图片保存到相册</p>
            <div className="share-actions">
              <button type="button" className="share-action-btn" onClick={handleSaveImage}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                  <polyline points="7 10 12 15 17 10" />
                  <line x1="12" y1="15" x2="12" y2="3" />
                </svg>
                <span>保存图片</span>
              </button>
              {typeof navigator !== 'undefined' && navigator.share && (
                <button type="button" className="share-action-btn" onClick={handleNativeShare}>
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                    <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" />
                    <line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                  </svg>
                  <span>分享给好友</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

function FooterPrintButton() {
  const navigate = useNavigate()
  const location = useLocation()
  const isPrintPage = location.pathname === '/print'

  if (isPrintPage) return null

  return (
    <footer className="app-footer">
      <button
        type="button"
        className="print-button"
        onClick={() => navigate('/print')}
      >
        去拼贴！
      </button>
    </footer>
  )
}

function App() {
  const [assetsByLetter, setAssetsByLetter] = useState(() => createExampleAssets())

  return (
    <div className="app-shell">
      <Routes>
        <Route
          path="/"
          element={
            <CollectionPage assetsByLetter={assetsByLetter} setAssetsByLetter={setAssetsByLetter} />
          }
        />
        <Route
          path="/print"
          element={
            <PrintPage
              assetsByLetter={assetsByLetter}
            />
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <FooterPrintButton />
    </div>
  )
}

export default App
