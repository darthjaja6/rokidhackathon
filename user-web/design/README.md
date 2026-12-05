# Rokid Bounty 视觉系统（`user-web/design/`）

Rokid Bounty 是面向 Rokid 智能眼镜用户的众包具身智能数据平台：采集者认领日常双手操作悬赏，按眼镜 HUD 提示免手持录制第一视角视频，通过自动质检后即可结算美元赏金。

本目录管理该 C 端 Web 应用（`user-web/`）的视觉探索与设计规范。所有评审页面均从单一数据源 `directions.json` 自动生成，在完全一致的产品文案与界面骨架上对比 4 套高科技视觉方案：
- **A · `Night Deck`**：赛博朋克悬赏终端（曜石黑底 + 冷白工业字 + 单点高压赛博黄）
- **B · `Delos Lab`**：Apple ×《西部世界》精密实验室（外科瓷白底 + 1px 建筑细线 + 单点光学钴蓝）
- **C · `Waveguide OS`**：Rokid 光学波导仪器风（深石墨镜片底 + 单绿波导荧光色）
- **D · `Obsidian Pro`**（基线）：深空钛金属极简（将现有暗色原型提纯为单强调色体系）

## 目录结构

以下路径均相对于 `user-web/` 根目录：

| 路径 | 说明 | 当前状态 |
|---|---|---|
| `design/directions.json` | 产品定位洞察、共用英文界面文案与四套视觉方向的完整配置数据 | 已就绪 |
| `design/tools/board.py` | 零外部依赖的 Python 生成器，输出产品洞察页、四方向对比板与样式变量文件 | 已就绪 |
| `design/tools/contrast.py` | WCAG 2.x 色彩对比度自动校验脚本（正文对比度硬性要求 ≥ 4.5） | 已就绪 |
| `public/design/boards/` | 生成的静态评审页（`insights.html`、`index.html`、`dir-A.html` ~ `dir-D.html`） | 已生成 |
| `design/spec/` | 选定主方向后锁定的唯一样式变量源 `tokens.css` 与组件规范页 `spec.html` | 待选定方向后生成 |

## 常用命令

在 `user-web/` 目录下执行（仅需 Python 3 标准库）：

```bash
# 1. 校验所有方向的色彩对比度（低于 4.5 时返回非零退出码）
python3 design/tools/contrast.py design/directions.json

# 2. 生成产品定位洞察页（insights.html）与四方向对比板（index.html, dir-*.html）
python3 design/tools/board.py insights design/directions.json -o public/design/boards
python3 design/tools/board.py boards   design/directions.json -o public/design/boards

# 3. 查看 directions.json 支持的全部字段说明
python3 design/tools/board.py fields

# 4. 选定方向后生成唯一样式变量源 tokens.css 与规范页（将 <KEY> 替换为 A/B/C/D）
python3 design/tools/board.py lock design/directions.json --key <KEY> -o design/spec
```

## 迭代记录

- **2026-12-05 第 1 轮**：建立产品机制洞察与 A/B/C/D 四套高科技视觉对比板，全部通过 WCAG AA/AAA 对比度校验并输出至 `public/design/boards/`（先用矢量图形语法对比风格，暂未生成新配图，图片成本 $0）。
