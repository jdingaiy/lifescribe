// 去背景服务接口（业务层只看到这一个文件）
//
// 契约：
//   removeBackgroundService.run(blob, { onProgress?, signal? }) → Promise<Blob>
//   - blob: 输入图片
//   - onProgress(key, current, total)：进度回调（可选，仅诊断用）
//   - signal: AbortSignal，触发时立即取消并以 AbortError reject
//   - 返回值：已去背景且自动 trim 透明边的 PNG blob
//
// 实现切换：
//   - Web（默认）：./removeBackgroundService.web.js（Worker + @imgly/background-removal）
//   - Capacitor / Tauri 打包后可在此处加 runtime 探测，切换到 native 实现
//     例：if (window.Capacitor?.isNativePlatform()) impl = removeBackgroundNative

import { removeBackgroundWeb } from './removeBackgroundService.web'

// 当前本地实现：Web worker（仅作云端不可用时的回退）
const impl = removeBackgroundWeb

export const removeBackgroundService = {
  async run(blob, options = {}) {
    if (options.signal?.aborted) throw makeAbortError()

    // 1) 优先云端 remove.bg（一秒级、线上也可用）。成功结果已 crop，无需再 trim。
    try {
      const cloud = await runCloud(blob, options)
      if (cloud) return cloud
    } catch (err) {
      if (isAbortError(err)) throw err // 用户主动取消，不回退
      console.warn('[remove-bg] 云端失败，回退本地模型:', err?.message)
    }

    // 2) 回退本地 worker（无 key / 离线 / remove.bg 出错时）
    const raw = await impl(blob, options)
    if (options.signal?.aborted) throw makeAbortError()
    return await autoCropTransparent(raw)
  },
}

// ── 云端抠图：缩图 → base64 → 服务端代理 remove.bg ──
async function runCloud(blob, { signal } = {}) {
  const imageBase64 = await blobToDownscaledDataURL(blob, 1024)
  const resp = await fetch('/api/remove-bg', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ imageBase64 }),
    signal,
  })
  if (!resp.ok) throw new Error(`remove-bg HTTP ${resp.status}`)
  const out = await resp.blob()
  if (!out || out.size === 0) throw new Error('empty cutout')
  return out
}

// 上传前等比缩到最长边 maxEdge，并转 JPEG dataURL，减小上传体积、提速
async function blobToDownscaledDataURL(blob, maxEdge) {
  const url = URL.createObjectURL(blob)
  try {
    const img = await loadImage(url)
    const w = img.naturalWidth || img.width
    const h = img.naturalHeight || img.height
    const ratio = Math.min(1, maxEdge / Math.max(w, h))
    const cw = Math.max(1, Math.round(w * ratio))
    const ch = Math.max(1, Math.round(h * ratio))
    const canvas = document.createElement('canvas')
    canvas.width = cw
    canvas.height = ch
    canvas.getContext('2d').drawImage(img, 0, 0, cw, ch)
    return canvas.toDataURL('image/jpeg', 0.9)
  } finally {
    URL.revokeObjectURL(url)
  }
}

// 是否为 abort 触发的错误（业务层可用它判断是否要展示错误信息）
export function isAbortError(err) {
  return !!err && (err.name === 'AbortError' || err.code === 20)
}

// ── 内部：去背景结果的统一后处理 ────────────────────────────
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

function makeAbortError() {
  if (typeof DOMException === 'function') return new DOMException('Aborted', 'AbortError')
  const err = new Error('Aborted')
  err.name = 'AbortError'
  return err
}
