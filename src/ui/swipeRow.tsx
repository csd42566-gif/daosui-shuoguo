/**
 * 可左滑露出删除按钮的流水行。
 *
 * 分工：
 * - 手势与位移动画走 UI 线程（RNGH Pan + reanimated），不确定的数值都在 `src/core/ui/swipe.ts` 里算。
 * - `onUpdate` 里的橡皮筋算式**必须内联**：worklet 跨模块调普通函数在 release 包会变成 undefined（本项目崩过三次）。
 * - 松手判定（`resolveSwipeRelease`）放 JS 侧，通过 `runOnJS` 回传，避免把判定逻辑写进 worklet。
 *
 * 安全：这里只负责「滑开 / 收起」和把点击交出去，**不做删除**。
 * 真正删除由调用方弹确认对话框，删完再给撤销条。
 */
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { SWIPE_ACTION_WIDTH, resolveSwipeRelease, swipeSpringFor } from '../core/ui/swipe';
import { PressScale } from './pressScale';
import { RADIUS, useTheme } from './theme';

interface SwipeRowProps {
  children: React.ReactNode;
  /** 点删除按钮时调用；确认与撤销由调用方负责。 */
  onDelete: () => void;
  actionWidth?: number;
  deleteLabel?: string;
}

/** 展开中的那一行（模块级单例）：新行展开时负责把旧行收回去。 */
let closeCurrent: (() => void) | null = null;

export function SwipeRow({
  children,
  onDelete,
  actionWidth = SWIPE_ACTION_WIDTH,
  deleteLabel = '删除',
}: SwipeRowProps) {
  const theme = useTheme();
  const tx = useSharedValue(0);
  const startX = useSharedValue(0);
  const [open, setOpen] = useState(false);

  const close = useCallback(() => {
    setOpen(false);
    if (closeCurrent === close) closeCurrent = null;
    tx.value = withSpring(0, { ...swipeSpringFor('closed') });
  }, [tx]);

  const settle = useCallback(
    (offset: number, velocityX: number) => {
      const result = resolveSwipeRelease(offset, velocityX, actionWidth);
      setOpen(result.kind === 'open');
      if (result.kind === 'open') {
        // 同时只允许一行展开：列表里连着划两行时，上一行要自己收回去。
        if (closeCurrent && closeCurrent !== close) closeCurrent();
        closeCurrent = close;
      } else if (closeCurrent === close) {
        closeCurrent = null;
      }
      tx.value = withSpring(result.offset, { ...swipeSpringFor(result.kind) });
    },
    [actionWidth, close, tx],
  );

  const pan = Gesture.Pan()
    // 横向 6dp 就认成滑动手势：RNGH 的 translationX 从「激活点」起算，阈值越大，用户实际拖动被吃掉的越多。
    // 纵向超过 12dp 立刻交出，保证列表还能正常滚。
    .activeOffsetX([-6, 6])
    .failOffsetY([-12, 12])
    .onStart(() => {
      startX.value = tx.value;
    })
    .onUpdate((e) => {
      const raw = startX.value + e.translationX;
      const w = 96; // 与 SWIPE_ACTION_WIDTH 同值，worklet 内不能引用跨模块常量
      if (raw >= 0) {
        // 右拖只给一点点阻尼：读作「拉到尽头」，不是「能一直拉」
        tx.value = 24 * (1 - 1 / ((raw * 0.55) / 24 + 1));
      } else {
        const revealed = -raw;
        if (revealed <= w) {
          tx.value = -revealed;
        } else {
          const over = revealed - w;
          const damped = w * 0.5 * (1 - 1 / ((over * 0.55) / (w * 0.5) + 1));
          tx.value = -(w + damped);
        }
      }
    })
    .onEnd((e) => {
      runOnJS(settle)(tx.value, e.velocityX);
    })
    .onFinalize(() => {
      // 手势被取消（纵向滚动抢走）时也要回到合法状态，不能停在半开。
      runOnJS(settle)(tx.value, 0);
    });

  const surfaceStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }],
  }));

  return (
    <View style={styles.root}>
      <View
        style={[
          styles.action,
          { width: actionWidth, backgroundColor: theme.expense },
        ]}
      >
        <PressScale
          style={styles.actionBtn}
          pressedScale={0.94}
          pressedOpacity={0.9}
          haptic="warning"
          accessibilityLabel={deleteLabel}
          onPress={() => {
            onDelete();
            close();
          }}
        >
          <DeleteGlyph color="#FFFFFF" />
        </PressScale>
        <View style={styles.actionTextWrap} pointerEvents="none">
          <Animated.Text style={[styles.actionText, { color: '#FFFFFF' }]}>{deleteLabel}</Animated.Text>
        </View>
      </View>

      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.surface, { backgroundColor: theme.bg }, surfaceStyle]}>
          {children}
          {open ? (
            <Pressable
              style={StyleSheet.absoluteFill}
              accessibilityLabel="收起删除按钮"
              onPress={close}
            />
          ) : null}
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function DeleteGlyph({ color }: { color: string }) {
  return (
    <View style={styles.glyph}>
      <View style={[styles.glyphLid, { backgroundColor: color }]} />
      <View style={[styles.glyphBody, { borderColor: color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    position: 'relative',
    overflow: 'hidden',
  },
  action: {
    position: 'absolute',
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopRightRadius: RADIUS.row,
    borderBottomRightRadius: RADIUS.row,
  },
  actionBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  actionTextWrap: {
    marginTop: 2.2,
  },
  actionText: {
    fontSize: 8.7,
    lineHeight: 11.4,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  glyph: {
    width: 15.2,
    height: 16.3,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  glyphLid: {
    width: 11.9,
    height: 1.8,
    borderRadius: 1,
  },
  glyphBody: {
    width: 10.8,
    height: 11.0,
    marginTop: 1.9,
    borderWidth: 1.5,
    borderTopWidth: 1,
    borderBottomLeftRadius: 2.4,
    borderBottomRightRadius: 2.4,
  },
  surface: {
    // 不透明底色是必须的：删除区就在它背后，透明就会透出红色。
    backgroundColor: '#FFFFFF',
  },
});
