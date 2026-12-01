/**
 * 撤销条：删除成功后浮在 dock 上方，5 秒内可撤销。
 *
 * 只负责「长什么样、怎么进出」；倒计时由调用方管（它才知道被删的是哪一笔）。
 * 深绿底 + 白字，和主卡同一套语言；位置在 dock 之上，不挡 dock 的点击。
 */
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { PressScale } from './pressScale';
import { RADIUS, useTheme } from './theme';

interface UndoBarProps {
  visible: boolean;
  message: string;
  actionLabel?: string;
  onAction: () => void;
  /** 距屏幕底部的距离，调用方传 insets.bottom + dock 高度。 */
  bottom: number;
}

const ENTER_MS = 200;
const EXIT_MS = 150;

export function UndoBar({
  visible,
  message,
  actionLabel = '撤销',
  onAction,
  bottom,
}: UndoBarProps) {
  const theme = useTheme();
  const anim = useRef(new Animated.Value(0)).current;
  /** 退场动画播完才卸载，所以「是否挂载」不能直接用 visible。 */
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(anim, {
        toValue: 1,
        duration: ENTER_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
      return;
    }
    Animated.timing(anim, {
      toValue: 0,
      duration: EXIT_MS,
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [anim, visible]);

  if (!mounted) return null;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        styles.wrap,
        {
          bottom,
          opacity: anim,
          transform: [
            { translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) },
          ],
        },
      ]}
    >
      <View style={[styles.bar, { backgroundColor: theme.amber }]}>
        <Text style={[styles.message, { color: theme.onAmber }]} numberOfLines={1}>
          {message}
        </Text>
        <PressScale
          style={styles.action}
          pressedScale={0.94}
          pressedOpacity={0.9}
          haptic="light"
          accessibilityLabel={actionLabel}
          onPress={onAction}
        >
          <Text style={[styles.actionText, { color: theme.onAmber }]}>{actionLabel}</Text>
        </PressScale>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: 17,
    right: 17,
  },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10.8,
    paddingLeft: 15.2,
    paddingRight: 8.7,
    paddingVertical: 10.8,
    borderRadius: RADIUS.pill,
    boxShadow: '0 10px 24px rgba(32,60,52,0.28)',
  },
  message: {
    flex: 1,
    minWidth: 0,
    fontSize: 10.8,
    lineHeight: 14.5,
    fontWeight: '600',
  },
  action: {
    paddingHorizontal: 12.1,
    paddingVertical: 6.0,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  actionText: {
    fontSize: 10.0,
    lineHeight: 12.5,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
});
