/**
 * 账本行的入场：前 8 行按 16ms 递增上浮淡入，之后的行直接显示。
 *
 * 为什么是这个形态（参考 useanimations 的 `click-replay` 家族 + principlerepo 的
 * Welcome Animation）：列表首次出现时需要有「内容填进来」的方向感，但每一行都动
 * 会读成加载动画，所以只有首屏可见的前 8 行参与，且**整个 App 生命周期只播一次**——
 * 每次切回概览都重播会把读者的视线从数字上拽走。
 *
 * 位移只有 6dp、时长 220ms：读作「从下面浮上来」，不是「从屏幕外飞进来」。
 *
 * 这一层同时是共享元素形变的测量目标（`ref` 转发到 `Animated.View` 且
 * `collapsable={false}`），所以不能换成普通 `View`：安卓会把没有背景、
 * 没有原生属性的容器优化掉，`measureInWindow` 就拿不到矩形。
 */
import React, { forwardRef, useEffect } from 'react';
import type { StyleProp, ViewInstance, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

/** 每行比上一行晚多久开始（ms）。 */
export const ENTER_STAGGER = 16;
/** 单行时长（ms）。 */
export const ENTER_DURATION = 220;
/** 参与入场的行数，按「首屏能看到的行数」取。 */
export const ENTER_ROWS = 8;

/** 整个进程只播一次：切 tab 回来重挂载时不再从下往上飘一遍。 */
let played = false;

interface EnterRowProps {
  index: number;
  style?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

export const EnterRow = forwardRef<ViewInstance, EnterRowProps>(function EnterRow(
  { index, style, children },
  ref,
) {
  const active = index < ENTER_ROWS && !played;
  const progress = useSharedValue(active ? 0 : 1);

  useEffect(() => {
    if (!active) return;
    /* 第一个真正开始播的行负责翻标记，后面同帧挂载的行读到的仍是挂载时的 active。 */
    played = true;
    progress.value = withDelay(
      index * ENTER_STAGGER,
      withTiming(1, { duration: ENTER_DURATION, easing: Easing.out(Easing.cubic) }),
    );
  }, [active, index, progress]);

  const anim = useAnimatedStyle(() => ({
    /* 0 时留一丝不透明度，避免首帧整块闪掉；1 时完全实心。 */
    opacity: 0.001 + progress.value * 0.999,
    transform: [{ translateY: (1 - progress.value) * 6 }],
  }));

  return (
    <Animated.View ref={ref} collapsable={false} style={[style, anim]}>
      {children}
    </Animated.View>
  );
});
