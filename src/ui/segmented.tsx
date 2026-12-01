/**
 * 分段控件：一个会「滑过去」的指示器，而不是两个方块交替高亮。
 *
 * 参考 Principle Repo 的 `Stretching Pagination` 与 useAnimations 的交互分类学：
 * 点选类控件属于 `click-toggle`——同一个物体的状态在流动，不该出现「元素消失/出现」的跳变。
 *
 * 做法：把选中块抽成绝对定位的独立视图，位置/宽高由每段的 `onLayout`
 * 实测值驱动；切段时同一根 `prog` 从 0 走到 1，
 * 位移线性到位、宽度先在 `SEGMENT_PEAK_AT` 处拉到峰值再收回，
 * 于是读成「橡皮条被拽到新位置」。
 *
 * 约束（本项目崩过三次的坑）：worklet 里只用 reanimated 自带函数与字面量，
 * 不调用任何跨模块导入的函数/常量——所以区间写成 `[0, 0.42, 1]` 而不是引用
 * `SEGMENT_PEAK_AT`；峰值宽度在 JS 侧用 `segmentPeakWidth` 算好再塞进 shared value。
 */

import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { LayoutChangeEvent, StyleProp, TextStyle, ViewStyle } from 'react-native';
import Animated, {
  Easing,
  ReduceMotion,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SEGMENT_DURATION, segmentPeakWidth } from '../core/ui/segment';
import { PressScale } from './pressScale';
import type { PressHaptic } from './pressScale';

export interface SegmentOption<K extends string> {
  key: K;
  label: string;
}

export interface SegmentedProps<K extends string> {
  options: SegmentOption<K>[];
  value: K;
  onChange: (key: K) => void;
  /** 轨道样式：底色、圆角、内边距、间距都由调用方给。 */
  trackStyle?: StyleProp<ViewStyle>;
  itemStyle?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  activeTextStyle?: StyleProp<TextStyle>;
  /** 指示器外观：底色或渐变、圆角。定位与尺寸由组件接管。 */
  indicatorStyle?: StyleProp<ViewStyle>;
  textColor: string;
  activeTextColor: string;
  haptic?: PressHaptic;
  pressedScale?: number;
  /** 中途多拉出的宽度（dp）。 */
  stretch?: number;
  duration?: number;
}

interface SegmentRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function Segmented<K extends string>({
  options,
  value,
  onChange,
  trackStyle,
  itemStyle,
  textStyle,
  activeTextStyle,
  indicatorStyle,
  textColor,
  activeTextColor,
  haptic = 'light',
  pressedScale = 0.95,
  stretch,
  duration = SEGMENT_DURATION,
}: SegmentedProps<K>) {
  const [rects, setRects] = useState<Partial<Record<K, SegmentRect>>>({});

  const prog = useSharedValue(1);
  const fromX = useSharedValue(0);
  const toX = useSharedValue(0);
  const fromY = useSharedValue(0);
  const toY = useSharedValue(0);
  const fromW = useSharedValue(0);
  const peakW = useSharedValue(0);
  const toW = useSharedValue(0);
  const fromH = useSharedValue(0);
  const toH = useSharedValue(0);

  const settledRef = useRef(false);
  const lastRef = useRef<SegmentRect | null>(null);

  const indicatorAnim = useAnimatedStyle(() => ({
    width: interpolate(prog.value, [0, 0.42, 1], [fromW.value, peakW.value, toW.value]),
    height: interpolate(prog.value, [0, 1], [fromH.value, toH.value]),
    transform: [
      { translateX: interpolate(prog.value, [0, 1], [fromX.value, toX.value]) },
      { translateY: interpolate(prog.value, [0, 1], [fromY.value, toY.value]) },
    ],
  }));

  const keySignature = options.map((opt) => opt.key).join('|');

  useEffect(() => {
    const cur = rects[value];
    if (!cur) return;

    if (!settledRef.current) {
      /* 首帧不做动画：指示器直接长在选中项上，避免从左上角飞进来。 */
      settledRef.current = true;
      lastRef.current = cur;
      fromX.value = cur.x;
      toX.value = cur.x;
      fromY.value = cur.y;
      toY.value = cur.y;
      fromW.value = cur.w;
      toW.value = cur.w;
      peakW.value = cur.w;
      fromH.value = cur.h;
      toH.value = cur.h;
      prog.value = 1;
      return;
    }

    const prev = lastRef.current ?? cur;
    lastRef.current = cur;
    /* 几何没变（例如字体加载后重排到同一位置）就不要白跑一次动画。 */
    if (prev.x === cur.x && prev.y === cur.y && prev.w === cur.w && prev.h === cur.h) {
      return;
    }

    fromX.value = prev.x;
    toX.value = cur.x;
    fromY.value = prev.y;
    toY.value = cur.y;
    fromW.value = prev.w;
    toW.value = cur.w;
    peakW.value = segmentPeakWidth(prev.w, cur.w, stretch);
    fromH.value = prev.h;
    toH.value = cur.h;
    prog.value = 0;
    prog.value = withTiming(1, {
      duration,
      easing: Easing.bezier(0.32, 0.72, 0.24, 1),
      reduceMotion: ReduceMotion.System,
    });
    /* keySignature 只是为了让「选项换成另一组」时重跑一次首帧逻辑。 */
    // eslint 不在本项目的工具链里，这里不做指令注释。
  }, [
    keySignature,
    value,
    rects,
    stretch,
    duration,
    prog,
    fromX,
    toX,
    fromY,
    toY,
    fromW,
    peakW,
    toW,
    fromH,
    toH,
  ]);

  const handleLayout = (key: K) => (e: LayoutChangeEvent) => {
    const { x, y, width, height } = e.nativeEvent.layout;
    setRects((prev) => {
      const cur = prev[key];
      if (cur && cur.x === x && cur.y === y && cur.w === width && cur.h === height) return prev;
      return { ...prev, [key]: { x, y, w: width, h: height } };
    });
  };

  return (
    <View style={trackStyle}>
      <Animated.View
        pointerEvents="none"
        style={[styles.indicator, indicatorStyle, indicatorAnim]}
      />
      {options.map((opt) => {
        const active = opt.key === value;
        return (
          <PressScale
            key={opt.key}
            style={itemStyle}
            pressedScale={pressedScale}
            haptic={haptic}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={opt.label}
            onLayout={handleLayout(opt.key)}
            onPress={() => {
              if (!active) onChange(opt.key);
            }}
          >
            <Text
              style={[
                textStyle,
                { color: active ? activeTextColor : textColor },
                active && activeTextStyle,
              ]}
            >
              {opt.label}
            </Text>
          </PressScale>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  indicator: {
    position: 'absolute',
    left: 0,
    top: 0,
    borderRadius: 999,
  },
});
