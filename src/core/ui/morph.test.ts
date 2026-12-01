import {
  MORPH_BODY_FADE_END,
  MORPH_BODY_FADE_START,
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
  buildMorphParams,
  morphBodyOpacity,
  morphHeroOpacity,
  morphKeys,
  morphPillBox,
  morphPillOpacity,
  morphPillRadius,
  morphRowOpacity,
  morphTargetRect,
  parseMorphSource,
} from '../ui/morph';

describe('morphRowOpacity（那一行先退场）', () => {
  it('起点是满的，到 ROW_FADE_END 退净，之后一直为 0', () => {
    expect(morphRowOpacity(0)).toBe(1);
    expect(morphRowOpacity(MORPH_ROW_FADE_END / 2)).toBeCloseTo(0.5, 6);
    expect(morphRowOpacity(MORPH_ROW_FADE_END)).toBe(0);
    expect(morphRowOpacity(0.9)).toBe(0);
    expect(morphRowOpacity(1)).toBe(0);
  });

  it('越界与非法输入都夹到 [0,1] 语义内', () => {
    expect(morphRowOpacity(-3)).toBe(1);
    expect(morphRowOpacity(9)).toBe(0);
    expect(morphRowOpacity(Number.NaN)).toBe(1);
  });
});

describe('morphBodyOpacity（详情内容后进）', () => {
  it('BODY_FADE_START 之前全透明，BODY_FADE_END 到满，之后保持满', () => {
    expect(morphBodyOpacity(0)).toBe(0);
    expect(morphBodyOpacity(MORPH_BODY_FADE_START)).toBe(0);
    expect(morphBodyOpacity(MORPH_BODY_FADE_END)).toBe(1);
    expect(morphBodyOpacity(1)).toBe(1);
  });

  it('中点线性', () => {
    const mid = (MORPH_BODY_FADE_START + MORPH_BODY_FADE_END) / 2;
    expect(morphBodyOpacity(mid)).toBeCloseTo(0.5, 6);
  });

  it('行已退净、胶囊已出现之后内容才开始可见（不叠字、不在胶囊里透出页面）', () => {
    expect(morphRowOpacity(MORPH_BODY_FADE_START)).toBe(0);
    expect(morphBodyOpacity(MORPH_ROW_FADE_END)).toBe(0);
    expect(MORPH_BODY_FADE_START).toBeGreaterThan(MORPH_PILL_AT);
    expect(morphPillOpacity(MORPH_BODY_FADE_START)).toBeLessThan(1);
  });
});

