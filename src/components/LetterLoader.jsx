import { useEffect, useRef, useState } from 'react'
import { pickRandomAssetForLetter } from '../data/presetAssets'
import './LetterLoader.css'

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))

// 平滑曲线（smoothstep）：连续 ease-in-out，首尾缓、中间快，过渡无突变更有弹性
function smoothstep(t) {
  return t * t * (3 - 2 * t)
}

// 二分求 ease 单调函数的反函数：给定 y ∈ [0,1] 求 t ∈ [0,1] 使 fn(t) = y
function inverseMonotone(fn, y, iterations = 32) {
  let lo = 0
  let hi = 1
  for (let k = 0; k < iterations; k++) {
    const mid = (lo + hi) / 2
    if (fn(mid) < y) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

// 用 ease 曲线构建一轮 A→Z 的 26 帧时间表
function buildEaseSchedule(easeFn, totalMs) {
  const N = LETTERS.length
  const times = new Array(N)
  for (let i = 0; i < N; i++) {
    const y = i / N
    times[i] = inverseMonotone(easeFn, y) * totalMs
  }
  return { frameStartTimes: times, totalMs }
}

/**
 * 字母 Loading 动画：A→Z 切换预设图（每个字母随机一张）
 * 节奏走平滑曲线（smoothstep），首尾缓、中间快、过渡丝滑无突变
 *
 * Props:
 *   - totalDuration: number  非循环且 cycles=1 时的总时长（ms），默认 3000
 *   - easing: (t:number)=>number  缓动函数 [0,1]→[0,1] 单调递增，默认 smoothstep
 *   - cycles: number    非循环时跑几轮 A→Z 后回调，默认 1（仅 cycles=1 时使用 easing）
 *   - stepMs: number    cycles>1 或 loop 时的均匀节拍（ms），默认 70
 *   - loop: boolean     是否无限循环播放，默认 false
 *   - onDone: () => void  非循环时跑完后的回调
 *   - size: 'sm' | 'md' | 'lg'  视觉尺寸，默认 'lg'
 *   - showCaption: boolean  是否在图下方显示当前字母，默认 true
 */
export default function LetterLoader({
  totalDuration = 3000,
  easing = smoothstep,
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
    // 默认（cycles=1 且非循环）走平滑曲线节奏
    const useEase = !loop && cycles === 1

    let frameStartTimes
    let totalMs
    let totalFrames

    if (useEase) {
      const built = buildEaseSchedule(easing, Math.max(400, totalDuration))
      frameStartTimes = built.frameStartTimes
      totalMs = built.totalMs
      totalFrames = frameStartTimes.length
    } else {
      // 兜底：均匀节拍（多轮或无限循环）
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
  }, [cycles, loop, stepMs, totalDuration, easing])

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
