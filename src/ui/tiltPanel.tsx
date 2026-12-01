/**
 * 3D 倾斜面板（第五版：坐标参照系修正 + 触摸范围外扩）。
 *
 * 第四版读数看着都对（倾角 9°、梯形 2.5%、地影位移都量到了），但上手仍判「不行」，
 * 而且症状很具体：**边缘按不到、按不了一整圈；按到中间会抖**。根因不是参数，是坐标系：
 *
 * 1. **`locationX/Y` 不能用来算归一化**。它是「相对本次事件的目标元素」的坐标，而目标
 *    元素是手指底下最上层的那个 View/Text。主卡里嵌着大数字、标签、月份按钮，手指从
 *    数字挪到旁边空白，目标元素换一个、原点换一个，`x / w` 在手指几乎没动时跳一大截
 *    → 手感是「抖」。靠边时目标往往是个窄元素，比值早早超过 1 被夹住 → 手感是「边缘
 *    是死的」。这一版改用 `pageX/pageY` + `measureInWindow` 的卡片矩形（`tiltFromPage`），
 *    参照系恒定，与目标元素无关。
 * 2. **命中区要外扩**。卡片倾到底时靠观察者那一侧的边在屏幕上移出布局盒约 18dp，而 RN
 *    的命中测试只认布局盒，按看得见的边事件根本不到。外层用「负 margin + 同量 padding」
 *    把可触摸范围撑大 22dp / 10dp，页面布局不变。
 * 3. **俯仰方向**：`rotateX(正)` 是顶边后仰（下边朝观察者），所以「按哪沉哪」必须
 *    `rotateX = -ny * maxDeg`。写正号时卡片被读成「被手指顶起来」。
 * 4. **按下即满倾**：倾角乘 `press`（0→1 的快弹簧，约 120ms），按下是「压进去」的过程；
 *    按住拖动时 press≈1，仍然与手指 1:1 无插值。
 *
 * 材质两笔（都不跟随手指，属于「表面」而不是「光效」）：
 * - `SHEEN`：168° 微渐变，顶部受光到底部背光，跟着卡片一起转；
 * - `BEVEL`：一圈 inset 描边（上亮下暗）当倒角，纯色卡缺的就是这条厚度。
 *
 * 曾经加过扫光带与「左上角径向受光」柔光斑，静止时就是一块四边不靠的白，读作
 * 「卡上糊了一块」——那正是被否掉的观感，已删。
 *
 * 不引入新依赖：用 View 的 onTouchStart/Move/End（不抢手势，ScrollView 照常滚——纵向
 * 拖动时 ScrollView 接管，走 onTouchCancel 把卡片弹回，与 Kinetik 行为一致）。
 *
 * 约束：**不能包住已经有形变的容器**。形变层自己在插值 left/top/width/height，
 * 再叠一个 rotate 会让子元素坐标系跑偏。
 */

import React, { createContext, useCallback, useContext, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import type {
  GestureResponderEvent,
  LayoutChangeEvent,
  StyleProp,
  ViewInstance,
  ViewStyle,
} from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  type SharedValue,
} from 'react-native-reanimated';

import {
  TILT_LIFT,
  TILT_MAX_DEG,
  TILT_PARALLAX,
  TILT_PERSPECTIVE,
  TILT_REST,
  TILT_SHADOW_SCALE,
  TILT_SHADOW_SHIFT,
  tiltFromPage,
  type TiltRect,
} from '../core/ui/tilt';
import { fireHaptic } from './pressScale';
import { RADIUS } from './theme';

/**
 * 按下：ω = √(1400/0.5) ≈ 52.9、ζ = 34 / (2√700) ≈ 0.64，3τ ≈ 78ms。
 * 这一档只负责「压进去」这一下，不能慢——慢了就是上一版被判「不跟手」的原因。
 * 倾角要乘 press 渐入（按住拖动不抖），所以 press 越快，真正开始倾斜的时机越早。
 */
const PRESS_SPRING = { damping: 34, stiffness: 1400, mass: 0.5 };
/**
 * 复位：ζ = 13 / (2√190) ≈ 0.47，回弹明显。
 * 用户要的「Spring 阻尼弹性复位」就靠这一档——一档到底的 0.86 只是慢慢停住，没有弹性。
 */
const RESET_SPRING = { damping: 13, stiffness: 190, mass: 1 };

