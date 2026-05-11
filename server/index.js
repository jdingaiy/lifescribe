import express from 'express'

const app = express()
app.use(express.json())

// ── Groq API 配置 ──
const GROQ_API_URL =
  process.env.GROQ_API_URL || 'https://api.groq.com/openai/v1/chat/completions'
const GROQ_API_KEY =
  process.env.GROQ_API_KEY || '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'
const GROQ_MODEL = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile'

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

// ── 调用 Groq API（OpenAI 兼容格式） ──
async function callGroq(prompt) {
  const response = await fetch(GROQ_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${GROQ_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: `Theme: ${prompt}` },
      ],
      max_tokens: 500,
      temperature: 0.95,
      frequency_penalty: 0.7,
      presence_penalty: 0.6,
    }),
  })

  if (!response.ok) {
    const errBody = await response.text().catch(() => '')
    console.error(`Groq API error ${response.status}: ${errBody}`)
    return null
  }

  const data = await response.json()
  const text = data.choices?.[0]?.message?.content?.trim()
  return text || null
}

app.post('/api/generate-poem', async (req, res) => {
  const { prompt } = req.body
  if (!prompt?.trim()) {
    return res.status(400).json({ error: 'Prompt is required' })
  }

  try {
    // 优先调用 Groq API
    const aiPoem = await callGroq(prompt)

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
        return res.json({ poem: cleaned, source: 'groq' })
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
  console.log(`   Using Groq model: ${GROQ_MODEL}`)
})
