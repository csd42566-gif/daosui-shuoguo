/**
 * 流水行 → 详情卡的同体形变（决策 34「共享元素」档的第二版实现）。
 *
 * 第一版实现在 `flyIcon.tsx`（已删除）：只把图标飞过去、卡片还是整页转场，视觉上是
 * 「两个物体」——用户要的是同一个物体变大，所以整段重做成现在这样。
 *
 * 为什么不用 reanimated 的 sharedTransitionTag：`react-native-screens` 的原生栈
 * push 时会把上一屏 detach，SET 拿不到起点快照（当时的实测：60fps 连拍五次，图标
 * 都是直接从概览页坐标跳到详情页坐标，中间没有位移帧）。所以这里也不跨路由——
 * 形变整个过程在概览页的根级覆盖层里完成，不 push；形变结束后点卡片头部才真正进详情页。
 *
 * 这一版把**被点击的那一行本身**撑开：外层容器的 left/top/width/height/borderRadius
 * 在一次进度值上同时插值，行内容淡出、详情内容淡入，所以看到的是同一块面在变大，
 * 而不是新面板从别处弹出。驱动用 RN 自带的 `Animated`（`useNativeDriver: false`，
 * 因为要动布局属性），与原来 flyIcon 的实现同一套做法，避开 worklet 在 release 包里
 * 的分发问题。
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { CategoryIcon } from './categoryIcon';
import { RADIUS, useTheme } from './theme';
import type { MorphRect } from '../core/ui/morph';
import {
  CARD_CLOSE_SPRING,
  CARD_OPEN_SPRING,
  DETAIL_HEAD_HEIGHT,
  DETAIL_MARGIN,
  DETAIL_META_EXTRA,
  DETAIL_META_LINE,
  DETAIL_TOP_GAP,
  DETAIL_PADDING_V,
  detailCardHeight,
} from '../core/ui/cardGeometry';

/** 矩形类型只有 core 一份定义，这里 re-export，避免两处形状分叉。 */
export type { MorphRect };

/**
 * 展开 / 收回都走弹簧（参数在 `src/core/ui/cardGeometry.ts`，带阻尼比与过冲单测）。
 * 之前是 300ms 的 timing：几何一步到位、没有任何「顶过头」的余量，看起来像被硬贴上去的。
 * 弹簧的过冲会反映到 left/top/width/height 上，所以这几个插值保持默认的 extend——
 * 那一点点超出正是回弹；而透明度 / 圆角 / 内边距一律 clamp，避免越界后出现负透明度或圆角反向收。
 */
const SPRING_STOP_THRESHOLD = 0.5;
/** 交接淡出：让明细页先长起来再撤这一层，太短会露出列表，太长会看到两层叠影。 */
const HANDOFF_FADE = 160;

export interface MorphLine {
  key: string;
  value: string;
}

export interface MorphPayload {
  /** 被点击那一行在窗口里的矩形。 */
  from: MorphRect;
  icon: string;
  tint: string;
  ink: string;
  /** 行的主文字（备注或分类名），形变前半程可见。 */
  rowTitle: string;
  amountText: string;
  amountColor: string;
  kindLabel: string;
  lines: MorphLine[];
  /** 点卡片进入完整明细页（形变结束后才可点）。传入卡片当前的屏幕矩形，让明细页从卡片长开。 */
  onOpen: (rect: MorphRect) => void;
}

/**
 * 详情卡的目标高度见 `src/core/ui/cardGeometry.ts`（纯函数 + 单测）。
 * 这里 re-export 一次，让调用方只 import 组件模块即可。
 */
export { detailCardHeight };

let pendingMorph: MorphPayload | null = null;
const listeners = new Set<(p: MorphPayload) => void>();

/** 概览页点行时调用。 */
export function openMorph(payload: MorphPayload): void {
  pendingMorph = payload;
  for (const cb of listeners) cb(payload);
}

