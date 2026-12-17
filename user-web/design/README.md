# Rokid Bounty 视觉系统（`user-web/design/`）

Rokid Bounty 是面向 Rokid 智能眼镜用户的众包具身智能数据平台：采集者认领按物理场景归类的双手操作悬赏，按眼镜 HUD 提示免手持录制第一视角视频，通过自动质检后即可结算美元赏金。

本目录管理该 C 端 Web 应用（`user-web/`）的视觉探索与最终设计规范。团队已选定并锁定 **方向 A · `Night Deck`**（曜石黑底 `#080a0f` + 冷白工业字 `#f1f5f9` + 0px 切面 + 单点高压赛博黄 `#fcee09`），正式前端直接引用 `design/spec/tokens.css`。

## 目录结构

以下路径均相对于 `user-web/` 根目录：

| 路径 | 说明 | 当前状态 |
|---|---|---|
| `design/directions.json` | 产品定位洞察、共用界面文案与四套候选视觉方向数据 | 已就绪 |
| `design/assets/{A,B,C,D}/` | 四套候选方向评审用锁色实拍位图（共 24 张） | 已就绪 |
| `design/tools/board.py` | 零外部依赖的 Python 生成器，输出洞察页、对比板与定稿变量文件 | 已就绪 |
| `design/tools/contrast.py` | WCAG 2.x 色彩对比度自动校验脚本（正文对比度硬性要求 ≥ 4.5） | 已就绪 |
| `design/spec/tokens.css` | 锁定 `Night Deck` 后的唯一样式变量源（由 `src/index.css` 直接引用） | 已锁定 |
| `design/STYLE-admin.md` | 内部后处理与技能索引台（`/admin`）多技能分类色板与低文字密度差异规范 | 已就绪 |
| `design/STYLE-reel.md` | C 端竖屏滑动任务流（`FEED`）两层渐进披露与低密度差异规范 | 已就绪 |
| `design/STYLE-leaderboard.md` | C 端场景排行榜（`LEADERS`）与 `/admin` 物理数据索引评估对齐规范 | 已就绪 |
| `design/spec/spec.html` | `Night Deck` 组件状态与视觉规范定稿页（同步发布至 `public/design/spec/spec.html`） | 已锁定 |
| `public/design/boards/` | 四方向静态对比评审页归档 | 已生成 |

## 常用命令

在 `user-web/` 目录下执行（仅需 Python 3 标准库）：

```bash
# 1. 校验方向数据与已锁定 tokens.css 的色彩对比度
python3 design/tools/contrast.py design/directions.json
python3 design/tools/contrast.py design/spec/tokens.css

# 2. 重新生成产品定位洞察页与四方向对比板
python3 design/tools/board.py insights design/directions.json -o public/design/boards
python3 design/tools/board.py boards   design/directions.json -o public/design/boards

# 3. 更新定稿规范页（tokens.css 已锁定为唯一变量源）
python3 design/tools/board.py lock design/directions.json --key A -o design/spec
```

## 轮次记录

- **2026-12-06**：选定并锁定方向 A `Night Deck`，产出 `design/spec/tokens.css` 与 `design/spec/spec.html`（生成评审图 24 张）。
- **2026-12-11**：按用户对 `/admin` 后处理台的评审意见，大幅压减页面文字密度，并在 `tokens.css` 与 `design/STYLE-admin.md` 中新增 12 色高对比分类技能色板与三阶段语义色，突出视频下方「视频切片 → 技能」可视化（新增生成图 0 张）。
- **2026-12-17**：合并真机联调后，针对移动端发帖卡片信息过载反馈，将 C 端任务列表重做为两层渐进披露的短视频竖滑流（`FEED` + 上滑 `TaskDetailSheet`），新增 `design/STYLE-reel.md`；并按 `/admin` 真实物理数据索引（PDI）模型评估机制重构 `LEADERS` 排行榜与纯净实拍视频展示，新增 `design/STYLE-leaderboard.md`（新增生成图 0 张）。