/** 卡面微渐变：168° 方向，顶部微亮、底部微暗，模拟单一主光源从上方照下来。 */
const SHEEN =
  'linear-gradient(168deg, rgba(255,255,255,0.11) 0%, rgba(255,255,255,0.04) 26%, ' +
  'rgba(255,255,255,0) 54%, rgba(0,0,0,0.05) 82%, rgba(0,0,0,0.12) 100%)';

/**
 * 内描边倒角：上/左受光、下/右背光。
 *
 * 纯色卡缺的就是这圈厚度——没有它，卡片看起来像贴纸；有它，边缘才有「切出来的边」。
 * 用 inset boxShadow 而不是 borderWidth，是因为 border 会影响内容布局盒，
 * 而这圈线必须绝对贴边、不占位。
 */
const BEVEL =
  'inset 0 1px 0 rgba(255,255,255,0.20), inset 0 -1px 0 rgba(0,0,0,0.22), ' +
  'inset 1px 0 0 rgba(255,255,255,0.06), inset -1px 0 0 rgba(0,0,0,0.13)';

/**
 * 命中区外扩容（dp）。
 *
 * 卡片倾到 9° 时，靠观察者那一侧的边在屏幕上会移出布局盒约 `h/2 * sin(9°)` ≈ 18dp
 * （379×227 的卡实测 60px / 3.5 ≈ 17dp），而 RN 的命中测试只认布局盒、不认视觉溢出。
 * 于是「按到看得见的边」时手指其实已经在盒子外面，事件根本不到——表现为「边缘按不到、
 * 按不了一整圈」。外扩用「负 margin + 同量 padding」抵消，页面里的位置和尺寸都不变，
 * 只有可触摸范围变大。
 *
 * **为什么只往左右和下扩，不往上扩**：上方的兄弟节点（洞察页的分段控件就在卡片正上方
 * 11px 处）会被这块外扩区盖住——外扩层在树里排在后面，安卓命中测试先给它，
 * 于是分段控件整条按不动。而往上其实不需要：按顶边时 `rotateX` 为正，顶边往后仰、
 * 投影向内收，视觉边始终在盒子里面；只有顶边朝观察者来时才会向上溢出，
 * 而那种情况发生在按底边（手指在底部），用户不会同时去点顶边。
 */
const HIT_PAD_TOP = 0;
const HIT_PAD_BOTTOM = 22;
const HIT_PAD_X = 10;

const EMPTY_RECT: TiltRect = { x: 0, y: 0, w: 0, h: 0 };

/** 视差上下文：只有归一化触点 + 压入量，depth 由每一层自己给。 */
type TiltContextValue = {
  nx: SharedValue<number>;
  ny: SharedValue<number>;
  press: SharedValue<number>;
  parallax: number;
};

const TiltContext = createContext<TiltContextValue | null>(null);

/**
 * 视差层。`depth` 正数浮起（朝触点反方向偏）、负数下沉、0 贴平。
 *
 * 用法：把「总余额 / 大数字 / 进度条」这类该浮起来的内容包一层，卡面线网不要包。
 * 只加一层 View 不改布局：默认 `alignSelf: stretch`，纵向排列下与直接摆放等价。
 */
