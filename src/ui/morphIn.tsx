/**
 * 共享元素无缝展开：列表行 → 详情页的同体形变。
 *
 * 上一版（`morphDetail.tsx`，已删除）走的是「行先变成一张摘要卡，再点卡片头 push 详情页」，
 * 中间那一下 push 就是用户说的「推屏感」。这一版把详情页本身当成目标容器：
 * 路由以 `transparentModal` + `animation: 'none'` 挂上（见 `app/_layout.tsx`），
 * 页面自己 mount 时从「那一行的矩形」长大到整屏，位置 / 尺寸 / 圆角在同一个进度值上插值，
 * 所以看到的是同一块面在膨胀；底层列表一直留在下面，不会出现白屏。
 *
 * 收回时反过来跑同一个进度值，收干净后才真正 `router.back()`。
 *
 * 两个实现约束（本项目反复踩过）：
 * 1. 驱动用 RN 自带 `Animated` + `useNativeDriver: false`（要动布局属性），
 *    不用 reanimated worklet —— worklet 里跨模块调函数在 release 包会变成 undefined。
 * 2. 内容布局在固定的 `窗口尺寸` 盒子里，外层只做裁剪，所以成长过程中子内容不会重排，
 *    终点与普通页面逐像素一致。
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  BackHandler,
  Easing,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { CategoryIcon } from './categoryIcon';
import { RADIUS, useTheme } from './theme';
import {
  MORPH_BODY_FADE_END,
  MORPH_BODY_FADE_START,
  MORPH_BODY_RISE,
  MORPH_DURATION,
  MORPH_EXIT_DURATION,
  MORPH_HERO_FADE_IN_END,
  MORPH_HERO_FADE_IN_START,
  MORPH_HERO_FADE_OUT_END,
  MORPH_HERO_FADE_OUT_START,
  MORPH_PILL_AT,
  MORPH_PILL_FADE_IN_END,
  MORPH_PILL_FADE_IN_START,
  MORPH_PILL_FADE_OUT_END,
  MORPH_PILL_FADE_OUT_START,
  MORPH_PILL_HEIGHT,
  MORPH_PILL_WIDTH,
  MORPH_ROW_FADE_END,
  MORPH_ROW_SCALE_TO,
  type MorphSource,
  morphHeroOpacity,
  morphKeys,
  morphPillBox,
  morphPillRadius,
  morphRowOpacity,
  morphTargetRect,
} from '../core/ui/morph';

type ExitFn = (then?: () => void) => void;

/** 没有起始矩形时的淡入时长：短于形变（320ms），只是遮住「瞬间顶上来」。 */
const FALLBACK_FADE = 170;

/**
 * 当前正在展开的详情页的收回函数。详情页只有一个在栈顶，用模块级单例足够；
 * 页面自己的返回按钮调 `exitMorph` 就能先播收回再 pop。
 */
let activeExit: ExitFn | null = null;

/** 有正在展开的页面就播收回，返回是否接住了这次返回。 */
export function exitMorph(then?: () => void): boolean {
  if (activeExit === null) return false;
  activeExit(then);
  return true;
}

export interface MorphInProps {
  /** 起点；为 null 时（深链、普通转场档）直接渲染 children，不播动画。 */
  source: MorphSource | null;
  /** 收回动画播完后调用，通常就是 `router.back()`。 */
  onClosed?: () => void;
  children: React.ReactNode;
}

