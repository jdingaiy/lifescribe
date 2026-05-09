// Web 实现：Worker 中跑 @imgly/background-removal
// 与原生实现的契约：
//   removeBackgroundWeb(blob, { onProgress?, signal? }) → Promise<Blob>
//   - onProgress(key, current, total)：透传进度，仅诊断用，不阻塞
//   - signal: AbortSignal，触发时立即 terminate worker 并以 AbortError reject
//   - 返回值：去背景后的 PNG blob（未 trim 透明边，由入口统一处理）

export function removeBackgroundWeb(blob, { onProgress, signal } = {}) {
  if (signal?.aborted) {
    return Promise.reject(makeAbortError())
  }

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('../bgRemoval.worker.js', import.meta.url), { type: 'module' })

    let settled = false
    const cleanup = () => {
      if (settled) return
      settled = true
      worker.terminate()
      signal?.removeEventListener('abort', onAbort)
    }
    const onAbort = () => {
      cleanup()
      reject(makeAbortError())
    }
    signal?.addEventListener('abort', onAbort)

    worker.onmessage = (event) => {
      const data = event.data || {}
      // 进度消息只用于诊断，不阻塞流程
      if (data.type === 'progress') {
        if (typeof onProgress === 'function') onProgress(data.key, data.current, data.total)
        return
      }
      // 兼容旧消息格式 + 新的 type:'result' 格式
      const { ok, blob: outputBlob, error, stack } = data
      if (ok) {
        cleanup()
        resolve(outputBlob)
      } else {
        cleanup()
        const err = new Error(error || 'Background removal failed')
        if (stack) err.stack = stack
        reject(err)
      }
    }
    worker.onerror = (e) => {
      // worker 自身解析/加载错误（脚本错、import 失败等）
      cleanup()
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
}

function makeAbortError() {
  // DOMException AbortError 在浏览器原生 fetch 风格 abort 中通用
  if (typeof DOMException === 'function') {
    return new DOMException('Aborted', 'AbortError')
  }
  const err = new Error('Aborted')
  err.name = 'AbortError'
  return err
}
