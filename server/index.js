import express from 'express'
import Anthropic from '@anthropic-ai/sdk'

const app = express()
app.use(express.json({ limit: '15mb' }))  // 抠图走 base64，默认 100kb 不够

// ── remove.bg 抠图代理 ──
const REMOVE_BG_API_KEY = process.env.REMOVE_BG_API_KEY
app.post('/api/remove-bg', async (req, res) => {
  const { imageBase64 } = req.body || {}
  if (!imageBase64) return res.status(400).json({ error: 'imageBase64 is required' })
  if (!REMOVE_BG_API_KEY) return res.status(503).json({ error: 'REMOVE_BG_API_KEY not set' })

  // 去掉可能的 data URL 前缀
  const b64 = imageBase64.replace(/^data:image\/\w+;base64,/, '')
  try {
    const form = new FormData()
    form.append('image_file_b64', b64)
    form.append('size', 'preview')   // 免费档（≤0.25MP，字母小图足够）
    form.append('type', 'auto')
    form.append('crop', 'true')      // 自动裁到主体 → 去噪点/只留主体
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
    res.set('Content-Type', 'image/png')
    res.send(buf)
  } catch (err) {
    console.error('remove.bg proxy failed:', err.message)
    res.status(502).json({ error: 'remove.bg request failed' })
  }
})

// ── Anthropic / Gemini API 配置 ──
// 通过环境变量读取（优先支持 Gemini 配置名，次优先支持 Anthropic 配置名）：
const MODEL = process.env.GEMINI_MODEL || process.env.ANTHROPIC_MODEL || 'claude-opus-4-8'
const client = new Anthropic({
  apiKey: process.env.GEMINI_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_API_KEY,
  baseURL: process.env.GOOGLE_GEMINI_BASE_URL || process.env.ANTHROPIC_BASE_URL,
})

const SYSTEM_PROMPT = [
  'You are a creative English poet. Generate a titled poem of EXACTLY 14 body lines based on the user\'s theme.',
  'FORMAT:',
  '- Line 1: A short creative TITLE for the poem (under 20 characters)',
  '- Line 2: An EMPTY line (just a blank line to separate title from body)',
  '- Lines 3-16: The 14 lines of the poem body',
  '',
  'STRICT RULES:',
  '- Use ONLY uppercase English letters A-Z and spaces',
  '- NO punctuation (no periods, commas, apostrophes, hyphens, exclamation marks, etc.)',
  '- NO numbers or special characters',
  '- Keep each line under 20 characters',
  '- Output ONLY the title + blank line + 14 lines, nothing else',
  '- Make it creative, evocative, and beautiful',
  '- The title should capture the essence of the poem',
  '- AVOID repeating the same word across lines — each line should use DIFFERENT vocabulary',
  '- Use rich, varied imagery — draw from nature, emotion, senses, and movement',
  '',
  'Example output:',
  'ETERNAL LIGHT',
  '',
  'LOVE IS BRIGHT',
  'SUN WARMS MY HEART',
  'DREAMS FLY HIGH',
  'STARS LIGHT THE WAY',
  'WIND SOFTLY BLOWS',
  'RIVERS RUN DEEP',
  'MOUNTAINS STAND TALL',
  'BIRDS SING AT DAWN',
  'FLOWERS BLOOM WIDE',
  'RAIN FALLS GENTLY',
  'HOPE NEVER FADES',
  'TIME MOVES ON',
  'SOULS FIND PEACE',
  'LIGHT FILLS ALL',
].join('\n')

