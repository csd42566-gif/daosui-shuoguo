# 动效契约

本文件定义「什么交互该用哪种动效」，避免同一个动作在不同页面长出不同脾气。
分类学参考 [useanimations.com/interactions](https://useanimations.com/interactions) 的六类意图模型
（`loop` / `click-toggle` / `click-replay` / `hover` / `hover-replay` / `hover-loop`），
移动端的形态参考 [principlerepo.com](https://principlerepo.com/category/mobile/) 的 Mobile 分类。
触屏没有 hover，前三类之外的条目在本项目里只作对照，不实现。

## 一、六类意图 → 本项目的落点

| 意图 | 定义 | 本项目落点 | 参数 |
|---|---|---|---|
| `loop` | 持续状态，直到条件解除 | 概览主卡的弹性线网、呼吸中的记账按钮 | 线网 `GRID_SPRING 260 / GRID_DAMPING 29`；按钮呼吸 2.4s 循环 |
| `click-toggle` | 一次点击切换两个稳定状态 | 日分组头展开/收起、资料页开关、分段控件换档 | 展开 180ms；开关 160ms；分段 240ms（见拉伸） |
| `click-replay` | 一次性动作，播完即止 | 记账保存成功的 `RecordSuccessEffect`、面板三档吸附、橡皮筋回弹 | 保存 520ms；吸附 `SNAP_SPRING`；回弹 `RESET_SPRING` |
| `hover` | 指针进入/离开，反向播放 | 无（触屏） | — |
| `hover-replay` | 悬停播完自停 | 无（触屏） | — |
| `hover-loop` | 悬停期间循环 | 无（触屏） | — |

## 二、按压反馈：只有一档入口

所有可点元素走 `src/ui/pressScale.tsx`，不许各自写 `Pressable` + `onPressIn` 动画。

| 元素角色 | `pressedScale` | `pressedOpacity` | `haptic` |
|---|---|---|---|
| 块状控件（按钮、chip、分段项、开关） | 0.94 | 0.94 | `light` |
| 卡片（三彩卡、目标卡） | 0.96 | 0.94 | `light` |
| 整行（流水、搜索结果、字段行） | 1 | 0.82 | `light` |
| 可折叠分组头 | 1 | 0.62 | `none` |
| 长按改名行 | 1 | 0.72 | `none` |
| 遮罩层（点外部关闭） | 裸 `Pressable`，无反馈 | — | — |

整行不给缩放：行本身可能是共享元素形变的起点，先缩再撑开会读成两个物体。

触感绑在 `onPress`（成功触发）而不是 `onPressIn`：按下又滑走取消时不该震。

## 三、位移类：三个可复用的形状

### 1. 拉伸指示器（`src/ui/segmented.tsx`）

用于「同层换内容」的分段控件：指示器不是直接滑动，而是先拉长再收回。

- 峰值 = `max(起点宽, 终点宽) + 10dp`，落在进度 **42%**；
- 总时长 240ms，`Easing.bezier(0.32, 0.72, 0.24, 1)`；
- 指示器必须是**独立可移动视图**（绝对定位 + `interpolate` 宽度/位置），不能靠给目标格加背景色——那样读不出「从哪来」。

### 2. 吸附与橡皮筋（`src/core/ui/sheet.ts` + `src/ui/bottomSheet.tsx`）

底部面板越界时才出现阻尼，松手按速度外推决定落点。

- 橡皮筋 `d*(1 - 1/(x*c/d + 1))`，系数 0.55（iOS 同源），起点斜率≈0.55、越拉越硬；
- 速度外推窗口 0.14s；端点磁吸 12dp（硬），中间档软磁吸 6dp（可越过）；
- 越过最矮档 56dp 判为关闭；越界上拉时纵向拉伸上限 3.5%，160dp 到满；
- 抓握态：手指压住把手时宽度 39 → 56dp（`GRIP_SPRING`），松手回落。

### 3. 3D 倾斜（`src/core/ui/tilt.ts` + `src/ui/tiltPanel.tsx`）

只给大面积深色主卡，不给小卡、不给决策弹窗。

- 倾角上限 9°、透视 800、按下放大 2.4%、视差 10dp/单位；
- 符号必须是 `rotateX = -ny * maxDeg`：正数会让顶边朝向观察者，与「按哪沉哪」相反；
- 倾角乘 `press`（`PRESS_SPRING` 3τ≈78ms），否则静止时也在歪；
- 材质只留两笔：`SHEEN`（168° 上亮下暗）+ `BEVEL`（内描边上亮下暗）。**不要加扫光**——深绿纯色卡上加高光读作「糊了一块白」。

### 4. 滑动删除（`src/core/ui/swipe.ts` + `src/ui/swipeRow.tsx`）

破坏性手势：先露操作、再确认、最后留后路，三步缺一不可。

- 删除区宽 96dp；松手吸附阈值按**删除区宽度的 40%**（38.4dp）算，不是按屏幕宽；
- 速度优先于距离：`|v| ≥ 700dp/s` 直接展开、`≤ 500dp/s` 且没过阈值则关闭；
- 跟手用橡皮筋 `d*(1 - 1/(x*c/d + 1))`（c=0.55），右拖上限 24dp——**两侧都要有阻尼**，只有一侧会读作「卡住了」；
- 弹簧分档：展开 `{damping:26, stiffness:320, mass:0.9}`（ζ≈0.77，留一点回弹）、关闭 `{damping:30, stiffness:380, mass:0.8}`（ζ≈0.86，收得干脆）；
- **`activeOffsetX` 会吃掉起始位移**：RNGH 的 `translationX` 从激活点起算，写 `[-14,14]` 等于让用户先白拖 14dp（实测 42.9dp 的拖拽只记到 28.6dp，落在阈值下被判关闭）。用 `[-6,6]`，阈值才与手感一致；
- 同一时刻只允许一行展开（`swipeRow.tsx` 的模块级 `closeCurrent`），否则列表里会同时开着两行；
- 删除必须走 `ConfirmDialog tone="danger"` 预览（标题 + 金额 + 日期 + 「删除后 5 秒内可以撤销」），确认后 `removeWithUndo` 把整行留在内存，撤销条 5s（`UNDO_MS`）内可 `restore` 重新 insert。

## 四、入场与转场

| 场景 | 动效 | 参数 |
|---|---|---|
| 切 dock tab | 交叉淡入（**不侧滑**） | `TAB_ANIMATION='fade'`，200ms |
| 进二级页（slide 档） | 右侧滑入 | `slide_from_right` |
| 进详情页（card 档） | 底部升起 | `slide_from_bottom` |
| 共享元素档 | 行自身撑开成详情卡 | 300ms，位置/宽高/圆角同一条插值 |
| 记一笔面板 | 面板自己 spring 入场 | `transparentModal` + `animation:'none'` |
| 账本首屏行 | 前 8 行 16ms 递增上浮淡入 | 6dp / 220ms / `Easing.out(cubic)`，全进程只播一次 |
| 目标卡进度 | 只在数值变化时补间 | 400ms |

## 五、降级与可访问性

- 所有 `withTiming` 带 `reduceMotion: ReduceMotion.System`；系统开启「减少动效」时只保留 opacity 变化，不位移、不缩放、不倾斜。
- 信息不得只靠动效传达：分段选中要同时有色块与字重变化；保存成功要同时有文案。
- 触感是最低优先级的反馈，`haptic='none'` 的元素在关闭震动时不影响可读性。

## 六、工程约束（踩过的坑，全部有真机证据）

1. **worklet 不能跨模块调用函数**：release 包模块收口后变成 `undefined`，报 `TypeError: undefined is not a function`。随手指连续变化的算式一律内联，判定逻辑放 JS 侧调 `core` 的纯函数。
2. **JS-only 的纯函数不要写 `'worklet'`**：babel 会把它编成 worklet 工厂并捕获模块级常量，同样在 release 包崩。
3. **`StyleSheet.absoluteFill` / `absoluteFillObject` 在本版 RN 类型里不存在**，手写四边。
4. **`View` 是函数组件**，`ref` 类型用 `ViewInstance`，否则报 `measureInWindow` 不存在。
5. **触摸外扩不能往上扩**：外扩层在树里排在后面，会盖住上方兄弟节点（分段控件曾整条按不动）。
6. **动画收尾不要只依赖 `finished` 回调**：被键盘改窗口高度或重复触发打断时 `finished=false`，回调不跑，路由不 pop，透明层留在栈上把整屏触摸吃掉。用 JS 定时器兜底。
