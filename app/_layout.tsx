/**
 * 根布局（方案 B 定稿）：路由注册 + StatusBar 跟随主题 + 页面转场三档（决策 34）。
 * 转场档位存 MMKV：slide → slide_from_right、card → slide_from_bottom、shared → fade。
 *
 * 方案 B 的二级页自己画顶部导航（圆形白钮返回 + 「设置 · 管理」面包屑 + 大标题），
 * 所以这里一律 headerShown: false，不再让原生 header 叠一层返回箭头。
 */

import React from 'react';
import { StyleSheet, useColorScheme } from 'react-native';
import { Stack } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import type { StackAnimationTypes } from 'react-native-screens';

import { useSettingsStore } from '../src/features/settings/settingsStore';
import { statusBarStyleFor, useTheme } from '../src/ui/theme';
import type { PageTransition } from '../src/features/settings/preferences';

const TRANSITION_ANIMATION: Record<PageTransition, StackAnimationTypes> = {
  slide: 'slide_from_right',
  card: 'slide_from_bottom',
  shared: 'fade',
};

/**
 * 详情页在「共享元素」档下关掉整页转场。
 * 现在这一档是「点的那一行自己撑开成详情卡」（src/ui/morphDetail.tsx）：
 * 形变在概览页的覆盖层里完成，形变结束后才 push 进详情页，此时整页再滑一次会破坏衔接。
 * 其余两档照常走导航器动画。
 */
const DETAIL_ANIMATION: Record<PageTransition, StackAnimationTypes> = {
  slide: 'slide_from_right',
  card: 'slide_from_bottom',
  shared: 'none',
};

/**
 * 四个 dock tab 之间是「同一层里换内容」，不是「往下钻」。
 * 所以不论用户选的转场档位是什么，tab 一律淡入——侧滑会读成「进入了新的一页」，
 * 用户看到的是同一块屏幕在换内容。二级页（搜索/账户/分类/明细）仍按档位走。
 */
const TAB_ANIMATION: StackAnimationTypes = 'fade';
const TAB_ANIMATION_MS = 200;

export default function Layout() {
  const themeMode = useSettingsStore((s) => s.theme);
  const pageTransition = useSettingsStore((s) => s.pageTransition);
  /** 「共享元素」档下，两套展开（行的直接膨胀 / 摘要卡二段）都由页面自己长大。 */
  const morph = pageTransition === 'shared';
  const systemScheme = useColorScheme();
  const palette = useTheme();

  return (
    <GestureHandlerRootView style={styles.flex}>
      <SafeAreaProvider>
        <StatusBar style={statusBarStyleFor(themeMode, systemScheme)} />
        <Stack
          screenOptions={{
            headerShown: false,
            animation: TRANSITION_ANIMATION[pageTransition],
            contentStyle: { backgroundColor: palette.bg },
          }}
        >
          <Stack.Screen
            name="index"
            options={{ headerShown: false, animation: TAB_ANIMATION, animationDuration: TAB_ANIMATION_MS }}
          />
          <Stack.Screen name="onboarding" options={{ headerShown: false }} />
          {/*
            记一笔是一条贴在底部、可以拖着换档的面板（src/ui/bottomSheet.tsx）。
            所以这屏让出整块背景：透明 + 关掉整页转场，入场完全由面板自己的弹簧负责，
            否则原生转场和面板弹簧会叠成两层动画。
          */}
          <Stack.Screen
            name="add"
            options={{
              headerShown: false,
              presentation: 'transparentModal',
              animation: 'none',
              contentStyle: { backgroundColor: 'transparent' },
            }}
          />
          <Stack.Screen
            name="stats"
            options={{ headerShown: false, animation: TAB_ANIMATION, animationDuration: TAB_ANIMATION_MS }}
          />
          <Stack.Screen
            name="goals"
            options={{ headerShown: false, animation: TAB_ANIMATION, animationDuration: TAB_ANIMATION_MS }}
          />
          <Stack.Screen name="search" options={{ headerShown: false }} />
          <Stack.Screen name="accounts" options={{ headerShown: false }} />
          <Stack.Screen name="categories" options={{ headerShown: false }} />
          <Stack.Screen
            name="settings"
            options={{ headerShown: false, animation: TAB_ANIMATION, animationDuration: TAB_ANIMATION_MS }}
          />
          <Stack.Screen
            name="transaction/[id]"
            options={{
              headerShown: false,
              animation: morph ? 'none' : DETAIL_ANIMATION[pageTransition],
              /* 两套形变（行的直接膨胀 / 摘要卡的二段展开）都由页面自己播（src/ui/morphIn.tsx）：
                 路由必须无动画 + 透明弹层，否则会先闪一下不透明底再长大，就是用户说的「白屏」。 */
              ...(morph
                ? {
                    presentation: 'transparentModal' as const,
                    contentStyle: { backgroundColor: 'transparent' },
                  }
                : null),
            }}
          />
        </Stack>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
});
