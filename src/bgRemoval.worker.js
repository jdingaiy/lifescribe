import { removeBackground } from '@imgly/background-removal'

// 安卓侧常见失败：WebGPU 探测崩 / WASM threads 不可用 / 模型 OOM；
// 这里把进度与详细错误（含 stack）透传给主线程，便于诊断与展示。
self.onmessage = async (event) => {
  const { blob, config } = event.data || {}

  try {
    const resultBlob = await removeBackground(blob, {
      ...config,
      progress: (key, current, total) => {
        self.postMessage({ type: 'progress', key, current, total })
      },
    })
    self.postMessage({ type: 'result', ok: true, blob: resultBlob })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const stack = error instanceof Error ? error.stack : undefined
    console.error('[bg-removal worker] failed:', error)
    self.postMessage({ type: 'result', ok: false, error: message, stack })
  }
}