export function MorphIn({
  source,
  onClosed,
  children,
}: MorphInProps): React.ReactElement {
  const theme = useTheme();
  const { width: windowW, height: windowH } = useWindowDimensions();
  const anim = useRef(new Animated.Value(source === null ? 1 : 0)).current;
  const [settled, setSettled] = useState(source === null);
  const exiting = useRef(false);

  /** 收回：同一进度值倒着跑，位置 / 尺寸 / 圆角同时回到那一行。 */
  const exit = useCallback<ExitFn>(
    (then) => {
      if (exiting.current) return;
      exiting.current = true;
      setSettled(false);
      Animated.timing(anim, {
        toValue: 0,
        duration: MORPH_EXIT_DURATION,
        easing: Easing.bezier(0.4, 0, 0.6, 1),
        useNativeDriver: false,
      }).start(() => {
        then?.();
      });
    },
    [anim],
  );

  useEffect(() => {
    if (source === null) return;
    Animated.timing(anim, {
      toValue: 1,
      duration: MORPH_DURATION,
      easing: Easing.bezier(0.2, 0, 0, 1),
      useNativeDriver: false,
    }).start(({ finished }) => {
      if (finished) setSettled(true);
    });
  }, [source, anim]);

  useEffect(() => {
    if (source === null) return;
    activeExit = exit;
    return () => {
      if (activeExit === exit) activeExit = null;
    };
  }, [source, exit]);

  /** 安卓返回键：先收回，收干净再交给路由 pop。 */
  useEffect(() => {
    if (source === null) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      exit(() => onClosed?.());
      return true;
    });
    return () => sub.remove();
  }, [source, exit, onClosed]);

  /**
   * 没有起始矩形（从搜索/深链直接进）时退化成淡入：路由本身是「无动画的透明弹层」，
   * 若什么都不播，页面会瞬间顶上来，看起来像卡了一下。
   */
  const fallback = useRef(new Animated.Value(source === null ? 0 : 1)).current;
  useEffect(() => {
    if (source !== null) return;
    Animated.timing(fallback, {
      toValue: 1,
      duration: FALLBACK_FADE,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [source, fallback]);

  if (source === null) {
    return (
      <Animated.View style={[styles.root, { opacity: fallback }]}>{children}</Animated.View>
    );
  }

  const target = morphTargetRect(windowW, windowH);
  const cardBg = theme.card.backgroundColor ?? theme.bg;
  /**
   * 半程的胶囊：锚在**被点那一行的中心纵坐标**上，所以它是原地收起再原地摊开，
   * 不会一边缩小一边往屏幕中间平移（那样读起来像「卡片飞走了」）。
   */
  const pill = morphPillBox(windowW, windowH, source.y + source.height / 2);
  /** 胶囊层的不透明度，四段梯形；形状由 core 的 morphPillOpacity 定义并被单测钉住。 */
  const pillFade = {
    inputRange: [
      MORPH_PILL_FADE_IN_START,
      MORPH_PILL_FADE_IN_END,
      MORPH_PILL_FADE_OUT_START,
      MORPH_PILL_FADE_OUT_END,
    ],
    outputRange: [0, 1, 1, 0],
  };

  /** 主角层（图标 + 金额）的梯形，界点由 core 的 morphHeroOpacity 钉住。 */
  const heroFade = {
    inputRange: [
      MORPH_HERO_FADE_IN_START,
      MORPH_HERO_FADE_IN_END,
      MORPH_HERO_FADE_OUT_START,
      MORPH_HERO_FADE_OUT_END,
    ],
    outputRange: [0, 1, 1, 0],
  };

  /** 位置 / 尺寸 / 圆角都在同一个进度值上插值，且都经过胶囊键帧——这是「同一个物体」的关键。 */
  const boxStyle = {
    left: anim.interpolate(morphKeys(source.x, pill.x, target.x)),
    top: anim.interpolate(morphKeys(source.y, pill.y, target.y)),
    width: anim.interpolate(morphKeys(source.width, pill.width, target.width)),
    height: anim.interpolate(morphKeys(source.height, pill.height, target.height)),
    borderRadius: anim.interpolate(morphKeys(RADIUS.row, morphPillRadius(), 0)),
    /* 起手用行所在的卡片底色，过胶囊后换成页面底色，避免第一帧出现一圈色差。 */
    backgroundColor: anim.interpolate({
      inputRange: [0, MORPH_PILL_AT, 1],
      outputRange: [cardBg, theme.bg, theme.bg],
    }),
  };

  return (
    <View style={styles.root} pointerEvents="box-none">
      {/* 底层压暗：给膨胀中的容器一个背景，收尾时被整屏容器完全盖住。 */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.fill,
          {
            backgroundColor: 'rgba(26,20,8,0.22)',
            opacity: anim.interpolate({
              inputRange: [0, 0.3, 1],
              outputRange: [0, 0.28, 0.28],
            }),
          },
        ]}
      />

      <Animated.View style={[styles.box, boxStyle]}>
        {/*
          胶囊层：一颗固定 72×40dp 的实心药丸（行图标色 + 白色图标），
          在容器收到最小之前淡入、开始摊开之后淡出。它是「这一行被挤成一颗珠子」
          的那一帧的实体，没有它，胶囊阶段只能看到被裁过的页面内容。
        */}
        <Animated.View
          pointerEvents="none"
          style={[styles.pill, { backgroundColor: source.tint, opacity: anim.interpolate(pillFade) }]}
        >
          <CategoryIcon icon={source.icon} size={16} color={source.ink} />
        </Animated.View>

        {/* 固定窗口尺寸的内容盒：外层只裁剪，内部永不重排。 */}
        <View style={{ width: windowW, height: windowH }}>
          <Animated.View
            style={[
              styles.fill,
              {
                opacity: anim.interpolate({
                  inputRange: [0, MORPH_BODY_FADE_START, MORPH_BODY_FADE_END],
                  outputRange: [0, 0, 1],
                }),
                /* 从下方 14dp 推上来；不缩放，避免整页文字在重采样里发糊。 */
                transform: [
                  {
                    translateY: anim.interpolate({
                      inputRange: [0, MORPH_BODY_FADE_START, MORPH_BODY_FADE_END],
                      outputRange: [MORPH_BODY_RISE, MORPH_BODY_RISE, 0],
                    }),
                  },
                ],
              },
            ]}
            pointerEvents={settled ? 'auto' : 'none'}
          >
            {children}
          </Animated.View>
        </View>

        {/*
          胶囊期的主角层：那一行的图标 + 金额，在胶囊摊开时按页面尺度显示，
          再把手交给真正的页面内容。没有它，44%–60% 这段只有「一个空圆角矩形
          在长大」，读起来就是白闪一下。
        */}
        <Animated.View
          pointerEvents="none"
          style={[styles.hero, { opacity: anim.interpolate(heroFade) }]}
        >
          <View style={[styles.heroIcon, { backgroundColor: source.tint }]}>
            <CategoryIcon icon={source.icon} size={18} color={source.ink} />
          </View>
          <Text style={[styles.heroAmount, { color: source.amountColor }]} numberOfLines={1}>
            {source.amountText}
          </Text>
          <Text style={[styles.heroTitle, { color: theme.faint }]} numberOfLines={1}>
            {source.rowTitle}
          </Text>
        </Animated.View>

        {/* 前半程还是那一行的样子（小图标 + 备注 + 金额），盖在页面内容之上。 */}
        <Animated.View
          pointerEvents="none"
          style={[
            styles.rowFace,
            {
              opacity: anim.interpolate({
                inputRange: [0, MORPH_ROW_FADE_END, 1],
                outputRange: [morphRowOpacity(0), morphRowOpacity(MORPH_ROW_FADE_END), morphRowOpacity(1)],
              }),
              /* 离开面同时缩一点，配合胶囊读作「这一行被收进去」。 */
              transform: [
                {
                  scale: anim.interpolate({
                    inputRange: [0, MORPH_ROW_FADE_END, 1],
                    outputRange: [1, MORPH_ROW_SCALE_TO, MORPH_ROW_SCALE_TO],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={[styles.rowIcon, { backgroundColor: source.tint }]}>
            <CategoryIcon icon={source.icon} size={14} color={source.ink} />
          </View>
          <Text style={[styles.rowTitle, { color: theme.text }]} numberOfLines={1}>
            {source.rowTitle}
          </Text>
          <Text style={[styles.rowAmount, { color: source.amountColor }]}>
            {source.amountText}
          </Text>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: 'transparent' },
  fill: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 },
  box: { position: 'absolute', overflow: 'hidden' },

  /* 胶囊实体：固定 72×40dp，居中；圆角取半高即药丸 */
  pill: {
    position: 'absolute',
    left: '50%',
    top: '50%',
    width: MORPH_PILL_WIDTH,
    height: MORPH_PILL_HEIGHT,
    marginLeft: -MORPH_PILL_WIDTH / 2,
    marginTop: -MORPH_PILL_HEIGHT / 2,
    borderRadius: MORPH_PILL_HEIGHT / 2,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* 胶囊期主角层：图标 + 金额 + 备注，居中成一列 */
  hero: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  heroIcon: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroAmount: {
    marginTop: 8,
    fontSize: 26,
    fontWeight: '800',
    includeFontPadding: false,
    lineHeight: 31,
    fontVariant: ['tabular-nums'],
    textAlign: 'center',
  },
  heroTitle: {
    marginTop: 3,
    fontSize: 8.7,
    fontWeight: '600',
    includeFontPadding: false,
    lineHeight: 11,
    textAlign: 'center',
  },

  /* 行面貌：与 app/index.tsx 的 row 内层同构 */
  rowFace: {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9.7,
    paddingHorizontal: 12,
  },
  rowIcon: {
    width: 30.3,
    height: 30.3,
    borderRadius: 10.8,
    alignItems: 'center',
    justifyContent: 'center',
  },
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
});
