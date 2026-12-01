/**
 * 偏好存储（v2）：主题 / 动画三档 / 流水显示三开关 / 预算单值。
 * 走 MMKV，不进 SQLite（设置是键值，非关系数据）。
 */

import { createMMKV } from 'react-native-mmkv';

export const preferenceStorage = createMMKV({ id: 'feiyu-preferences' });

export type ThemeMode = 'dark' | 'light' | 'system';
export type RecordSuccessAnimation = 'clean' | 'swift' | 'dramatic';
export type PageTransition = 'slide' | 'shared' | 'card';
export type NumberRoll = 'instant' | 'flip' | 'pop';
/**
 * 「共享元素」这一档内部还有两种展开方式：
 * - `expand`：行直接膨胀成整页详情（一步，路由不播转场）；
 * - `card`：行先撑成一张摘要卡，点卡头再进详情页（两步，能先扫一眼不带走页面）。
 * 两种都留着，用户在资料页里挑。
 */
export type DetailMorph = 'expand' | 'card';

export interface DisplayToggles {
  note: boolean;
  account: boolean;
  category: boolean;
}

export interface Preferences {
  theme: ThemeMode;
  recordSuccessAnimation: RecordSuccessAnimation;
  pageTransition: PageTransition;
  detailMorph: DetailMorph;
  numberRoll: NumberRoll;
  displayToggles: DisplayToggles;
  monthlyBudgetCents: number; // 0 = 未设置
  /** 上次记账用的账户 id（记账表单默认选中）。 */
  lastAccountId: number | null;
}

export const DEFAULT_PREFERENCES: Preferences = {
  // 方案 B 定稿是浅色（米白 + 琥珀主卡），暗色作为夜间变体保留。
  theme: 'light',
  recordSuccessAnimation: 'swift',
  pageTransition: 'shared',
  detailMorph: 'expand',
  numberRoll: 'pop',
  displayToggles: { note: true, account: false, category: false },
  monthlyBudgetCents: 0,
  lastAccountId: null,
};

const KEY = 'preferences-v1';

export function loadPreferences(): Preferences {
  const raw = preferenceStorage.getString(KEY);
  if (!raw) return DEFAULT_PREFERENCES;
  try {
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    return {
      ...DEFAULT_PREFERENCES,
      ...parsed,
      displayToggles: { ...DEFAULT_PREFERENCES.displayToggles, ...(parsed.displayToggles ?? {}) },
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: Preferences): void {
  preferenceStorage.set(KEY, JSON.stringify(prefs));
}