export function TiltLayer({
  children,
  depth = 1,
  style,
}: {
  children: React.ReactNode;
  depth?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const ctx = useContext(TiltContext);
  const anim = useAnimatedStyle(() => {
    if (!ctx) return { transform: [{ translateX: 0 }, { translateY: 0 }] };
    /* 算式必须内联在 worklet 里：跨模块调用 helper 在 release 包中会被解析成 undefined
       （实测崩溃 TypeError: undefined is not a function @tiltScale）。
       乘 press 让内容层跟卡片一起浮起，而不是按下瞬间就跳开。 */
    const p = clampUnit(ctx.press.value);
    return {
      transform: [
        { translateX: -clampUnit(ctx.nx.value) * ctx.parallax * depth * p },
        { translateY: -clampUnit(ctx.ny.value) * ctx.parallax * depth * p },
      ],
    };
  });
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

export type TiltPanelProps = {
  children: React.ReactNode;
  /** 外层布局样式（margin 等）。不参与变换，触摸坐标从这里量。 */
  style?: StyleProp<ViewStyle>;
  /** 卡片表面样式（背景色、圆角、内边距、boxShadow）。 */
  cardStyle?: StyleProp<ViewStyle>;
  /** 是否启用。默认 true；编辑态（有 TextInput）建议关掉，否则打字时整张卡在晃。 */
  enabled?: boolean;
  /** 倾角上限（度），默认 9。 */
  maxDeg?: number;
  /** 按压浮起倍数，默认 1.03。 */
  lift?: number;
  /** 视差基准位移（dp），默认 10。 */
  parallax?: number;
  /** 地影颜色（极低 alpha 的面，配合自身模糊阴影）。 */
  shadowColor?: string;
  /** 圆角，用于裁材质层。默认 RADIUS.hero。 */
  radius?: number;
  /**
   * 透传的触摸与布局回调。
   *
   * 首页主卡本身就在用这些事件驱动弹性线网，如果 TiltPanel 独占，线网会直接失效。
   * 所以做成「先跑倾斜、再调外部」，两边共享同一批事件。
   */
  onTouchStart?: (e: GestureResponderEvent) => void;
  onTouchMove?: (e: GestureResponderEvent) => void;
  onTouchEnd?: (e: GestureResponderEvent) => void;
  onTouchCancel?: (e: GestureResponderEvent) => void;
  onLayout?: (e: LayoutChangeEvent) => void;
};

export function TiltPanel({
  children,
  style,
  cardStyle,
  enabled = true,
  maxDeg = TILT_MAX_DEG,
  lift = TILT_LIFT,
  parallax = TILT_PARALLAX,
  shadowColor = 'rgba(32,60,52,0.12)',
  radius = RADIUS.hero,
  onTouchStart: outerStart,
  onTouchMove: outerMove,
  onTouchEnd: outerEnd,
  onTouchCancel: outerCancel,
  onLayout: outerLayout,
}: TiltPanelProps) {
  const nx = useSharedValue(TILT_REST.normX);
  const ny = useSharedValue(TILT_REST.normY);
  const press = useSharedValue(0);
  /** 卡片本体（布局盒，不含触摸外扩），量一次窗口矩形供 `pageX/Y` 归一化。 */
  const cardRef = useRef<ViewInstance | null>(null);
  const rect = useRef<TiltRect>(EMPTY_RECT);

  const measure = useCallback((after?: () => void) => {
    const node = cardRef.current;
    if (!node) {
      after?.();
      return;
    }
    node.measureInWindow((x, y, w, h) => {
      rect.current = { x, y, w, h };
      after?.();
    });
  }, []);

  const applyAt = useCallback(
    (pageX: number, pageY: number) => {
      if (rect.current.w <= 0 || rect.current.h <= 0) return;
      const a = tiltFromPage(pageX, pageY, rect.current, maxDeg);
      /* 直接赋值，零插值：手指移动多少就倾多少。
         曾经加过一档快弹簧（stiffness 420），实测读起来是「面板滞后于手指」，
         而「跟手」正是这个效果唯一不能丢的东西。按下那一下的渐入由 press 承担。 */
      nx.value = a.normX;
      ny.value = a.normY;
    },
    [maxDeg, nx, ny],
  );

  const release = useCallback(() => {
    /* 倾角回正走弹性档（会有一点过冲），压入量同档一起落回去，两者不能分家，
       否则会出现「已经平了但还在半空」的断层。 */
    nx.value = withSpring(TILT_REST.normX, RESET_SPRING);
    ny.value = withSpring(TILT_REST.normY, RESET_SPRING);
    press.value = withSpring(0, RESET_SPRING);
  }, [nx, ny, press]);

  const ctx = useMemo<TiltContextValue>(
    () => ({ nx, ny, press, parallax }),
    [nx, ny, press, parallax],
  );

  const cardAnim = useAnimatedStyle(() => {
    const p = clampUnit(press.value);
    return {
      transform: [
        { perspective: TILT_PERSPECTIVE },
        { scale: 1 + (lift - 1) * p },
        /* rotateX 取负：按上半边时顶边后仰（沉下去）。写正号会让顶边朝观察者抬起，
           与地影方向相反，整张卡读作「被手指顶起来」。 */
        { rotateX: `${-clampUnit(ny.value) * maxDeg * p}deg` },
        { rotateY: `${clampUnit(nx.value) * maxDeg * p}deg` },
      ],
    };
  });

  const shadowAnim = useAnimatedStyle(() => {
    const p = clampUnit(press.value);
    return {
      opacity: 0.55 + p * 0.45,
      transform: [
        { translateX: -clampUnit(nx.value) * TILT_SHADOW_SHIFT * p },
        { translateY: -clampUnit(ny.value) * TILT_SHADOW_SHIFT * 0.75 * p + p * 5 },
        { scale: TILT_SHADOW_SCALE + p * 0.03 },
      ],
    };
  });

  const handleStart = (e: GestureResponderEvent) => {
    if (enabled) {
      const { pageX, pageY } = e.nativeEvent;
      /* 先用缓存矩形立刻生效（多数情况已 warm），再重新量一次修正滚动或布局位移。
         量是异步的，所以回调里再 apply 一次同一坐标，避免第一次按在旧位置上。 */
      applyAt(pageX, pageY);
      measure(() => applyAt(pageX, pageY));
      /* 先把坐标定好再拉 press：倾角乘了 press，所以第一帧是从 0 压进来，
         不会出现「按下瞬间卡片整块歪掉」。 */
      press.value = withSpring(1, PRESS_SPRING);
      /* 轻震一次：视觉之外唯一能把「按到了实体」讲清的信道。 */
      fireHaptic('light');
    }
    outerStart?.(e);
  };

  const handleMove = (e: GestureResponderEvent) => {
    if (enabled) {
      const { pageX, pageY } = e.nativeEvent;
      applyAt(pageX, pageY);
    }
    outerMove?.(e);
  };

  const handleEnd = (e: GestureResponderEvent) => {
    if (enabled) release();
    outerEnd?.(e);
  };

  const handleCancel = (e: GestureResponderEvent) => {
    if (enabled) release();
    outerCancel?.(e);
  };

  return (
    <View
      /* 触摸承载体：只负责命中与外扩，不参与变换、不参与布局。 */
      style={styles.hit}
      collapsable={false}
      onTouchStart={handleStart}
      onTouchMove={handleMove}
      onTouchEnd={handleEnd}
      onTouchCancel={handleCancel}
    >
      <View
        ref={cardRef}
        /* 安卓会把只有布局作用的 View 合并掉，合掉后 measureInWindow 拿不到矩形。 */
        collapsable={false}
        style={style}
        onLayout={(e) => {
          measure();
          outerLayout?.(e);
        }}
      >
        {/*
          地影层：与卡片等大，静息时完全被卡片盖住，只有漂移出去的那一侧露出来。
          外扩会在静止状态沿卡片留一圈深色描边（实测 8 万像素）。
        */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.shadow,
            {
              borderRadius: radius,
              backgroundColor: shadowColor,
              boxShadow: '0 16px 32px rgba(32,60,52,0.26)',
            },
            shadowAnim,
          ]}
        />

        <Animated.View style={[styles.card, { borderRadius: radius }, cardStyle, cardAnim]}>
          <TiltContext.Provider value={ctx}>{children}</TiltContext.Provider>

          {/* 材质一：顶部受光到底部背光的微渐变，跟着卡片一起转，所以看起来像长在表面上。 */}
          <View pointerEvents="none" style={[styles.layer, { borderRadius: radius }]}>
            <View style={[styles.fill, { backgroundImage: SHEEN }]} />
          </View>

          {/* 材质三：一圈内描边倒角（上亮下暗），给纯色卡一条「切出来的边」。 */}
          <View
            pointerEvents="none"
            style={[styles.bevel, { borderRadius: radius, boxShadow: BEVEL }]}
          />
        </Animated.View>
      </View>
    </View>
  );
}

/** worklet 内的夹逼。定义在同一文件里，跨模块调用会被 release 包的模块收口弄丢。 */
function clampUnit(v: number): number {
  'worklet';
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

const styles = StyleSheet.create({
  /**
   * 触摸外扩：负 margin 把盒子撑大，同量 padding 把卡片推回原位，
   * 所以页面里的位置与尺寸都不变，只有可触摸范围变大。
   */
  hit: {
    marginTop: -HIT_PAD_TOP,
    marginBottom: -HIT_PAD_BOTTOM,
    marginHorizontal: -HIT_PAD_X,
    paddingTop: HIT_PAD_TOP,
    paddingBottom: HIT_PAD_BOTTOM,
    paddingHorizontal: HIT_PAD_X,
  },
  shadow: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
  },
  card: {
    /* 卡片本体：背景/内边距由调用方的 cardStyle 给，这里只保证内容不会被挤出圆角。 */
    overflow: 'hidden',
  },
  layer: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
  },
  fill: {
    flex: 1,
  },
  bevel: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
  },
});
