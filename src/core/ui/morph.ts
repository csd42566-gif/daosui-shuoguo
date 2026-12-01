/**
 * 「共享元素展开」的纯计算部分：把路由参数解析成源矩形 + 两条交叉淡化曲线。
 *
 * 为什么把源矩形走路由参数而不是内存单例：详情页是真正的路由（可被系统返回键、
 * 通知跳转、深链直接打开），展开动画必须在页面自己 mount 时就能拿到起点，
 * 否则一旦页面被系统重建（安卓低内存回收），动画会从屏幕左上角开始。
 * 参数缺失时不播动画、按普通页面直接显示——这也是深链进入时的正确表现。
 *
 * 时间曲线（Android Container Transform 的做法）：
 * - 源内容（那一行）在前 26% 退净，避免和目标内容叠字；
 * - 22%–44% 收成一颗胶囊，胶囊上的图标 + 金额接住这一行的身份；
 * - 44%–90% 容器摊开成整屏，页面内容从 60% 起从下方 14dp 推上来；
 * - 剩下的时间只做收尾，容器已经到终点。
 */

/** 窗口坐标系里的矩形（`measureInWindow` 的返回形状）。 */
export interface MorphRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 展开动画需要的全部起点信息：几何 + 那一行长什么样。 */
export interface MorphSource extends MorphRect {
  icon: string;
  tint: string;
  ink: string;
  rowTitle: string;
  amountText: string;
  amountColor: string;
}

/** 展开时长（ms）；比页面滑入稍快，太长会读作「卡了一下」。 */
export const MORPH_DURATION = 360;
/** 收回时长（ms）；收回要更利落，用户已经在等结果了。 */
export const MORPH_EXIT_DURATION = 240;
/** 源内容淡出的终点进度。 */
export const MORPH_ROW_FADE_END = 0.26;
/** 目标内容淡入的起点与终点进度；起点必须在胶囊之后，否则胶囊里会透出页面文字。 */
export const MORPH_BODY_FADE_START = 0.62;
export const MORPH_BODY_FADE_END = 0.92;
/**
 * 进入面的位移量（dp）：纯透明度交叉会读成「两层图叠了一下」，
 * 让内容从下方 14dp 推上来才有纵深。
 *
 * 这里刻意**不用 scale**：整页文字缩放会在一帧帧重采样里发糊，
 * 14dp 位移在同样时长里几乎看不出代价，但「推上来」的观感更干净。
 */
export const MORPH_BODY_RISE = 14;
/** 离开面淡出时同时缩到 0.94，读作「被收进那颗胶囊」。 */
export const MORPH_ROW_SCALE_TO = 0.94;

/**
 * 胶囊期的「主角层」：那一行的图标 + 金额在胶囊摊开时放大到页面尺度，
 * 页面内容再从它背后浮上来。
 *
 * 为什么需要它：胶囊之后、页面内容之前有一段「只有一个空圆角矩形在长大」的窗口，
 * 大脑读作「白闪一下」。用金额把这段窗口填满，膨胀过程才有内容可看。
 */
export const MORPH_HERO_FADE_IN_START = 0.46;
export const MORPH_HERO_FADE_IN_END = 0.58;
export const MORPH_HERO_FADE_OUT_START = 0.66;
export const MORPH_HERO_FADE_OUT_END = 0.86;

/**
 * 胶囊键帧：容器在 `MORPH_PILL_AT` 时收成一颗胶囊，再膨胀到目标。
 *
 * 为什么要有这一帧：直线插值读起来是「一块矩形被放大」；先「收成一颗」再摊开，
 * 才有液体的张力。
 *
 * 为什么胶囊要停在**被点击那一行自己的位置**（`anchorY`）而不是窗口正中：
 * 停在正中意味着容器在缩小的同时还要往屏幕中间平移三百多像素，眼睛读到的是
 * 「卡片飞走了」而不是「这一行自己缩起来了」。锚在行心，缩与胀都发生在原地。
 *
 * 取值：宽度 72dp 能装下一个图标；高度 40dp 配半高圆角正好是药丸。
 * `MORPH_PILL_AT` 略早于中点，让「缩」比「胀」快一点。
 */
