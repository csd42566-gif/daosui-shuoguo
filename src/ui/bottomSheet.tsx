/**
 * 底部面板（拖拽把手 + 橡皮筋越界阻尼 + 按速度吸附档位）。
 *
 * 几何：面板高度取「最高档占比 × 窗口高度」（百分比），位置用 `translateY` 表达。
 * 偏移量 0 = 最高档（贴到接近屏幕顶），越大越矮。档位偏移由 core 的 `detentOffsets` 算。
 *
 * 三条行为的落点：
 * 1. **橡皮筋**：拖动越过最高档或最低档时，位移按 iOS 的阻尼曲线压缩（`onUpdate` 里内联，
 *    因为 worklet 不能跨模块调函数——这条坑在倾斜面板上崩过两次），松手后弹簧归位。
 * 2. **拉伸**：越界上拉时面板纵向最多拉长 3.5%，`scaleY` 绕中心放大再补一半位移把顶边钉住，
 *    拉长落在屏幕外，读作「面板被拉长」而不是「整块往下掉」。
 * 3. **松手落点**：把「当前位移 + 速度 × 0.14s」当落点，交给 core 判定。
 *    两种模式：`snapMode="detents"`（默认）吸附到最近档位；`snapMode="free"`
 *    停在连续高度上——拖到哪停哪，两端 12dp 内磁吸到端点、中间档位 6dp 软磁吸、
 *    越过最矮档 + 间隙则关闭。判定留在 JS 侧（可单测），worklet 只负责弹簧。
 *
 * 窗口高度用 `useWindowDimensions` 的实时值：安卓默认 adjustResize，键盘弹出会改窗口高度。
 * 面板跟着窗口一起缩：档位模式重新吸回同一档，自由模式按「在可移动区间里的比例」重映射，
 * 光标所在输入框才不会被键盘顶出屏幕。
 *
 * 手势用 react-native-gesture-handler 的 Pan（跑在 UI 线程；面板拖动对延迟极敏感，
 * 走 JS 线程的 onTouchMove 会有一到两帧滞后）。需要外层 GestureHandlerRootView，根布局已有。
 *
 * 触感与安卓返回键（全局手感统一）：吸附到新档位 `light`、甩下关闭 `medium`；
 * 返回键先播下收动画再 pop，避免面板瞬间消失。
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { SHEET_DISMISS_GAP, SHEET_EDGE_MAGNET, detentOffsets, resolveFreeRelease, resolveSheetRelease } from '../core/ui/sheet';
import { fireHaptic } from './pressScale';
import { RADIUS, useTheme } from './theme';

/** 吸附：干脆、几乎不过冲。 */
const SNAP_SPRING = { damping: 26, stiffness: 320, mass: 0.9 };
/** 关闭：直线滑出，等它走完再通知路由，避免中途拆视图。 */
const CLOSE_DURATION = 190;
/** 抓握态弹簧：比档位吸附快，手指一压就到，松手软一点回落。 */
const GRIP_SPRING = { damping: 18, stiffness: 340, mass: 0.6 };

export type BottomSheetProps = {
  children: React.ReactNode;
  /**
   * 档位：每档是「可见高度占窗口高度的比例」，必须升序。
   * 最高的那一档决定面板高度；最低的那档继续下拉可关闭。
   */
  detentHeights: number[];
  /** 初始档位下标，默认最后一档（最高）。 */
  initialDetent?: number;
  /**
   * 松手落点模式：
   * - `detents`（默认）吸附到最近的档位；
   * - `free` 停在拖到的高度上（按速度外推），只有两端 12dp 磁吸和「甩下关闭」。
   */
  snapMode?: 'detents' | 'free';
  /** 关闭（下拉甩出或点遮罩）。 */
  onClose: () => void;
  /** 顶部圆角，默认 RADIUS.sheet。 */
  radius?: number;
  /** 面板表面样式（背景色等）。 */
  style?: StyleProp<ViewStyle>;
};

