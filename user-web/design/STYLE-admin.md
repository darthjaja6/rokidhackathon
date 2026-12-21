# `/admin` 后处理与技能索引台 — 视觉规范差异页（`STYLE-admin.md`）

本页只记录内部后处理视图（`/admin`：`01 GRID`、`02 DETAIL`、`03 GROWTH`、`04 STATS`、`05 OPS`）所保留的深色 `Night Deck` 规范（`design/spec/tokens.css` 的 `:root` / `[data-surface="admin"]`）。面向采集者的 C 端应用（`/`）已切换为浅色消费金融风格 `[data-surface="consumer"]`，详见 [STYLE-consumer.md](./STYLE-consumer.md)。

## 1. 为什么在 `/admin` 解锁多色技能色板

后处理台的核心任务是让研发人员在一秒内看清 **「一段连续第一视角视频被切成了哪些时间片（Slices），分别对应到哪些可复用操作技能（Skills），每个切片内部如何经历 Pre-State → Action → Post-State 三阶段转换」**。单一强调色无法在同一条时间轴上区分 3–6 种交替出现的操作技能，因此 `/admin` 在同一深曜石黑底（`--ground: #080a0f` / `--ground-alt: #111621`）与字体体系上启用语义分类色变量：

- **12 色高对比分类技能色板（`--skill-0` 至 `--skill-11`）**：所有色值对 `--ground-alt` 的 WCAG 对比度均在 `6.65:1` 至 `12.00:1`（AA / AAA），由 `src/data/pdiSkillPalette.ts` 确定性映射到每个 `skillId`，跨 `01 GRID`、`02 DETAIL`、`03 GROWTH`、`04 STATS` 全局一致。
- **时序三阶段语义色**：`--phase-pre`（青 `#38bdf8`）、`--phase-act`（琥珀 `#fbbf24`）、`--phase-post`（翠绿 `#34d399`），用于视频下方时间轴的子阶段底条与右侧实时高亮状态卡。
- **新技能创建标记**：`--choice-create`（暖橙 `#fb923c`），区分首次归纳出的 `CREATE` 技能与复用已有技能库的 `REUSE` 切片。

## 2. 密度与版面纪律

- **`01 GRID`（标准视频网格）**：砍除顶部说明段落、四格汇总 KPI 条、传感器百分比、设备序列号与双行任务描述，仅保留单行筛选工具栏与纯净视频卡片（`16:9` 缩略图 + 时长角标 + 底边迷你多色切片预览条 + 单行标题 + 彩色技能标签）。
- **`02 DETAIL`（视频下方切片→技能主视觉）**：视频正下方紧接 **多色技能时间轴 + 三阶段子轨道 + 横向自动跟随切片流卡片**，一屏内完整呈现「视频画面 ↔ 时间轴彩色技能块 ↔ 技能成熟度提升（`+Δ%`）」的对应关系。
- **`03 GROWTH` / `04 STATS`**：砍除说明性长段落；`03 GROWTH` 用 400-epoch Flow Matching 收敛曲线与 64-arm MuJoCo 闭环评估区间图呈现真实训练与迁移指标，`04 STATS` 提供三阶段 Sankey 流向图、Three.js 3D 空间收敛舞台与聚类贝塞尔合并漏斗三种可切换视图配合精简五标签规则检查器展示 `39 → 22` 技能蒸馏过程。
