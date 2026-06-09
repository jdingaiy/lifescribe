// Vercel Serverless Function: POST /api/remove-bg
// 代理 remove.bg 抠图，key 走 Vercel 环境变量 REMOVE_BG_API_KEY

const REMOVE_BG_API_KEY = process.env.REMOVE_BG_API_KEY

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' })
  }

  const { imageBase64 } = req.body || {}
  if (!imageBase64) return res.status(400).json({ error: 'imageBase64 is required' })
  if (!REMOVE_BG_API_KEY) return res.status(503).json({ error: 'REMOVE_BG_API_KEY not set' })

  const b64 = imageBase64.replace(/^data:image\/\w+;base64,/, '')
  try {
    const form = new FormData()
    form.append('image_file_b64', b64)
    form.append('size', 'preview')
    form.append('type', 'auto')
    form.append('crop', 'true')
    form.append('format', 'png')

    const r = await fetch('https://api.remove.bg/v1.0/removebg', {
      method: 'POST',
      headers: { 'X-Api-Key': REMOVE_BG_API_KEY },
      body: form,
    })

    if (!r.ok) {
      const errText = await r.text().catch(() => '')
      console.error(`remove.bg error ${r.status}: ${errText}`)
      return res.status(502).json({ error: `remove.bg ${r.status}` })
    }

    const buf = Buffer.from(await r.arrayBuffer())
    res.setHeader('Content-Type', 'image/png')
    res.send(buf)
  } catch (err) {
    console.error('remove.bg proxy failed:', err.message)
    res.status(502).json({ error: 'remove.bg request failed' })
  }
}

// Vercel 默认 body 解析上限较小，放宽以容纳 base64 图片
export const config = {
  api: { bodyParser: { sizeLimit: '15mb' } },
}
