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

  // ── 以下为补充的 15 组预设（title ≤ 12 / subtitle ≤ 26 / placeholder ≤ 20）──
  {
    title: '把生活打成一首诗 ✏️',
    subtitle: '今天的街、风和你，都值得一行字',
    placeholder: '今天想印下什么？',
  },
  {
    title: '今日字母收集中',
    subtitle: '把零散的瞬间拼成一句完整的话',
    placeholder: '从 A 开始，慢慢来',
  },
  {
    title: '一首属于今天的诗 🌤️',
    subtitle: '把天气、心情和遇见的人都收进来',
    placeholder: '试试把今天写下来',
  },
  {
    title: '我替你捡字回家',
    subtitle: '城市掉下的字母，会拼成谁的故事',
    placeholder: '想拼成怎样的句子？',
  },
  {
    title: '生活在偷偷写字 ✨',
    subtitle: '你路过的招牌、餐桌、地铁口都在说话',
    placeholder: '听到了什么字？',
  },
  {
    title: '把日常翻译成诗',
    subtitle: '看见的、听见的、想到的，都能成行',
    placeholder: '今天的灵感是？',
  },
  {
    title: '今天的 26 个字母 🔤',
    subtitle: '从 A 到 Z，每个都来自你的此刻',
    placeholder: '从哪个字母开始？',
  },
  {
    title: '诗意正在加载 …',
    subtitle: '把今天看见的细节都印进去',
    placeholder: '写下此刻在想的事',
  },
  {
    title: '字母也想被偏爱',
    subtitle: '让一段平常的日子，被认真地命名',
    placeholder: '为今天起一个名字',
  },
  {
    title: '写一行只属于今天的话',
    subtitle: '它会和明天的字一起，长成你的诗集',
    placeholder: '今天最想说的一句',
  },
  {
    title: '🌿 生活字典更新了',
    subtitle: '加上你今天的新词、新颜色和新天气',
    placeholder: '想新增哪个词？',
  },
  {
    title: '把瞬间装进字母里',
    subtitle: '街灯、窗台、路过的猫，都是字母的形状',
    placeholder: '今天遇见了什么？',
  },
  {
    title: '今日打捞 🐟',
    subtitle: '把今天漂浮的字、声音和光，捞起来',
    placeholder: '捞到了什么字？',
  },
  {
    title: '一字一日，一日一诗',
    subtitle: '每天一个字母，慢慢攒一本生活手帐',
    placeholder: '今天的关键字是？',
  },
  {
    title: '你写一句，我装订 📖',
    subtitle: '日常的零碎，正在被装订成一本小书',
    placeholder: '想写下哪句话？',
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
