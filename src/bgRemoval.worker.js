import { removeBackground } from '@imgly/background-removal'

self.onmessage = async (event) => {
  const { blob, config } = event.data || {}

  try {
    const resultBlob = await removeBackground(blob, config)
    self.postMessage({ ok: true, blob: resultBlob })
  } catch (error) {
    self.postMessage({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}