export const MORPH_PILL_AT = 0.44;
export const MORPH_PILL_WIDTH = 72;
export const MORPH_PILL_HEIGHT = 40;

/** 胶囊层自己的不透明度四段：淡入 → 保持 → 淡出。 */
export const MORPH_PILL_FADE_IN_START = 0.22;
export const MORPH_PILL_FADE_IN_END = 0.38;
export const MORPH_PILL_FADE_OUT_START = 0.5;
export const MORPH_PILL_FADE_OUT_END = 0.62;

/**
 * 胶囊在窗口里的矩形。
 *
 * `anchorY` 是胶囊中心的纵坐标，传「那一行的中心」就原地收起、原地摊开；
 * 不传则垂直居中（默认值只为保持旧调用可用）。纵向会被夹进窗口，
 * 所以点最上面或最下面一行时胶囊贴边而不是跑出屏幕。
 */
export function morphPillBox(windowWidth: number, windowHeight: number, anchorY?: number): MorphRect {
  const w = Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 0;
  const h = Number.isFinite(windowHeight) && windowHeight > 0 ? windowHeight : 0;
  const width = Math.min(MORPH_PILL_WIDTH, w);
  const height = Math.min(MORPH_PILL_HEIGHT, h);
  const center = Number.isFinite(anchorY as number) ? (anchorY as number) : h / 2;
  const y = Math.min(Math.max(center - height / 2, 0), Math.max(h - height, 0));
  return { x: (w - width) / 2, y, width, height };
}

/** 胶囊态圆角：取半高，此时矩形在视觉上就是一颗药丸。 */
export function morphPillRadius(): number {
  return MORPH_PILL_HEIGHT / 2;
}

/** 胶囊层的不透明度：按四个界点做梯形，界点见上方常量。 */
export function morphPillOpacity(progress: number): number {
  const p = clamp01(progress);
  if (p <= MORPH_PILL_FADE_IN_START) return 0;
  if (p < MORPH_PILL_FADE_IN_END) {
    return (p - MORPH_PILL_FADE_IN_START) / (MORPH_PILL_FADE_IN_END - MORPH_PILL_FADE_IN_START);
  }
  if (p <= MORPH_PILL_FADE_OUT_START) return 1;
  if (p < MORPH_PILL_FADE_OUT_END) {
    return 1 - (p - MORPH_PILL_FADE_OUT_START) / (MORPH_PILL_FADE_OUT_END - MORPH_PILL_FADE_OUT_START);
  }
  return 0;
}

/** 胶囊期主角层（图标 + 金额）的不透明度：梯形，界点见上方常量。 */
export function morphHeroOpacity(progress: number): number {
  const p = clamp01(progress);
  if (p <= MORPH_HERO_FADE_IN_START) return 0;
  if (p < MORPH_HERO_FADE_IN_END) {
    return (p - MORPH_HERO_FADE_IN_START) / (MORPH_HERO_FADE_IN_END - MORPH_HERO_FADE_IN_START);
  }
  if (p <= MORPH_HERO_FADE_OUT_START) return 1;
  if (p < MORPH_HERO_FADE_OUT_END) {
    return 1 - (p - MORPH_HERO_FADE_OUT_START) / (MORPH_HERO_FADE_OUT_END - MORPH_HERO_FADE_OUT_START);
  }
  return 0;
}

/**
 * 三段插值的关键帧（起点 → 胶囊 → 终点）。
 * `Animated.interpolate` 只接受 `inputRange` / `outputRange` 两个数组，
 * 这里集中生成，避免在组件里手写三份容易写错的字面量。
 */