describe('morphTargetRect', () => {  it('终点是整窗：原点 + 窗口尺寸', () => {
    expect(morphTargetRect(1440, 2560)).toEqual({ x: 0, y: 0, width: 1440, height: 2560 });
  });

  it('尺寸非法时归零，不产生 NaN 传给插值', () => {
    expect(morphTargetRect(Number.NaN, 0)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });
});

describe('parseMorphSource', () => {
  const full = {
    morphX: '56',
    morphY: '812',
    morphW: '1327',
    morphH: '196',
    morphIcon: 'food',
    morphTint: '#E8F0E4',
    morphInk: '#203C34',
    morphRowTitle: '午饭',
    morphAmountText: '-¥24.00',
    morphAmountColor: '#203C34',
  };

  it('完整参数解析成起点', () => {
    expect(parseMorphSource(full)).toEqual({
      x: 56,
      y: 812,
      width: 1327,
      height: 196,
      icon: 'food',
      tint: '#E8F0E4',
      ink: '#203C34',
      rowTitle: '午饭',
      amountText: '-¥24.00',
      amountColor: '#203C34',
    });
  });

  it('缺几何参数就返回 null（深链进入不播动画）', () => {
    expect(parseMorphSource({})).toBeNull();
    const { morphH, ...withoutH } = full;
    expect(parseMorphSource(withoutH)).toBeNull();
    void morphH;
  });

  it('数字解析失败或尺寸为 0 也返回 null', () => {
    expect(parseMorphSource({ ...full, morphX: 'abc' })).toBeNull();
    expect(parseMorphSource({ ...full, morphW: '0' })).toBeNull();
    expect(parseMorphSource({ ...full, morphH: '-4' })).toBeNull();
  });

  it('参数是数组时取第一个（expo-router 对重复参数的处理）', () => {
    expect(parseMorphSource({ ...full, morphX: ['56', '99'] })?.x).toBe(56);
  });

  it('颜色缺省时给可渲染的兜底值', () => {
    const { morphTint, morphInk, morphAmountColor, ...rest } = full;
    const parsed = parseMorphSource(rest);
    expect(parsed?.tint).toBe('transparent');
    expect(parsed?.ink).toBe('#FFFFFF');
    expect(parsed?.amountColor).toBe('#FFFFFF');
    expect(morphTint).toBe('#E8F0E4');
    expect(morphInk).toBe('#203C34');
    expect(morphAmountColor).toBe('#203C34');
  });
});

describe('buildMorphParams（列表面 → 路由参数）', () => {
  const source = {
    x: 56,
    y: 812.5,
    width: 1327,
    height: 196,
    icon: 'food',
    tint: '#E8F0E4',
    ink: '#203C34',
    rowTitle: '午饭',
    amountText: '-¥24.00',
    amountColor: '#203C34',
  };

  it('打包后能被 parseMorphSource 原样解析回来', () => {
    expect(parseMorphSource(buildMorphParams(source))).toEqual(source);
  });

  it('每个值都是字符串（路由参数只能是字符串）', () => {
    const params = buildMorphParams(source);
    expect(Object.values(params).every((v) => typeof v === 'string')).toBe(true);
  });
});

describe('morphPillBox（半程那颗胶囊）', () => {
  it('不传锚点时水平、垂直都居中', () => {
    const box = morphPillBox(411, 731);
    expect(box.width).toBe(MORPH_PILL_WIDTH);
    expect(box.height).toBe(MORPH_PILL_HEIGHT);
    expect(box.x + box.width / 2).toBeCloseTo(411 / 2, 5);
    expect(box.y + box.height / 2).toBeCloseTo(731 / 2, 5);
  });

  it('传行心为锚点时胶囊就在那一行的高度上原地收（不往屏幕中间平移）', () => {
    const box = morphPillBox(411, 731, 600);
    expect(box.y + box.height / 2).toBeCloseTo(600, 5);
    expect(box.y).toBe(600 - MORPH_PILL_HEIGHT / 2);
  });

  it('锚点越界时贴边，不跑出窗口', () => {
    expect(morphPillBox(411, 731, 0).y).toBe(0);
    expect(morphPillBox(411, 731, 5000).y).toBe(731 - MORPH_PILL_HEIGHT);
  });

  it('比行更窄，也比整屏更窄更矮（否则不构成「收」）', () => {
    const box = morphPillBox(411, 731);
    expect(box.width).toBeLessThan(1327 / 3.5);
    expect(box.width).toBeLessThan(411);
    expect(box.height).toBeLessThan(731);
  });

  it('窗口比胶囊还小时按窗口尺寸收，不出现负的左边距', () => {
    const box = morphPillBox(40, 30);
    expect(box.width).toBe(40);
    expect(box.height).toBe(30);
    expect(box.x).toBe(0);
    expect(box.y).toBe(0);
  });

  it('尺寸非法时全部归零', () => {
    expect(morphPillBox(Number.NaN, -5)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
    expect(morphPillBox(0, 0)).toEqual({ x: 0, y: 0, width: 0, height: 0 });
  });

  it('圆角取半高，此时矩形在视觉上就是药丸', () => {
    expect(morphPillRadius()).toBe(MORPH_PILL_HEIGHT / 2);
  });
});

describe('morphPillOpacity（胶囊实体的四段梯形）', () => {
  it('淡入前为 0，胶囊帧满，淡出后归零', () => {
    expect(morphPillOpacity(0)).toBe(0);
    expect(morphPillOpacity(MORPH_PILL_FADE_IN_START)).toBe(0);
    expect(morphPillOpacity(MORPH_PILL_AT)).toBe(1);
    expect(morphPillOpacity(MORPH_PILL_FADE_OUT_END)).toBe(0);
    expect(morphPillOpacity(1)).toBe(0);
  });

  it('胶囊帧落在满值区间内（早于中点就绪，晚于中点开始散）', () => {
    expect(MORPH_PILL_FADE_IN_END).toBeLessThan(MORPH_PILL_AT);
    expect(MORPH_PILL_FADE_OUT_START).toBeGreaterThan(MORPH_PILL_AT);
  });

  it('上下越界夹到 0', () => {
    expect(morphPillOpacity(-2)).toBe(0);
    expect(morphPillOpacity(Number.NaN)).toBe(0);
  });
});

describe('morphKeys（起点 → 胶囊 → 终点）', () => {
  it('三个关键帧依次是起点、胶囊、终点', () => {
    const keys = morphKeys(812, 125, 0);
    expect(keys.inputRange).toEqual([0, MORPH_PILL_AT, 1]);
    expect(keys.outputRange).toEqual([812, 125, 0]);
  });

  it('胶囊帧落在动画中段（>0 且 <1），否则读作两段生硬跳变', () => {
    expect(MORPH_PILL_AT).toBeGreaterThan(0.3);
    expect(MORPH_PILL_AT).toBeLessThan(0.6);
  });

  it('起点与终点可以相同（收起时回到原行），中间仍然经过胶囊', () => {
    const keys = morphKeys(196, 40, 196);
    expect(keys.outputRange[0]).toBe(196);
    expect(keys.outputRange[1]).toBe(40);
    expect(keys.outputRange[2]).toBe(196);
  });
});

describe('morphHeroOpacity（胶囊期的主角层）', () => {
  it('淡入前为 0，主角窗口内为满，淡出后归零', () => {
    expect(morphHeroOpacity(0)).toBe(0);
    expect(morphHeroOpacity(MORPH_HERO_FADE_IN_START)).toBe(0);
    expect(morphHeroOpacity(MORPH_HERO_FADE_IN_END)).toBe(1);
    expect(morphHeroOpacity(MORPH_HERO_FADE_OUT_START)).toBe(1);
    expect(morphHeroOpacity(MORPH_HERO_FADE_OUT_END)).toBe(0);
    expect(morphHeroOpacity(1)).toBe(0);
  });

  it('中点线性，越界与非法输入夹到 [0,1] 语义内', () => {
    const midIn = (MORPH_HERO_FADE_IN_START + MORPH_HERO_FADE_IN_END) / 2;
    expect(morphHeroOpacity(midIn)).toBeCloseTo(0.5, 6);
    expect(morphHeroOpacity(-3)).toBe(0);
    expect(morphHeroOpacity(Number.NaN)).toBe(0);
  });

  it('接在胶囊之后、页面内容之前：中间不留「空壳」窗口', () => {
    expect(MORPH_HERO_FADE_IN_START).toBeGreaterThan(MORPH_PILL_FADE_IN_END);
    expect(MORPH_HERO_FADE_IN_END).toBeLessThan(MORPH_BODY_FADE_START);
    expect(MORPH_HERO_FADE_OUT_START).toBeLessThan(MORPH_BODY_FADE_END);
    expect(morphHeroOpacity(MORPH_PILL_FADE_OUT_END)).toBeGreaterThan(0);
    expect(morphBodyOpacity(MORPH_HERO_FADE_OUT_START)).toBeGreaterThan(0);
  });
});