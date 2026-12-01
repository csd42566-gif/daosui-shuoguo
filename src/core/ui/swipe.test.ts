import {
  SWIPE_ACTION_WIDTH,
  SWIPE_CLOSE_SPRING,
  SWIPE_OPEN_SPRING,
  SWIPE_REVEAL_RATIO,
  SWIPE_RUBBER_COEFFICIENT,
  resolveSwipeRelease,
  swipeDrag,
  swipeOpenOffset,
  swipeProgress,
  swipeRevealThreshold,
  swipeSpringFor,
} from './swipe';

describe('滑动删除：阈值与展开量', () => {
  it('默认删除区 96dp，40% 阈值 = 38.4dp', () => {
    expect(SWIPE_ACTION_WIDTH).toBe(96);
    expect(SWIPE_REVEAL_RATIO).toBe(0.4);
    expect(swipeRevealThreshold()).toBeCloseTo(38.4, 5);
  });

  it('展开偏移是负的删除区宽度', () => {
    expect(swipeOpenOffset()).toBe(-96);
    expect(swipeOpenOffset(120)).toBe(-120);
  });

  it('非法宽度退化为 0，不产生 NaN 偏移', () => {
    expect(swipeOpenOffset(0)).toBe(0);
    expect(swipeOpenOffset(Number.NaN)).toBe(0);
    expect(swipeRevealThreshold(0)).toBe(0);
  });
});

describe('滑动删除：跟手位移', () => {
  it('正常区间线性跟随手指', () => {
    expect(swipeDrag(-20)).toBeCloseTo(-20, 5);
    expect(swipeDrag(-96)).toBeCloseTo(-96, 5);
  });

  it('右拖只给很小的阻尼位移，且有上限', () => {
    const small = swipeDrag(10);
    const huge = swipeDrag(100000);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(10);
    expect(huge).toBeLessThanOrEqual(24);
    expect(huge).toBeGreaterThan(20);
  });

  it('越界继续左拖时位移收敛，永远小于「删除区 + 半个删除区」', () => {
    const atEdge = swipeDrag(-96);
    const beyond = swipeDrag(-400);
    expect(Math.abs(beyond)).toBeGreaterThan(Math.abs(atEdge));
    expect(Math.abs(beyond)).toBeLessThan(96 + 48 + 0.001);
  });

  it('系数取默认值时，越界位移随拖动单调增加', () => {
    const a = swipeDrag(-200);
    const b = swipeDrag(-600);
    expect(b).toBeLessThan(a);
    expect(swipeDrag(-200, 96, SWIPE_RUBBER_COEFFICIENT)).toBeCloseTo(a, 10);
  });
});

describe('滑动删除：展开进度', () => {
  it('未露出为 0，完全露出为 1，中间线性', () => {
    expect(swipeProgress(0)).toBe(0);
    expect(swipeProgress(-48)).toBeCloseTo(0.5, 5);
    expect(swipeProgress(-96)).toBe(1);
    expect(swipeProgress(-200)).toBe(1);
    expect(swipeProgress(30)).toBe(0);
  });
});

describe('滑动删除：松手判定', () => {
  it('拖过 40% 且速度不大 → 吸附展开', () => {
    const r = resolveSwipeRelease(-40, -100);
    expect(r.kind).toBe('open');
    expect(r.offset).toBe(-96);
  });

  it('没拖到 40% 且速度不大 → 回弹关闭', () => {
    const r = resolveSwipeRelease(-30, -100);
    expect(r).toEqual({ kind: 'closed', offset: 0 });
  });

  it('距离不够但向左快甩 → 展开（甩动优先于距离）', () => {
    expect(resolveSwipeRelease(-12, -1200).kind).toBe('open');
  });

  it('已经拖开但向右快甩 → 关闭（撤销手势）', () => {
    expect(resolveSwipeRelease(-90, 900).kind).toBe('closed');
  });

  it('非法数值不抛错，按关闭处理', () => {
    expect(resolveSwipeRelease(Number.NaN, 0).kind).toBe('closed');
    expect(resolveSwipeRelease(-60, Number.NaN).kind).toBe('open');
  });

  it('阈值按删除区宽度缩放：120dp 时阈值 48dp', () => {
    expect(resolveSwipeRelease(-45, 0, 120).kind).toBe('closed');
    expect(resolveSwipeRelease(-50, 0, 120).kind).toBe('open');
  });
});

describe('滑动删除：弹簧参数口径', () => {
  it('展开 ζ≈0.77（会有一次很轻的回坐）', () => {
    const { damping, stiffness, mass } = SWIPE_OPEN_SPRING;
    const omega = Math.sqrt(stiffness / mass);
    const zeta = damping / (2 * Math.sqrt(stiffness * mass));
    expect(omega).toBeGreaterThan(15);
    expect(zeta).toBeGreaterThan(0.7);
    expect(zeta).toBeLessThan(0.82);
  });

  it('关闭 ζ≈0.86（几乎不过冲，取消要利落）', () => {
    const { damping, stiffness, mass } = SWIPE_CLOSE_SPRING;
    const zeta = damping / (2 * Math.sqrt(stiffness * mass));
    expect(zeta).toBeGreaterThan(0.8);
    expect(zeta).toBeLessThan(0.95);
  });

  it('swipeSpringFor 按目标返回同一份常量', () => {
    expect(swipeSpringFor('open')).toEqual(SWIPE_OPEN_SPRING);
    expect(swipeSpringFor('closed')).toEqual(SWIPE_CLOSE_SPRING);
  });
});