export function morphKeys(
  from: number,
  pill: number,
  to: number,
): { inputRange: number[]; outputRange: number[] } {
  return { inputRange: [0, MORPH_PILL_AT, 1], outputRange: [from, pill, to] };
}

export const MORPH_PARAM_KEYS = [
  'morphX',
  'morphY',
  'morphW',
  'morphH',
  'morphIcon',
  'morphTint',
  'morphInk',
  'morphRowTitle',
  'morphAmountText',
  'morphAmountColor',
] as const;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/** 那一行的不透明度：0 → 1 起满，到 `MORPH_ROW_FADE_END` 归零，之后保持 0。 */
export function morphRowOpacity(progress: number): number {
  const p = clamp01(progress);
  if (p >= MORPH_ROW_FADE_END) return 0;
  return 1 - p / MORPH_ROW_FADE_END;
}

/** 详情页内容的不透明度：`START` 之前为 0，到 `END` 满，之后保持 1。 */
export function morphBodyOpacity(progress: number): number {
  const p = clamp01(progress);
  if (p <= MORPH_BODY_FADE_START) return 0;
  if (p >= MORPH_BODY_FADE_END) return 1;
  return (p - MORPH_BODY_FADE_START) / (MORPH_BODY_FADE_END - MORPH_BODY_FADE_START);
}

/** 展开终点：整屏（窗口坐标原点 + 窗口尺寸）。 */
export function morphTargetRect(windowWidth: number, windowHeight: number): MorphRect {
  const width = Number.isFinite(windowWidth) && windowWidth > 0 ? windowWidth : 0;
  const height = Number.isFinite(windowHeight) && windowHeight > 0 ? windowHeight : 0;
  return { x: 0, y: 0, width, height };
}

/**
 * 反向：把起点打包成路由参数。
 *
 * 列表面与详情页共用同一份键名，所以「打包 → 解析」必须能原样往返
 * （`morph.test.ts` 里有往返用例守着，改键名会立刻红）。
 */
export function buildMorphParams(source: MorphSource): Record<string, string> {
  return {
    morphX: String(source.x),
    morphY: String(source.y),
    morphW: String(source.width),
    morphH: String(source.height),
    morphIcon: source.icon,
    morphTint: source.tint,
    morphInk: source.ink,
    morphRowTitle: source.rowTitle,
    morphAmountText: source.amountText,
    morphAmountColor: source.amountColor,
  };
}

type RawParams = Record<string, string | string[] | undefined>;

function readParam(params: RawParams, key: string): string {
  const raw = params[key];
  if (Array.isArray(raw)) return raw[0] ?? '';
  return raw ?? '';
}

function readNumber(params: RawParams, key: string): number {
  const text = readParam(params, key);
  if (text === '') return Number.NaN;
  return Number(text);
}

/**
 * 从路由参数解析展开起点。
 *
 * 返回 null 的情形（都要退化成普通页面，不能播错位置的动画）：
 * - 没有 `morphX`…`morphH` 四个几何参数（深链、从搜索页直接进）；
 * - 数字解析失败或不是有限值；
 * - 宽或高 ≤ 0（行被折叠、布局还没量到）。
 */
export function parseMorphSource(params: RawParams): MorphSource | null {
  const x = readNumber(params, 'morphX');
  const y = readNumber(params, 'morphY');
  const width = readNumber(params, 'morphW');
  const height = readNumber(params, 'morphH');
  if (![x, y, width, height].every((v) => Number.isFinite(v))) return null;
  if (width <= 0 || height <= 0) return null;
  return {
    x,
    y,
    width,
    height,
    icon: readParam(params, 'morphIcon'),
    tint: readParam(params, 'morphTint') || 'transparent',
    ink: readParam(params, 'morphInk') || '#FFFFFF',
    rowTitle: readParam(params, 'morphRowTitle'),
    amountText: readParam(params, 'morphAmountText'),
    amountColor: readParam(params, 'morphAmountColor') || '#FFFFFF',
  };
}