export function onMorph(cb: (p: MorphPayload) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/** 根级形变层：铺满屏幕、默认不渲染，收到 payload 才开始演。 */
export function MorphDetailHost({ topInset }: { topInset: number }): React.ReactElement | null {
  const theme = useTheme();
  const { width: screenW } = useWindowDimensions();
  const [payload, setPayload] = useState<MorphPayload | null>(null);
  const anim = useRef(new Animated.Value(0)).current;
  /** 形变结束后才允许点卡片进入详情页，避免动画途中被点走。 */
  const [settled, setSettled] = useState(false);
  /** 进明细页时的交接淡出：卡片先留着，等新页面自己长起来再撤，否则会闪一帧列表。 */
  const handoff = useRef(new Animated.Value(1)).current;
  const [handingOff, setHandingOff] = useState(false);

  /** 反向收回：同一进度值倒着跑，位置 / 尺寸 / 圆角同时回到那一行。 */
  const close = () => {
    setSettled(false);
    Animated.spring(anim, {
      toValue: 0,
      ...CARD_CLOSE_SPRING,
      overshootClamping: false,
      restDisplacementThreshold: 0.001,
      restSpeedThreshold: SPRING_STOP_THRESHOLD,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) setPayload(null);
    });
  };

  useEffect(() => onMorph((p) => {
    setPayload(p);
    setSettled(false);
    setHandingOff(false);
    handoff.setValue(1);
    anim.setValue(0);
    Animated.spring(anim, {
      toValue: 1,
      ...CARD_OPEN_SPRING,
      overshootClamping: false,
      restDisplacementThreshold: 0.001,
      restSpeedThreshold: SPRING_STOP_THRESHOLD,
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) setSettled(true);
    });
  }), [anim, handoff]);

  /**
   * 安卓返回键：卡片展开时应当先收回卡片，而不是直接退出 App。
   * 返回 true 表示这次返回已被消费。
   */
  useEffect(() => {
    if (payload === null) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (settled) {
        close();
      }
      return true;
    });
    return () => sub.remove();
    // close 是纯闭包（只读 anim），不需要进依赖
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload, settled]);

  if (payload === null) return null;

  const targetLeft = DETAIL_MARGIN;
  const targetWidth = screenW - DETAIL_MARGIN * 2;
  const targetTop = topInset + DETAIL_TOP_GAP;
  const targetHeight = detailCardHeight(payload.lines.length);

  /**
   * 交接到明细页：先把明细页 push 起来（它从卡片矩形开始长），本层再淡出。
   * 若像以前那样「先撤层再 push」，从撤层到新页面首帧之间会露出 1–2 帧的列表，
   * 看起来像卡片闪没了。
   */
  const handoffToDetail = () => {
    setHandingOff(true);
    setSettled(false);
    payload.onOpen({
      x: targetLeft,
      y: targetTop,
      width: targetWidth,
      height: targetHeight,
    });
    Animated.timing(handoff, {
      toValue: 0,
      duration: HANDOFF_FADE,
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) {
        setPayload(null);
        setHandingOff(false);
      }
    });
  };
  /** 位置 / 尺寸 / 圆角都在同一个 pin 上插值——这是「同一个物体」的关键。 */
  const cardStyle = {
    left: anim.interpolate({ inputRange: [0, 1], outputRange: [payload.from.x, targetLeft] }),
    top: anim.interpolate({ inputRange: [0, 1], outputRange: [payload.from.y, targetTop] }),
    width: anim.interpolate({
      inputRange: [0, 1],
      outputRange: [payload.from.width, targetWidth],
    }),
    height: anim.interpolate({
      inputRange: [0, 1],
      outputRange: [payload.from.height, targetHeight],
    }),
    borderRadius: anim.interpolate({
      inputRange: [0, 1],
      outputRange: [RADIUS.row, RADIUS.card],
      extrapolate: 'clamp',
    }),
    /* 内边距挂在卡片上，卡片内的点击层用绝对定位铺满（绝对定位不受父级 padding 约束），
       所以「点整张卡进明细」的命中区能盖到内边距，而不是只有内容盒可点。 */
    paddingHorizontal: anim.interpolate({
      inputRange: [0, 1],
      outputRange: [0, DETAIL_PADDING_V],
      extrapolate: 'clamp',
    }),
    paddingVertical: anim.interpolate({
      inputRange: [0, 1],
      outputRange: [0, DETAIL_PADDING_V],
      extrapolate: 'clamp',
    }),
  };

  /** 行内容先退、详情内容后进，两者交叉不超过半程，避免同时叠字。 */
  const rowOpacity = anim.interpolate({ inputRange: [0, 0.35], outputRange: [1, 0], extrapolate: 'clamp' });
  const detailOpacity = anim.interpolate({
    inputRange: [0.4, 1],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { opacity: handoff }]}
      pointerEvents={handingOff ? 'none' : 'box-none'}
    >
      {/* 背景压暗 + 点它收回。容器本身 pointerEvents="box-none"，卡片区域才拦触摸。 */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          {
            backgroundColor: 'rgba(26,20,8,0.22)',
            opacity: anim.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }),
          },
        ]}
      >
        <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="收回" />
      </Animated.View>

      <Animated.View
        style={[
          styles.card,
          { backgroundColor: theme.card.backgroundColor },
          cardStyle,
        ]}
      >
        {/* 形变前半程：还是那一行的样子（小图标 + 备注 + 金额） */}
        <Animated.View style={[styles.rowFace, { opacity: rowOpacity }]} pointerEvents="none">
          <View style={[styles.rowIcon, { backgroundColor: payload.tint }]}>
            <CategoryIcon icon={payload.icon} size={14} color={payload.ink} />
          </View>
          <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={1}>
            {payload.rowTitle}
          </Text>
          <Text style={[styles.rowAmount, { color: payload.amountColor }]}>
            {payload.amountText}
          </Text>
        </Animated.View>

        {/* 形变后半程：详情卡的内容 */}
        <Animated.View style={[styles.detailFace, { opacity: detailOpacity }]}>
          <View style={styles.detailHead}>
            <View style={[styles.bigIcon, { backgroundColor: payload.tint }]}>
              <CategoryIcon icon={payload.icon} size={24} color={payload.ink} />
            </View>
            <View style={styles.headText}>
              <Text style={[styles.kind, { color: theme.ghost }]}>{payload.kindLabel}</Text>
              <Text style={[styles.amount, { color: payload.amountColor }]}>
                {payload.amountText}
              </Text>
            </View>
          </View>

          {payload.lines.length > 0 && (
            <View style={[styles.metaBlock, { borderTopColor: theme.line }]}>
              {payload.lines.map((line) => (
                <View key={line.key} style={styles.metaLine}>
                  <Text style={[styles.metaKey, { color: theme.ghost }]}>{line.key}</Text>
                  <Text style={[styles.metaVal, { color: theme.text }]} numberOfLines={1}>
                    {line.value}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </Animated.View>

        {/* 整张卡都是「进明细」的命中区（含内边距）；形变没结束前不响应。
            绝对定位铺满，所以不受卡片 padding 影响，也不会漏掉边上一圈。 */}
        <Pressable
          style={StyleSheet.absoluteFill}
          disabled={!settled}
          onPress={handoffToDetail}
          accessibilityLabel="打开完整明细"
        />
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    position: 'absolute',
    overflow: 'hidden',
    boxShadow: '0 14px 34px rgba(0,0,0,0.16)',
  },

  /* 行面貌：与 app/index.tsx 的 row 内层同构 */
  rowFace: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9.7,
    paddingHorizontal: 12,
  },
  rowIcon: { width: 30.3, height: 30.3, borderRadius: 10.8, alignItems: 'center', justifyContent: 'center' },
  rowTitle: {
    flex: 1,
    minWidth: 0,
    fontSize: 10.8,
    fontWeight: '600',
    includeFontPadding: false,
    lineHeight: 14,
  },
  rowAmount: {
    fontSize: 10.8,
    fontWeight: '800',
    includeFontPadding: false,
    lineHeight: 13,
    fontVariant: ['tabular-nums'],
  },

  /* 详情面貌：与 app/transaction/[id].tsx 的详情卡同构 */
  detailFace: { flex: 1 },
  detailHead: { flexDirection: 'row', alignItems: 'center', height: DETAIL_HEAD_HEIGHT },
  bigIcon: {
    width: DETAIL_HEAD_HEIGHT,
    height: DETAIL_HEAD_HEIGHT,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 13,
  },
  headText: { flex: 1, minWidth: 0 },
  kind: {
    fontSize: 8.1,
    includeFontPadding: false,
    lineHeight: 9.9,
    letterSpacing: 1.4,
    fontWeight: '700',
  },
  amount: {
    fontSize: 28.2,
    includeFontPadding: false,
    lineHeight: 31.0,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
    marginTop: 3,
  },
  metaBlock: { borderTopWidth: 1, marginTop: 14, paddingTop: 4 },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    height: DETAIL_META_LINE,
    gap: 12,
  },
  metaKey: {
    width: 30,
    fontSize: 7.6,
    includeFontPadding: false,
    lineHeight: 9.3,
    letterSpacing: 1,
    fontWeight: '700',
  },
  metaVal: { flex: 1, fontSize: 9.2, fontWeight: '700', includeFontPadding: false, lineHeight: 11.2 },
});
