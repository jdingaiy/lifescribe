import { Fragment, useMemo, useRef, useState, useEffect, useCallback } from 'react'
import ReactCrop from 'react-image-crop'
import 'react-image-crop/dist/ReactCrop.css'
import { flushSync } from 'react-dom'
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import JSZip from 'jszip'
import './App.css'
import iconArrowLeft from './assets/Arrow left.svg'
import iconAlignLeft from './assets/Align left.svg'
import iconAlignCenter from './assets/Align center.svg'
import iconAlignRight from './assets/Align right.svg'
import iconPlus from './assets/Plus.svg'
import iconRemoveBg from './assets/removebg.svg'
import iconCrop from './assets/Crop.svg'
import iconClose from './assets/X.svg'
import iconRatio11 from './assets/1_1.svg'
import iconRatio34 from './assets/3_4.svg'
import iconRatio916 from './assets/9_16.svg'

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

  // 白色背景
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, canvasWidth, canvasHeight)
  ctx.font = `${72 * scale}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`
  ctx.textBaseline = 'middle'

  // 顺序渲染每一行、每个字符
  // 注意：必须顺序执行（不能用 Promise.all），否则 x 坐标会被并发 async 函数同时修改导致错位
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

      // 无素材占位格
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
  // 图片处理流程状态：
  //   null
  //   { status:'preview',  letter, dataUrl, queue }
  //   { status:'cropping', letter, dataUrl, queue }
  //   { status:'loading',  letter, dataUrl, queue }
  //   { status:'done',     letter, processedUrl, queue }
  //   { status:'error',    letter, dataUrl, queue }
  const [bgRemoval, setBgRemoval] = useState(null)
  // bg removal 计时
  const [elapsed, setElapsed] = useState(0)
  // react-image-crop 裁剪选区
  const [cropState, setCropState] = useState(null)
  const [completedCrop, setCompletedCrop] = useState(null)
  const [flySave, setFlySave] = useState(null)
  const cropImgRef = useRef(null)
  const imageProcImgRef = useRef(null)
  const bgRemovalJobRef = useRef(0)
  const bgRemovalWorkerRef = useRef(null)

  const uploadInputRef = useRef(null)
  const cameraInputRef = useRef(null)
  const cardRefs = useRef({})
  // 记录本次上传/处理图片归属哪个字母（不影响面板展开）
  const uploadLetterRef = useRef('')
  // 用于判断「素材是否从有到无」的辅助 ref
  const prevActiveLetterRef = useRef('')
  const prevAssetCountRef = useRef(0)

  useEffect(() => () => {
    bgRemovalWorkerRef.current?.terminate()
    bgRemovalWorkerRef.current = null
  }, [])

  // 弹层打开时禁止页面滚动
  useEffect(() => {
    const isOpen = pickerOpen || !!contextAsset || !!deleteConfirm || !!bgRemoval || !!flySave
    document.body.style.overflow = isOpen ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [pickerOpen, contextAsset, deleteConfirm, bgRemoval, flySave])

  // bg removal 计时（只在 loading 时跑）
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

  // ── 队列推进：显示下一张的预览卡片，或全部完成则关闭 ──
  const processNext = useCallback((queue, letter) => {
    if (!queue.length) { setBgRemoval(null); return }
    const [dataUrl, ...rest] = queue
    setBgRemoval({ status: 'preview', letter, dataUrl, queue: rest })
    setCropState(null)
    setCompletedCrop(null)
  }, [])

  // ── 上传：读完文件后先进预览 ──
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

  // ── 保存动效：图片飞入对应字母格。
  // 先把新素材设为 cover，避免动画结束后字母卡片从旧 cover 闪到新 cover。
  const startSaveFlyAnimation = useCallback((src, letter, queue) => {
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

    setAssetsByLetter((prev) => ({
      ...prev,
      // 新增素材放到最前面，作为该字母集合 cover
      [letter]: [src, ...(prev[letter] || [])],
    }))

    setFlySave({
      src,
      letter,
      queue,
      start,
      target,
    })
  }, [setAssetsByLetter])

  const handleSaveFlyEnd = () => {
    if (!flySave) return
    const { letter, queue } = flySave
    setFlySave(null)
    processNext(queue, letter)
  }

  // ── 预览：直接保存原图，继续下一张 ──
  const handleSaveAsIs = () => {
    if (!bgRemoval || bgRemoval.status !== 'preview') return
    const { letter, dataUrl, queue } = bgRemoval
    startSaveFlyAnimation(dataUrl, letter, queue)
  }

  // ── 预览：丢弃这张，继续下一张 ──
  const handleSkipImage = () => {
    if (!bgRemoval || bgRemoval.status !== 'preview') return
    processNext(bgRemoval.queue, bgRemoval.letter)
  }

  // ── 预览 / 去背景结果 → 裁剪模式 ──
  const handleStartCrop = () => {
    if (!bgRemoval || (bgRemoval.status !== 'preview' && bgRemoval.status !== 'done')) return
    setCropState(null)
    setCompletedCrop(null)
    if (bgRemoval.status === 'done') {
      setBgRemoval({
        status: 'cropping',
        letter: bgRemoval.letter,
        dataUrl: bgRemoval.processedUrl,
        queue: bgRemoval.queue,
        cropSource: 'done',
      })
      return
    }
    setBgRemoval({ ...bgRemoval, status: 'cropping', cropSource: 'preview' })
  }

  // ── 关闭整个上传图片流程 ──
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

  // ── 去背景：取消，回到上一步预览 ──
  const handleCancelRemoveBg = () => {
    if (!bgRemoval || bgRemoval.status !== 'loading') return
    bgRemovalJobRef.current += 1
    bgRemovalWorkerRef.current?.terminate()
    bgRemovalWorkerRef.current = null
    flushSync(() => {
      setBgRemoval({ status: 'preview', letter: bgRemoval.letter, dataUrl: bgRemoval.dataUrl, queue: bgRemoval.queue })
    })
  }

  // ── 裁剪：取消，回到进入裁剪前的状态 ──
  const handleCancelCrop = () => {
    if (!bgRemoval || bgRemoval.status !== 'cropping') return
    if (bgRemoval.cropSource === 'done') {
      setBgRemoval({ status: 'done', letter: bgRemoval.letter, processedUrl: bgRemoval.dataUrl, queue: bgRemoval.queue })
    } else {
      setBgRemoval({ status: 'preview', letter: bgRemoval.letter, dataUrl: bgRemoval.dataUrl, queue: bgRemoval.queue })
    }
    setCropState(null)
    setCompletedCrop(null)
  }

  // ── 裁剪：确认，用 canvas 提取裁剪区域，回到预览 ──
  const handleConfirmCrop = () => {
    if (!bgRemoval || bgRemoval.status !== 'cropping') return
    const img = cropImgRef.current
    if (!img || !completedCrop?.width || !completedCrop?.height) {
      // 没有选区，回到进入裁剪前的状态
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
      setBgRemoval({ status: 'done', letter: bgRemoval.letter, processedUrl: croppedDataUrl, queue: bgRemoval.queue })
    } else {
      setBgRemoval({ status: 'preview', letter: bgRemoval.letter, dataUrl: croppedDataUrl, queue: bgRemoval.queue })
    }
    setCropState(null)
    setCompletedCrop(null)
  }

  // ── 预览 → 去除背景（异步） ──
  const handleRemoveBg = async () => {
    if (!bgRemoval || bgRemoval.status !== 'preview') return
    const { letter, dataUrl, queue } = bgRemoval
    const jobId = bgRemovalJobRef.current + 1
    bgRemovalJobRef.current = jobId
    setBgRemoval({ status: 'loading', letter, dataUrl, queue })
    try {
      bgRemovalWorkerRef.current?.terminate()
      const worker = new Worker(new URL('./bgRemoval.worker.js', import.meta.url), { type: 'module' })
      bgRemovalWorkerRef.current = worker
      const blob = dataUrlToBlob(dataUrl)
      const resultBlob = await new Promise((resolve, reject) => {
        worker.onmessage = (event) => {
          const { ok, blob: outputBlob, error } = event.data || {}
          if (ok) resolve(outputBlob)
          else reject(new Error(error || 'Background removal failed'))
        }
        worker.onerror = reject
        worker.postMessage({
          blob,
          config: {
            model: 'isnet',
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
      setBgRemoval({ status: 'done', letter, processedUrl, queue })
    } catch (err) {
      bgRemovalWorkerRef.current?.terminate()
      bgRemovalWorkerRef.current = null
      if (jobId !== bgRemovalJobRef.current) return
      console.error('[bg-removal] failed:', err)
      setBgRemoval({ status: 'error', letter, dataUrl, queue })
    }
  }

  // ── 去背景结果：保存，继续下一张 ──
  const handleBgSave = () => {
    if (!bgRemoval || bgRemoval.status !== 'done') return
    const { letter, processedUrl, queue } = bgRemoval
    startSaveFlyAnimation(processedUrl, letter, queue)
  }

  // ── 去背景结果：丢弃，继续下一张 ──
  const handleBgDiscard = () => {
    if (!bgRemoval || bgRemoval.status !== 'done') return
    if (bgRemoval.processedUrl?.startsWith('blob:')) URL.revokeObjectURL(bgRemoval.processedUrl)
    processNext(bgRemoval.queue, bgRemoval.letter)
  }

  // ── 去背景失败：保存原图，继续下一张 ──
  const handleBgSkip = () => {
    if (!bgRemoval || bgRemoval.status !== 'error') return
    const { letter, dataUrl, queue } = bgRemoval
    startSaveFlyAnimation(dataUrl, letter, queue)
  }

  // ── 去背景失败：丢弃，继续下一张 ──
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
                Choose from Library
              </button>
              <div className="sheet-divider" />
              <button type="button" className="sheet-item" onClick={handlePickCamera}>
                Take Photo
              </button>
            </div>
            <div className="sheet-gap" />
            <div className="sheet-group">
              <button type="button" className="sheet-item" onClick={closeSheet}>Cancel</button>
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
              Set as Cover
            </button>
            <div className="context-divider" />
            <button
              type="button"
              className="context-item context-item-danger"
              onClick={() => { setDeleteConfirm(contextAsset); setContextAsset(null) }}
            >
              Delete
            </button>
          </div>
        </>
      ) : null}

      {/* ── 删除确认 ── */}
      {deleteConfirm ? (
        <div className="modal-overlay" onClick={() => setDeleteConfirm(null)}>
          <div className="confirm-card" onClick={(e) => e.stopPropagation()}>
            <p className="confirm-title">Delete this photo?</p>
            <div className="confirm-actions">
              <button type="button" className="confirm-btn confirm-btn-cancel" onClick={() => setDeleteConfirm(null)}>
                Cancel
              </button>
              <button type="button" className="confirm-btn confirm-btn-delete" onClick={() => handleDeleteAsset(deleteConfirm)}>
                Delete
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* ── 图片处理流程：预览 / 裁剪 / 结果 / 错误 ── */}
      {bgRemoval ? (
        <div className={`bg-removal-overlay ${flySave ? 'is-saving' : ''}`}>
          {/* 所有状态共用同一张卡片，按参考图切换 input / loading / result / crop */}
          <div className={`bg-removal-card bg-removal-card--${bgRemoval.status}`}>
            <div className="imgproc-tool-row">
              {bgRemoval.status !== 'cropping' && bgRemoval.status !== 'loading' ? (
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
                    <img className="imgproc-tool-icon" src={iconCrop} alt="" aria-hidden="true" />
                    裁剪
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

            <div className="imgproc-stage">
              <div className={`imgproc-img-wrap ${(bgRemoval.status === 'done' || (bgRemoval.status === 'cropping' && bgRemoval.cropSource === 'done')) ? 'imgproc-img-wrap--glass' : ''}`}>
                {bgRemoval.status === 'cropping' ? (
                  <ReactCrop
                    crop={cropState}
                    onChange={(c) => setCropState(c)}
                    onComplete={(c) => setCompletedCrop(c)}
                    style={{ width: '100%' }}
                  >
                    <img
                      ref={(el) => { cropImgRef.current = el; imageProcImgRef.current = el }}
                      src={bgRemoval.dataUrl}
                      alt="Crop"
                      className="imgproc-img"
                    />
                  </ReactCrop>
                ) : bgRemoval.status === 'done' ? (
                  <img
                    ref={imageProcImgRef}
                    className="imgproc-img imgproc-img--transparent-bg"
                    src={bgRemoval.processedUrl}
                    alt="Result"
                  />
                ) : (
                  <img
                    ref={imageProcImgRef}
                    className="imgproc-img"
                    src={bgRemoval.dataUrl}
                    alt="Preview"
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
            ) : bgRemoval.status === 'done' ? (
              <div className="imgproc-footer">
                <button type="button" className="imgproc-save-btn" onClick={handleBgSave}>
                  保存为我的 {bgRemoval.letter}
                </button>
              </div>
            ) : bgRemoval.status === 'error' ? (
              <div className="imgproc-footer">
                <p className="bg-removal-label">去背景失败</p>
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
    </main>
  )
}

// 比例配置：key → { label, widthRatio, heightRatio, icon, downloadW, downloadH }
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
  // 卡片精确宽度：由 JS 根据 wrap 可用尺寸 + 比例计算，null 时 CSS 兜底
  const [cardWidth, setCardWidth] = useState(null)
  const navigate = useNavigate()
  const wrapRef = useRef(null)    // print-preview-wrap
  const previewRef = useRef(null) // print-preview-card（内容 scale 用）
  const contentRef = useRef(null)

  const currentRatio = RATIO_OPTIONS.find((r) => r.key === canvasRatio) || RATIO_OPTIONS[0]

  // Print 页挂载时把 body 背景换成暖色（防止键盘弹起时露出灰色），卸载时还原
  useEffect(() => {
    const prev = document.body.style.backgroundColor
    document.body.style.backgroundColor = '#fdf6ee'
    return () => { document.body.style.backgroundColor = prev }
  }, [])

  // 根据 wrap 容器的实际尺寸 + 当前比例，计算卡片宽度
  // 这样键盘弹起 → wrap 高度变化 → 卡片宽度跟随等比缩小
  useEffect(() => {
    const wrap = wrapRef.current
    if (!wrap) return

    const pad = 32 // wrap padding 16px × 2
    const { w: rw, h: rh } = currentRatio

    const calc = () => {
      const availW = wrap.clientWidth - pad
      const availH = wrap.clientHeight - pad
      // 先按宽度撑满，若高度超出则反过来按高度算宽度
      let w = availW
      if (w * rh / rw > availH) {
        w = availH * rw / rh
      }
      setCardWidth(Math.max(1, Math.floor(w)))
    }

    calc()

    // wrap 尺寸变化（含键盘弹起导致的高度变化）时重算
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

  // 内容溢出时等比缩小
  // 同时监听卡片（previewRef）和内容（contentRef）：
  //   - 卡片缩小（键盘弹起）→ 重算 scale
  //   - 内容扩展（图片加载完）→ 重算 scale
  useEffect(() => {
    const container = previewRef.current
    const content = contentRef.current
    if (!container || !content) return

    const recalc = () => {
      const cW = container.clientWidth
      const cH = container.clientHeight
      // transform 不影响 scrollWidth/offsetWidth，可直接读取真实展开尺寸
      const contentW = content.scrollWidth
      const contentH = content.scrollHeight
      const scaleX = contentW > cW ? cW / contentW : 1
      const scaleY = contentH > cH ? cH / contentH : 1
      setScale(Math.min(scaleX, scaleY))
    }

    recalc()

    const observer = new ResizeObserver(recalc)
    observer.observe(content)   // 内容尺寸变化（图片加载）
    observer.observe(container) // 卡片尺寸变化（键盘弹起 / 比例切换）

    return () => observer.disconnect()
  }, [collageLines, textAlign, canvasRatio])

  const hasInput = inputText.trim().length > 0

  const handleDownload = async () => {
    if (!hasInput) return

    const { downloadW: CANVAS_W, downloadH: CANVAS_H } = currentRatio

    // Step 1：以自然尺寸渲染内容（含 padding，内容已按 textAlign 排版）
    const naturalBlob = await generateCollageBlob(collageLines, textAlign)
    const naturalUrl = URL.createObjectURL(naturalBlob)

    try {
      const naturalImg = await loadImage(naturalUrl)

      // Step 2：计算缩放比例，使内容完整放入目标画布
      const fitScale = Math.min(CANVAS_W / naturalImg.width, CANVAS_H / naturalImg.height)
      const scaledW = Math.round(naturalImg.width * fitScale)
      const scaledH = Math.round(naturalImg.height * fitScale)

      // Step 3：合成目标比例白色画布，按对齐方式定位内容
      const canvas = document.createElement('canvas')
      canvas.width = CANVAS_W
      canvas.height = CANVAS_H
      const ctx = canvas.getContext('2d')

      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H)

      // 水平方向：左对齐贴左，右对齐贴右，居中居中
      let drawX
      if (textAlign === 'left') drawX = 0
      else if (textAlign === 'right') drawX = CANVAS_W - scaledW
      else drawX = Math.round((CANVAS_W - scaledW) / 2)

      // 竖直方向：始终居中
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
      {/* 顶部工具栏 */}
      <header className="print-toolbar">
        <button type="button" className="back-home-button" onClick={() => navigate('/')} aria-label="返回首页">
          <img src={iconArrowLeft} width={20} height={20} alt="" aria-hidden="true" />
        </button>

        {/* 画布比例切换 */}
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

        {/* 文字对齐切换 */}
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
          aria-label="Save"
        >
          Save
        </button>
      </header>

      {/* 预览区：正方形白色卡片，内容溢出时等比缩小 */}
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

      {/* 底部输入框 */}
      <div className="print-input-bar">
        <div className="print-input-wrap">
          <textarea
            className="print-input-textarea"
            value={inputText}
            onChange={handleTextInput}
            placeholder="Type letters (A–Z), supports multiple lines"
            rows={2}
          />
        </div>
      </div>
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
        GO PRINT!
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
