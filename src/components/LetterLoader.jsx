import { useEffect, useRef, useState } from 'react'
import { pickRandomAssetForLetter } from '../data/presetAssets'
import './LetterLoader.css'

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))

// 节奏曲线：先慢 → 中间快 → 末尾慢（让人能看清 A 出发与 Z 收尾）
function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

/**
 * 字母 Loading 动画：A→Z 切换预设图（每个字母随机一张），节奏先慢后快再慢
 *
 * Props:
 *   - totalDuration: number  非循环时一轮总时长（ms），默认 2400
 *   - cycles: number    非循环时跑几轮 A→Z 后回调，默认 1
 *   - stepMs: number    无 totalDuration 时的均匀节拍兜底（ms），默认 70
 *   - loop: boolean     是否无限循环播放，默认 false
 *   - onDone: () => void  非循环时跑完 cycles 轮后的回调
 *   - size: 'sm' | 'md' | 'lg'  视觉尺寸，默认 'lg'
 *   - showCaption: boolean  是否在图下方显示当前字母，默认 true
 */
export default function LetterLoader({
  totalDuration = 2400,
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
    const totalFrames = Math.max(1, cycles) * LETTERS.length
    // 预计算每帧开始显示的时间（ease-in-out 节奏：首尾慢，中间快）
    const totalMs = loop ? Math.max(20, stepMs) * totalFrames : Math.max(400, totalDuration)
    const frameStartTimes = new Array(totalFrames)
    for (let i = 0; i < totalFrames; i++) {
      const t = i / totalFrames
      frameStartTimes[i] = easeInOutCubic(t) * totalMs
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
        // 循环：按 elapsed 在 totalMs 取模后查找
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

      // 找到当前应显示的最大 i 使 frameStartTimes[i] <= elapsed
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
  }, [cycles, loop, stepMs, totalDuration])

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
