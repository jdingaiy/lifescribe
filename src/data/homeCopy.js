// 主页文案库
// ──────────────────────────────────────────────
// 每条记录对应主页的一组文案：主标题 / 副标题 / 底部输入框引导语。
// 进入主页时会从中随机取一组展示。
//
// ▸ 想新增一组？直接在数组末尾追加一个对象即可：
//   {
//     title: '主标题文案',
//     subtitle: '副标题文案',
//     placeholder: '底部输入框引导语',
//   }
// ▸ 删除直接移除对应对象；至少保留一组。
// ──────────────────────────────────────────────

export const HOME_COPY_GROUPS = [
  {
    title: '把今天看见的东西，拼成一句诗',
    subtitle: '你路过的生活，会自己长出字体',
    placeholder: '敲入今天的字句',
  },
  {
    title: '我是生活印诗机',
    subtitle: '我会偷看你今天遇见的纹理',
    placeholder: '输入印刷你的生活',
  },
  {
    title: '今天，城市又掉下来一些字母',
    subtitle: '我替你捡起来',
    placeholder: '把它们拼成什么呢？',
  },
]

// 兜底文案：当文案库为空时使用，避免运行时崩溃
const FALLBACK_COPY = {
  title: '我是生活印诗机',
  subtitle: '把日常字母印进诗里',
  placeholder: '输入印刷你的生活',
}

// 随机抽一组文案（同一次会话稳定，由调用方决定调用时机）
export function pickRandomHomeCopy() {
  if (!HOME_COPY_GROUPS.length) return FALLBACK_COPY
  const idx = Math.floor(Math.random() * HOME_COPY_GROUPS.length)
  return HOME_COPY_GROUPS[idx]
}
