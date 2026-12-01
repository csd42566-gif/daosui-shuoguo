import {
  SEGMENT_DURATION,
  SEGMENT_PEAK_AT,
  SEGMENT_STRETCH,
  segmentPeakWidth,
} from './segment';

describe('segmentPeakWidth', () => {
  it('等宽时拉出 stretch', () => {
    expect(segmentPeakWidth(40, 40, 10)).toBe(50);
  });

  it('从窄到宽：以宽端为基准再拉', () => {
    expect(segmentPeakWidth(28, 44, 10)).toBe(54);
  });

  it('从宽到窄：同样以宽端为基准，先保持宽再收回', () => {
    expect(segmentPeakWidth(44, 28, 10)).toBe(54);
  });

  it('尺寸未量到（0/负数）时返回 0，不画白条', () => {
    expect(segmentPeakWidth(0, 0, 10)).toBe(0);
    expect(segmentPeakWidth(-5, 0, 10)).toBe(0);
  });

  it('负的 stretch 当 0 处理', () => {
    expect(segmentPeakWidth(30, 30, -8)).toBe(30);
  });

  it('默认参数口径：stretch 10dp、时长 240ms、峰值在 0.42', () => {
    expect(SEGMENT_STRETCH).toBe(10);
    expect(SEGMENT_DURATION).toBe(240);
    expect(SEGMENT_PEAK_AT).toBe(0.42);
    expect(segmentPeakWidth(100, 100)).toBe(110);
  });
});