export function BottomSheet({
  children,
  detentHeights,
  initialDetent,
  snapMode = 'detents',
  onClose,
  radius = RADIUS.sheet,
  style,
}: BottomSheetProps) {
  const theme = useTheme();
  const { height: windowH } = useWindowDimensions();
  const freeMode = snapMode === 'free';

  const offsets = useMemo(() => detentOffsets(windowH, detentHeights), [windowH, detentHeights]);
  /* 偏移量 0 = 最高档；`detentOffsets` 返回从大到小，所以两端都用 min/max 取，不依赖顺序。 */
  const topOffset = offsets.length ? Math.min(...offsets) : 0;
  const bottomOffset = offsets.length ? Math.max(...offsets) : 0;
  const maxFraction = Math.max(...detentHeights);
  /** 中间档位在自由模式下退化成「软磁吸点」：不强制归位，只是路过时有一点咬合。 */
  const innerMagnets = useMemo(
    () => offsets.filter((value) => value !== topOffset && value !== bottomOffset),
    [bottomOffset, offsets, topOffset],
  );
  const startIndex = Math.min(
    Math.max(initialDetent ?? offsets.length - 1, 0),
    Math.max(offsets.length - 1, 0),
  );

  /** 当前所处档位，窗口高度变化（键盘）时按它重新吸附。 */
  const curIndex = useRef(startIndex);
  /** 自由模式下的停靠高度；键盘改窗口高度时按它重映射。 */
  const restOffset = useRef(offsets[startIndex] ?? 0);
  /** 上一轮的可用区间，用来算自由模式的重映射比例。 */
  const prevRange = useRef({ top: topOffset, bottom: bottomOffset });
  /** 起始停在屏幕外，挂载后弹到目标档——转场动画交给面板自己。 */
  const ty = useSharedValue(windowH);
  const dragStart = useSharedValue(0);
  /** 抓握程度 0～1：手指压住把手时为 1，松手 spring 回 0。 */
  const grip = useSharedValue(0);
  /** 首帧就落位，之后窗口高度变化才走弹簧（否则键盘一弹面板会从屏幕外飞进来）。 */
  const mounted = useRef(false);
  /** 正在关闭：挡住重复调用，也用来把整层触摸关掉。 */
  const closingRef = useRef(false);
  const [closing, setClosing] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (closeTimer.current) clearTimeout(closeTimer.current);
    },
    [],
  );

  useEffect(() => {
    /* 关闭中不要再弹簧回位：键盘收起/窗口高度变化会让这里把面板拉回来。 */
    if (closingRef.current) return;
    const prev = prevRange.current;
    prevRange.current = { top: topOffset, bottom: bottomOffset };

    if (!mounted.current) {
      mounted.current = true;
      const start = freeMode ? offsets[startIndex] ?? 0 : offsets[curIndex.current] ?? 0;
      restOffset.current = start;
      ty.value = withSpring(start, SNAP_SPRING);
      return;
    }

    if (freeMode) {
      /* 自由高度：按「在可移动区间里的比例」重映射。停在 70% 的高度，换窗口后还是 70%，
         而不是被拽回某一档——否则键盘一弹面板就跳位置。 */
      const span = Math.max(prev.bottom - prev.top, 1);
      const ratio = Math.min(Math.max((restOffset.current - prev.top) / span, 0), 1);
      const next = topOffset + ratio * Math.max(bottomOffset - topOffset, 0);
      restOffset.current = next;
      ty.value = withSpring(next, SNAP_SPRING);
      return;
    }

    ty.value = withSpring(offsets[curIndex.current] ?? 0, SNAP_SPRING);
  }, [bottomOffset, freeMode, offsets, startIndex, topOffset, ty]);

  const close = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setClosing(true);
    ty.value = withTiming(windowH, { duration: CLOSE_DURATION });
    /* 不靠动画回调收场：`finished` 为 false 时（键盘改窗口高度、被弹簧打断、
       重复点击）回调根本不会跑，路由就永远不 pop，这层透明 modal 留在栈上
       把整屏触摸全吃掉——表现为「面板没了但整页点不动」。
       改用 JS 定时器兜底，动画跑不跑完都必须退出。 */
    closeTimer.current = setTimeout(onClose, CLOSE_DURATION + 60);
  }, [onClose, ty, windowH]);

  /** 松手判定跑在 JS 侧：能单测，也不用把档位数组塞进 worklet。 */
  const settle = useCallback(
    (offset: number, velocity: number) => {
      if (freeMode) {
        const free = resolveFreeRelease(
          offset,
          velocity,
          topOffset,
          bottomOffset,
          SHEET_DISMISS_GAP,
          SHEET_EDGE_MAGNET,
          innerMagnets,
        );
        if (free.kind === 'dismiss') {
          fireHaptic('medium');
          close();
          return;
        }
        /* 位置真的动了才震：轻点把手（位移 0）不该有反馈。 */
        if (Math.abs(free.offset - offset) > 0.5) fireHaptic('light');
        restOffset.current = free.offset;
        ty.value = withSpring(free.offset, SNAP_SPRING);
        return;
      }

      const result = resolveSheetRelease(offset, velocity, offsets, SHEET_DISMISS_GAP);
      if (result.kind === 'dismiss') {
        fireHaptic('medium');
        close();
        return;
      }
      if (result.index !== curIndex.current) fireHaptic('light');
      curIndex.current = result.index;
      ty.value = withSpring(result.offset, SNAP_SPRING);
    },
    [bottomOffset, close, freeMode, innerMagnets, offsets, topOffset, ty],
  );

  /* 安卓返回键：先播下收动画再由 onClose 让路由 pop，不能直接让系统把面板抽掉。 */
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => sub.remove();
  }, [close]);

  const pan = useMemo(
    () =>
      Gesture.Pan()
        /* 手指移出把手区域后继续跟手，否则轻微上滑就断。 */
        .shouldCancelWhenOutside(false)
        .minDistance(2)
        .onBegin(() => {
          /* 抓握态：手指一压住就把手 spring 到「捏住」的宽度。 */
          grip.value = withSpring(1, GRIP_SPRING);
        })
        .onFinalize(() => {
          grip.value = withSpring(0, GRIP_SPRING);
        })
        .onStart(() => {
          dragStart.value = ty.value;
        })
        .onUpdate((e) => {
          const raw = dragStart.value + e.translationY;
          /* 橡皮筋内联：跨模块调 core 的函数在 release 包里会变成 undefined。
             公式与 core 的 rubberBand 逐字一致，测试覆盖的是那一条。 */
          const dimension = windowH * 0.4;
          if (raw < topOffset) {
            const over = topOffset - raw;
            ty.value = topOffset - dimension * (1 - 1 / ((over * 0.55) / dimension + 1));
          } else if (raw > bottomOffset) {
            const over = raw - bottomOffset;
            ty.value = bottomOffset + dimension * (1 - 1 / ((over * 0.55) / dimension + 1));
          } else {
            ty.value = raw;
          }
        })
        .onEnd((e) => {
          runOnJS(settle)(ty.value, e.velocityY);
        }),
    [bottomOffset, dragStart, grip, settle, topOffset, ty, windowH],
  );

  /* 抓握态：宽度 39 → 56dp（与 core 的 `grabWidth` 同一算式，数值必须一致；
     worklet 里不能跨模块调用，所以这里内联字面量，公式由单测守着）。
     只动宽度不动透明度：静止态必须保持原来的把手观感，任何 opacity 变化都会让
     它在没被碰的时候看起来变淡。 */
  const grabAnim = useAnimatedStyle(() => ({
    width: 39 + grip.value * 17,
  }));

  const sheetAnim = useAnimatedStyle(() => {
    const height = windowH * maxFraction;
    /* 越界上拉 → 纵向拉伸。scaleY 绕中心放大，补一半位移把顶边钉回原位。 */
    const over = topOffset - ty.value;
    const stretch = over > 0 ? 1 + Math.min(over / 160, 1) * 0.035 : 1;
    return {
      transform: [
        { translateY: ty.value + (height * (stretch - 1)) / 2 },
        { scaleY: stretch },
      ],
    };
  });

  const backdropAnim = useAnimatedStyle(() => {
    const span = Math.max(bottomOffset - topOffset, 1);
    const t = Math.min(Math.max((ty.value - topOffset) / span, 0), 1);
    /* 面板已经滑过最矮档（正在关闭）时，遮罩跟着淡出。 */
    const fade = Math.min(Math.max((ty.value - bottomOffset) / 200, 0), 1);
    return { opacity: (0.44 - 0.14 * t) * (1 - fade) };
  });

  return (
    <View style={styles.fill} pointerEvents={closing ? 'none' : 'box-none'}>
      <Animated.View style={[styles.backdrop, backdropAnim]}>
        <GestureDetector gesture={Gesture.Tap().onEnd(() => runOnJS(close)())}>
          <View style={styles.fill} />
        </GestureDetector>
      </Animated.View>

      <Animated.View
        style={[
          styles.sheet,
          {
            height: `${maxFraction * 100}%`,
            borderTopLeftRadius: radius,
            borderTopRightRadius: radius,
            backgroundColor: theme.bg,
          },
          style,
          sheetAnim,
        ]}
      >
        <GestureDetector gesture={pan}>
          <View style={styles.grabArea}>
            <Animated.View
              style={[styles.grabHandle, { backgroundColor: theme.handle }, grabAnim]}
            />
          </View>
        </GestureDetector>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
  },
  backdrop: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#0B1410',
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  grabArea: {
    height: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grabHandle: {
    width: 39,
    height: 3,
    borderRadius: 1.5,
  },
});