// ── 内置 fallback 诗歌模板（API 不可用时使用，标题 + 空行 + 14 行） ──
const POEM_TEMPLATES = [
  {
    title: '$THEME SONG',
    lines: [
      '$THEME SHINES ABOVE', 'HEARTS GLOW WARM', 'DREAMS TAKE WING', 'STARS LIGHT OUR WAY',
      'WIND SOFTLY BLOWS', 'RIVERS RUN DEEP', 'MOUNTAINS RISE HIGH', 'BIRDS SING AT DAWN',
      'FLOWERS BLOOM WIDE', 'RAIN FALLS GENTLY', 'HOPE NEVER FADES', 'TIME MOVES ON',
      'SOULS FIND PEACE', 'LIGHT FILLS ALL',
    ],
  },
  {
    title: 'ENDLESS SKY',
    lines: [
      'BENEATH THE SKY', '$THEME LIVES ON', 'FOREVER FREE', 'GOLDEN RAYS FALL',
      'SOFT CLOUDS DRIFT', 'WAVES TOUCH SHORE', 'TREES STAND STILL', 'EARTH BREATHES DEEP',
      'FIELDS STRETCH FAR', 'FIRE BURNS LOW', 'NIGHT WRAPS CLOSE', 'DAWN WILL COME',
      'HEARTS BEAT STRONG', 'WE CARRY ON',
    ],
  },
  {
    title: 'GENTLE WINDS',
    lines: [
      'SOFT WIND BLOWS', '$THEME GROWS DEEP', 'LIGHT FINDS US', 'SHADOWS RETREAT',
      'MORNING DEW FALLS', 'PETALS UNFOLD', 'STREAMS WIND THROUGH', 'LEAVES DANCE FREE',
      'ECHOES RING OUT', 'WARMTH SPREADS WIDE', 'PATHS MERGE HERE', 'BONDS HOLD TRUE',
      'VOICES RISE UP', 'JOY FILLS THE AIR',
    ],
  },
]

function generateFallbackPoem(prompt) {
  const words = prompt
    .replace(/[^a-zA-Z\s]/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.toUpperCase())

  const theme = words.length > 0 ? words.join(' ') : 'LOVE'
  const template = POEM_TEMPLATES[Math.floor(Math.random() * POEM_TEMPLATES.length)]
  const cap = (line) => (line.length > 20 ? line.slice(0, 20).trim() : line)

  const title = cap(template.title.replace('$THEME', theme))
  const body = template.lines.map((line) => cap(line.replace('$THEME', theme)))

  // 标题 + 空行 + 14 行正文
  return [title, '', ...body].join('\n')
}

// ── 调用 Anthropic Messages API ──
async function callClaude(prompt) {
  // 注意：Opus 4.8 不接受 temperature / top_p / frequency_penalty 等采样参数，
  // 用强约束的 system 提示来控制输出即可。诗很短，不需要 thinking。
  const message = await client.messages.create({
    model: MODEL,
    max_tokens: 2048,
    system: SYSTEM_PROMPT,
    messages: [{ role: 'user', content: `Theme: ${prompt}` }],
  })

  const text = message.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n')
    .trim()
  return text || null
}

app.post('/api/generate-poem', async (req, res) => {
  const { prompt } = req.body
  if (!prompt?.trim()) {
    return res.status(400).json({ error: 'Prompt is required' })
  }

  try {
    // 优先调用 Anthropic API
    const aiPoem = await callClaude(prompt)

    if (aiPoem) {
      // 清理 AI 输出：只保留 A-Z、空格和换行，合并连续空行为单个空行
      const cleaned = aiPoem
        .replace(/[^a-zA-Z \n]/g, '')
        .split('\n')
        .map((l) => l.trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')  // 最多保留一个空行
        .trim()
      if (cleaned) {
        return res.json({ poem: cleaned, source: 'claude' })
      }
    }

    // Fallback：使用内置模板生成
    console.log('Using fallback poem generator')
    const fallbackPoem = generateFallbackPoem(prompt)
    res.json({ poem: fallbackPoem, source: 'fallback' })
  } catch (err) {
    console.error('AI generation failed, using fallback:', err.message)
    const fallbackPoem = generateFallbackPoem(prompt)
    res.json({ poem: fallbackPoem, source: 'fallback' })
  }
})

const PORT = process.env.PORT || 3001
app.listen(PORT, () => {
  console.log(`✅ AI server running on http://localhost:${PORT}`)
  console.log(`   Using Model: ${MODEL}`)
  console.log(`   Base URL: ${process.env.GOOGLE_GEMINI_BASE_URL || process.env.ANTHROPIC_BASE_URL || '(default api.anthropic.com)'}`)
  if (!process.env.GEMINI_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN && !process.env.ANTHROPIC_API_KEY) {
    console.warn('   ⚠️  未检测到 API 密钥，AI 生成会失败并回退到内置模板')
  }
})
