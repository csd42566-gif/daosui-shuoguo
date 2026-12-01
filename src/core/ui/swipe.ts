/**
 * 滑动删除的几何与吸附判定（纯函数，零 RN 依赖）。
 *
 * 交互口径（与 UI 层的一一对应）：
 * - 向左拖 = 露出右侧删除区，`offset` 是行的 `translateX`，取值 [-actionWidth, 0]。
 * - 拖过删除区宽度的 40% 松手 → 吸附展开；否则回弹关闭。
 * - 继续往左拖过 actionWidth 也不再前进，只按橡皮筋公式多挪一点点，回弹给出「到头了」的手感。
 * - 向右拖（offset > 0）只允许很小的橡皮筋，避免行被甩出屏幕左边。
 *
 * 为什么阈值按「删除区宽度」而不是「行宽」算：行宽 380dp 时 40% 是 152dp，
 * 已经超过那颗 96dp 的按钮本身，用户会先看到按钮完全露出再滑一段才有反应。
 * 按按钮宽度算，40% = 38.4dp（约整行宽的 10%），是「手指刚把按钮揭开一点」的位置。
 */

/** 露出的删除区宽度（dp）。 */
export const SWIPE_ACTION_WIDTH = 96;
/** 松手时的吸附阈值：删除区宽度的 40%。 */
export const SWIPE_REVEAL_RATIO = 0.4;
/** 越界阻尼系数，与底部面板同一套手感。 */
export const SWIPE_RUBBER_COEFFICIENT = 0.55;
/** 向左甩过这个速度（dp/s）不管拖了多远都展开。 */
export const SWIPE_OPEN_VELOCITY = 700;
/** 向右甩过这个速度直接关闭。 */
export const SWIPE_CLOSE_VELOCITY = 500;
/** 向右拖的最大橡皮筋位移（dp）。 */
export const SWIPE_RIGHT_RUBBER = 24;

/**
 * 展开态弹簧：damping 26 / stiffness 320 / mass 0.9 → ω≈18.9、ζ≈0.77。
 * ζ 在 0.7~0.8 之间会有一次很轻的回坐，正好表现「按钮被吸住」。
 */
export const SWIPE_OPEN_SPRING = { damping: 26, stiffness: 320, mass: 0.9 } as const;
/**
 * 关闭态弹簧：damping 30 / stiffness 380 / mass 0.8 → ζ≈0.86，几乎不过冲。
 * 取消/回弹要利落，不能像展开那样还晃一下。
 */
export const SWIPE_CLOSE_SPRING = { damping: 30, stiffness: 380, mass: 0.8 } as const;

export interface SwipeSpring {
  damping: number;
  stiffness: number;
  mass: number;
}

export type SwipeRelease = { kind: 'open' | 'closed'; offset: number };

/** 完全展开时的偏移量（负值，向左）。 */
export function swipeOpenOffset(actionWidth: number = SWIPE_ACTION_WIDTH): number {
  const w = Number.isFinite(actionWidth) && actionWidth > 0 ? actionWidth : 0;
  // 宽度为 0 时返回 +0，避免 -0 在断言与算术里制造歧义。
  return w === 0 ? 0 : -w;
}

/** 松手吸附阈值（正数，表示已露出的宽度）。 */
export function swipeRevealThreshold(
  actionWidth: number = SWIPE_ACTION_WIDTH,
  revealRatio: number = SWIPE_REVEAL_RATIO,
): number {
  const w = Number.isFinite(actionWidth) && actionWidth > 0 ? actionWidth : 0;
  const r = Number.isFinite(revealRatio) && revealRatio > 0 ? revealRatio : 0;
  return w * r;
}

/**
 * 跟手位移：`dx` 是本次手势的累计位移（向左为负）。
 * 返回行的 translateX：正常区间线性跟随，越界按 `d * (1 - 1/(d*c/dim + 1))` 收敛。
 */
export function swipeDrag(
  dx: number,
  actionWidth: number = SWIPE_ACTION_WIDTH,
  coefficient: number = SWIPE_RUBBER_COEFFICIENT,
): number {
  if (!Number.isFinite(dx)) return 0;
  const w = Number.isFinite(actionWidth) && actionWidth > 0 ? actionWidth : 0;
  const c = Number.isFinite(coefficient) && coefficient > 0 ? coefficient : SWIPE_RUBBER_COEFFICIENT;

  if (dx >= 0) {
    // 向右：只给一个很小的阻尼位移，读起来是「拉到头了」而不是「能一直拉」。
    return SWIPE_RIGHT_RUBBER * (1 - 1 / ((dx * c) / SWIPE_RIGHT_RUBBER + 1));
  }
  const revealed = -dx;
  if (revealed <= w) return -revealed;
  const over = revealed - w;
  const damped = w * 0.5 * (1 - 1 / ((over * c) / (w * 0.5) + 1));
  return -(w + damped);
}

/** 展开进度 0..1，UI 可拿它做按钮的淡入/缩放。 */
export function swipeProgress(
  offset: number,
  actionWidth: number = SWIPE_ACTION_WIDTH,
): number {
  const w = Number.isFinite(actionWidth) && actionWidth > 0 ? actionWidth : 0;
  if (w === 0 || !Number.isFinite(offset)) return 0;
  const revealed = -offset;
  if (revealed <= 0) return 0;
  if (revealed >= w) return 1;
  return revealed / w;
}

/**
 * 松手判定：先看速度（甩动），再看距离（拖过阈值）。
 * `velocityX` 为负表示向左甩（展开方向）。
 */
export function resolveSwipeRelease(
  offset: number,
  velocityX: number,
  actionWidth: number = SWIPE_ACTION_WIDTH,
  revealRatio: number = SWIPE_REVEAL_RATIO,
): SwipeRelease {
  const openOffset = swipeOpenOffset(actionWidth);
  const threshold = swipeRevealThreshold(actionWidth, revealRatio);
  if (!Number.isFinite(offset)) return { kind: 'closed', offset: 0 };
  const v = Number.isFinite(velocityX) ? velocityX : 0;

  if (v <= -SWIPE_OPEN_VELOCITY) return { kind: 'open', offset: openOffset };
  if (v >= SWIPE_CLOSE_VELOCITY) return { kind: 'closed', offset: 0 };

  const revealed = -offset;
  return revealed >= threshold && threshold > 0
    ? { kind: 'open', offset: openOffset }
    : { kind: 'closed', offset: 0 };
}

/** 取对应的弹簧参数，供 UI 直接喂给 `withSpring`。 */
export function swipeSpringFor(target: 'open' | 'closed'): SwipeSpring {
  return target === 'open' ? SWIPE_OPEN_SPRING : SWIPE_CLOSE_SPRING;
}
