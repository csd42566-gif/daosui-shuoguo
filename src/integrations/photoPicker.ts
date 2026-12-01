/**
 * 相机 / 相册取图的唯一入口。
 *
 * 记账面板右上角两个图标（相机、相册）都走这里，页面本身不碰原生模块。
 * `expo-image-picker` 用 require 兜住：没装进构建时返回 `unavailable`，由 UI 给出明确提示，
 * 不会在 release 包里因为 import 一个不存在的模块而崩。
 */

/** 只声明用到的几个方法，避免依赖 expo-image-picker 的类型定义。 */
interface PickerModule {
  requestCameraPermissionsAsync: () => Promise<{ status: string }>;
  requestMediaLibraryPermissionsAsync: () => Promise<{ status: string }>;
  launchCameraAsync: (options: Record<string, unknown>) => Promise<PickOutcome>;
  launchImageLibraryAsync: (options: Record<string, unknown>) => Promise<PickOutcome>;
}

interface PickOutcome {
  canceled: boolean;
  assets?: { uri: string }[];
}

export type PickSource = 'camera' | 'album';

export type PickResult =
  | { kind: 'picked'; uri: string }
  | { kind: 'canceled' }
  | { kind: 'denied' }
  | { kind: 'unavailable' }
  | { kind: 'failed'; message: string };

declare const require: (id: string) => unknown;

function loadPicker(): PickerModule | null {
  try {
    const mod = require('expo-image-picker') as PickerModule | undefined;
    if (!mod || typeof mod.launchCameraAsync !== 'function') return null;
    return mod;
  } catch {
    return null;
  }
}

/** 页面据此决定图标是「可点」还是「点了提示装依赖」。 */
export function isPhotoPickerAvailable(): boolean {
  return loadPicker() !== null;
}

/** 记账附图统一口径：长边压到 1080，质量 0.7，省得一张原图占几十兆。 */
const PICK_OPTIONS = {
  mediaTypes: ['images'],
  allowsEditing: false,
  quality: 0.7,
  exif: false,
};

export async function pickPhoto(source: PickSource): Promise<PickResult> {
  const picker = loadPicker();
  if (picker === null) return { kind: 'unavailable' };

  try {
    const perm =
      source === 'camera'
        ? await picker.requestCameraPermissionsAsync()
        : await picker.requestMediaLibraryPermissionsAsync();
    if (perm.status !== 'granted') return { kind: 'denied' };

    const outcome =
      source === 'camera'
        ? await picker.launchCameraAsync(PICK_OPTIONS)
        : await picker.launchImageLibraryAsync(PICK_OPTIONS);

    if (outcome.canceled) return { kind: 'canceled' };
    const uri = outcome.assets?.[0]?.uri;
    if (!uri) return { kind: 'canceled' };
    return { kind: 'picked', uri };
  } catch (caught) {
    const message = caught instanceof Error ? caught.message : '';
    /** 模拟器 / 无相机应用的设备会报「Failed to resolve activity」，翻成人话。 */
    if (message.includes('resolve activity')) {
      return { kind: 'failed', message: '这台设备没有可用的相机应用。' };
    }
    return { kind: 'failed', message: message || '取图失败' };
  }
}
