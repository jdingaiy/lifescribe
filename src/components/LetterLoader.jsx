import { useEffect, useRef, useState } from 'react'
import { pickRandomAssetForLetter } from '../data/presetAssets'
import './LetterLoader.css'

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))

/**
 * 字母 Loading 动画：A→Z 快速切换预设图（每个字母随机一张）
 *
 * Props:
 *   - stepMs: number    单帧切换间隔（ms），默认 70（≈14fps，更顺滑不卡顿）
 *   - cycles: number    非循环时跑几轮 A→Z 后回调，默认 1
 *   - loop: boolean     是否无限循环播放，默认 false
 *   - onDone: () => void  非循环时跑完 cycles 轮后的回调
 *   - size: 'sm' | 'md' | 'lg'  视觉尺寸，默认 'lg'
 *   - showCaption: boolean  是否在图下方显示当前字母，默认 true
 */
export default function LetterLoader({
  stepMs = 70,
  cycles = 1,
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
    const step = Math.max(20, stepMs)
    const totalFrames = Math.max(1, cycles) * LETTERS.length
    const startedAt = performance.now()
    let raf = 0
    let cancelled = false
    let doneFired = false

    const tick = (now) => {
      if (cancelled) return
      const elapsed = now - startedAt
      const frame = Math.floor(elapsed / step)

      if (loop) {
        setIndex(frame % LETTERS.length)
        raf = requestAnimationFrame(tick)
        return
      }

      if (frame >= totalFrames) {
        // 跑完指定轮数：停在最后一个字母（Z）并回调一次
        setIndex(LETTERS.length - 1)
        if (!doneFired) {
          doneFired = true
          onDoneRef.current?.()
        }
        return
      }

      setIndex(frame % LETTERS.length)
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => { cancelled = true; cancelAnimationFrame(raf) }
  }, [cycles, loop, stepMs])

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
