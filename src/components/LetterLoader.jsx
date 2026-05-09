import { useEffect, useRef, useState } from 'react'
import { pickRandomAssetForLetter } from '../data/presetAssets'
import './LetterLoader.css'

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))

// 默认三段式节奏：A-E 慢、F-U 快、V-Z 慢，总 3s（首尾每帧约 200ms）
const DEFAULT_PHASES = [
  { count: 5, ms: 1000 },   // A-E：5 帧 × 200ms
  { count: 16, ms: 1000 },  // F-U：16 帧 × 62.5ms
  { count: 5, ms: 1000 },   // V-Z：5 帧 × 200ms（含 Z 末帧停留 200ms）
]

// 用 phases 预计算每帧"开始显示"的时间点，phases 总帧数应等于 LETTERS.length
function buildPhaseSchedule(phases) {
  const times = []
  let acc = 0
  for (const phase of phases) {
    const stepInPhase = phase.ms / phase.count
    for (let i = 0; i < phase.count; i++) {
      times.push(acc + i * stepInPhase)
    }
    acc += phase.ms
  }
  return { frameStartTimes: times, totalMs: acc }
}

/**
 * 字母 Loading 动画：A→Z 切换预设图（每个字母随机一张），节奏可分段控制
 *
 * Props:
 *   - phases: { count, ms }[]  非循环时的分段节奏表，count 总和应为 26
 *   - cycles: number    非循环时跑几轮 A→Z 后回调，默认 1（仅 cycles=1 时使用 phases）
 *   - stepMs: number    cycles>1 或 loop 时的均匀节拍（ms），默认 70
 *   - loop: boolean     是否无限循环播放，默认 false（loop 时按 stepMs 均匀切换）
 *   - onDone: () => void  非循环时跑完后的回调
 *   - size: 'sm' | 'md' | 'lg'  视觉尺寸，默认 'lg'
 *   - showCaption: boolean  是否在图下方显示当前字母，默认 true
 */
export default function LetterLoader({
  phases = DEFAULT_PHASES,
  cycles = 1,
  stepMs = 70,
  loop = false,
  onDone,
  size = 'lg',
  showCaption = true,
}) {
  // 给每个字母预先随机一张图，整个生命周期内固定（避免每帧重抽闪烁）
  const sequenceRef = useRef(null)
  if (!sequenceRef.current) {
    sequenceRef.current = LETTERS.map((letter) => ({
      letter,
      src: pickRandomAssetForLetter(letter),
    }))
  }

  // 挂载时立即预加载所有要显示的图片，避免首次解码时的卡顿
  useEffect(() => {
    sequenceRef.current.forEach(({ src }) => {
      if (src) {
        const img = new Image()
        img.decoding = 'async'
        img.src = src
      }
    })
  }, [])

  const [index, setIndex] = useState(0)
  const onDoneRef = useRef(onDone)
  useEffect(() => { onDoneRef.current = onDone }, [onDone])

  useEffect(() => {
    // 优先按 phases 节奏（仅 cycles=1 且 phases 总数等于 26）
    const phaseTotalCount = phases.reduce((sum, p) => sum + p.count, 0)
    const usePhases = !loop && cycles === 1 && phaseTotalCount === LETTERS.length

    let frameStartTimes
    let totalMs
    let totalFrames

    if (usePhases) {
      const built = buildPhaseSchedule(phases)
      frameStartTimes = built.frameStartTimes
      totalMs = built.totalMs
      totalFrames = frameStartTimes.length
    } else {
      // 兜底：均匀节拍
      const step = Math.max(20, stepMs)
      totalFrames = Math.max(1, cycles) * LETTERS.length
      frameStartTimes = new Array(totalFrames)
      for (let i = 0; i < totalFrames; i++) frameStartTimes[i] = i * step
      totalMs = step * totalFrames
    }

    const startedAt = performance.now()
    let raf = 0
    let cancelled = false
    let doneFired = false
    let lastShown = -1

    const tick = (now) => {
      if (cancelled) return
      const elapsed = now - startedAt

      if (loop) {
        const local = elapsed % totalMs
        let i = lastShown >= 0 ? lastShown : 0
        if (local < frameStartTimes[i]) i = 0
        while (i + 1 < totalFrames && frameStartTimes[i + 1] <= local) i++
        if (i !== lastShown) {
          lastShown = i
          setIndex(i % LETTERS.length)
        }
        raf = requestAnimationFrame(tick)
        return
      }

      if (elapsed >= totalMs) {
        // 跑完：停在最后一个字母（Z），并回调一次
        setIndex(LETTERS.length - 1)
        if (!doneFired) {
          doneFired = true
          onDoneRef.current?.()
        }
        return
      }

      let i = lastShown >= 0 ? lastShown : 0
      while (i + 1 < totalFrames && frameStartTimes[i + 1] <= elapsed) i++
      if (i !== lastShown) {
        lastShown = i
        setIndex(i % LETTERS.length)
      }
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => { cancelled = true; cancelAnimationFrame(raf) }
  }, [cycles, loop, stepMs, phases])

  const { letter, src } = sequenceRef.current[index] || sequenceRef.current[0]

  return (
    <div className={`letter-loader letter-loader--${size}`} role="status" aria-live="polite">
      <div className="letter-loader-frame">
        {src ? (
          <img className="letter-loader-image" src={src} alt={letter} />
        ) : (
          <span className="letter-loader-fallback">{letter}</span>
        )}
      </div>
      {showCaption ? (
        <div className="letter-loader-caption">{letter}</div>
      ) : null}
    </div>
  )
}
