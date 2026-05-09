import { useEffect, useRef, useState } from 'react'
import { pickRandomAssetForLetter } from '../data/presetAssets'
import './LetterLoader.css'

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))

/**
 * 字母 Loading 动画：A→Z 快速切换预设图（每个字母随机一张）
 *
 * Props:
 *   - duration: number  一轮（A→Z）的总时长，默认 3000ms
 *   - loop: boolean     是否循环播放，默认 false
 *   - onDone: () => void  非循环时一轮结束的回调
 *   - size: 'sm' | 'md' | 'lg'  视觉尺寸，默认 'lg'
 *   - showCaption: boolean  是否在图下方显示当前字母，默认 true
 */
export default function LetterLoader({
  duration = 3000,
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

  const [index, setIndex] = useState(0)
  const onDoneRef = useRef(onDone)
  useEffect(() => { onDoneRef.current = onDone }, [onDone])

  useEffect(() => {
    const stepMs = Math.max(20, duration / LETTERS.length)
    const startedAt = performance.now()
    let raf = 0
    let cancelled = false
    let doneFired = false

    const tick = (now) => {
      if (cancelled) return
      const elapsed = now - startedAt

      if (loop) {
        // 循环：按节拍取模
        setIndex(Math.floor(elapsed / stepMs) % LETTERS.length)
        raf = requestAnimationFrame(tick)
        return
      }

      if (elapsed >= duration) {
        // 单次：停在 Z 并回调一次
        setIndex(LETTERS.length - 1)
        if (!doneFired) {
          doneFired = true
          onDoneRef.current?.()
        }
        return
      }

      setIndex(Math.floor(elapsed / stepMs))
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => { cancelled = true; cancelAnimationFrame(raf) }
  }, [duration, loop])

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
