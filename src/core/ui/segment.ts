/**
 * 分段控件「拉伸指示器」的口径（纯函数，零 RN 依赖）。
 *
 * 参考：Principle Repo 的 `Stretching Pagination`——指示器在两点之间移动时先横向拉长、
 * 到达后收回目标宽度，读者能看出「同一个物体滑过去了」，而不是两个方块交替亮起。
 *
 * 本文件只放 JS 侧算一次的几何量。判定「在哪个 0..1 区间取峰值」的常量
 * `SEGMENT_PEAK_AT` 不能进 worklet（跨模块引用在 release 包里会变成 undefined，
 * 本项目已因此崩过三次），worklet 里用同样的字面量 0.42。
 */

/** 中途额外多拉出的宽度（dp）。太小看不出来，超过 16 会像被拉扯的橡皮。 */
export const SEGMENT_STRETCH = 10;

/** 指示器移动 + 拉伸的总时长（ms）。 */
export const SEGMENT_DURATION = 240;

/** 拉伸峰值出现在进度的哪个位置。0.42 让「拉长」落在前半程，收窄与到位同时结束。 */
export const SEGMENT_PEAK_AT = 0.42;

/**
 * 指示器在行程中途的最大宽度。
 *
 * 取两端最大值再加 `stretch`——从窄段移向宽段时至少能看出「长出来」，
 * 从宽段移向窄段时则先保持宽、再收回，避免视觉上先被压扁。尺寸未量到（0）时返回 0，
 * 免得首帧就画出一条 10dp 的白条。
 */
export function segmentPeakWidth(
  fromWidth: number,
  toWidth: number,
  stretch: number = SEGMENT_STRETCH,
): number {
  const base = Math.max(fromWidth, toWidth);
  if (!(base > 0)) return 0;
  return base + Math.max(0, stretch);
}
