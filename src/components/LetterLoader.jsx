import { useEffect, useRef, useState } from 'react'
import { pickRandomAssetForLetter } from '../data/presetAssets'
import './LetterLoader.css'

const LETTERS = Array.from({ length: 26 }, (_, i) => String.fromCharCode(65 + i))

/**
 * 字母 Loading 动画：A→Z 快速切换预设图（每个字母随机一张）
 *
 * Props:
 *   - duration: number  非循环时的总时长（ms），默认 3000
 *   - stepMs: number    单帧切换间隔（ms），默认 70（≈14fps，更顺滑不卡顿）
 *   - loop: boolean     是否循环播放，默认 false
 *   - onDone: () => void  非循环时总时长到达后的回调
 *   - size: 'sm' | 'md' | 'card' | 'lg'  视觉尺寸，默认 'lg'
 *   - showCaption: boolean  是否在图下方显示当前字母，默认 true
 */
export default function LetterLoader({
  duration = 3000,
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
    const step = Math.max(20, stepMs)
    const startedAt = performance.now()
    let raf = 0
    let cancelled = false
    let doneFired = false

    const tick = (now) => {
      if (cancelled) return
      const elapsed = now - startedAt

      if (loop) {
        setIndex(Math.floor(elapsed / step) % LETTERS.length)
        raf = requestAnimationFrame(tick)
        return
      }

      if (elapsed >= duration) {
        // 总时长到达：停在最后出现的字母位置并回调一次
        setIndex(Math.floor((duration - 1) / step) % LETTERS.length)
        if (!doneFired) {
          doneFired = true
          onDoneRef.current?.()
        }
        return
      }

      setIndex(Math.floor(elapsed / step) % LETTERS.length)
      raf = requestAnimationFrame(tick)
    }

    raf = requestAnimationFrame(tick)
    return () => { cancelled = true; cancelAnimationFrame(raf) }
  }, [duration, loop, stepMs])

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
