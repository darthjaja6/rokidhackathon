# Rokid Bounty 视觉系统（`user-web/design/`）

Rokid Bounty 是面向 Rokid 智能眼镜用户的众包具身智能数据平台：采集者认领日常双手操作悬赏，按眼镜 HUD 提示免手持录制第一视角视频，通过自动质检后即可结算美元赏金。

本目录管理该 C 端 Web 应用（`user-web/`）的视觉探索与设计规范。所有评审页面均从单一数据源 `directions.json` 自动生成，在完全一致的产品文案与界面骨架上对比 4 套高科技视觉方案：
- **A · `Night Deck`**：赛博朋克悬赏终端（曜石黑底 + 冷白工业字 + 单点高压赛博黄 + 暗调碳素硬件实拍）
- **B · `Delos Lab`**：Apple ×《西部世界》精密实验室（外科瓷白底 + 1px 建筑细线 + 单点光学钴蓝 + 高调无影实验实拍）
- **C · `Waveguide OS`**：Rokid 光学波导仪器风（深石墨镜片底 + 单绿波导荧光色 + 光学面包板实拍）
- **D · `Obsidian Pro`**（基线）：深空钛金属极简（Apple Pro 拉丝钛金属质感 + 冰川蓝单强调色体系）

## 目录结构

以下路径均相对于 `user-web/` 根目录：

| 路径 | 说明 | 当前状态 |
|---|---|---|
| `design/directions.json` | 产品定位洞察、共用英文界面文案、微交互遥测字段与四套视觉方向的完整配置 | 已就绪 |
| `design/assets/{A,B,C,D}/` | 四套方向各自锁色生成的成套位图（每套含 1 张 `16:9` 主视觉底图 + 5 张 `3:2` 第一视角实拍图，共 24 张） | 已就绪 |
| `design/tools/board.py` | 零外部依赖的 Python 生成器，输出产品洞察页、四方向对比板与样式变量文件 | 已就绪 |
| `design/tools/contrast.py` | WCAG 2.x 色彩对比度自动校验脚本（正文对比度硬性要求 ≥ 4.5） | 已就绪 |
| `public/design/boards/` | 生成的静态评审页（`insights.html`、`index.html`、`dir-A.html` ~ `dir-D.html` 及拷贝的图片资源） | 已生成 |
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

- **2026-12-05 第 1 轮**：建立产品机制洞察与 A/B/C/D 四套高科技视觉对比板，完成 WCAG AA/AAA 对比度校验。
- **2026-12-05 第 2 轮**：按各方向独立颜色锁生成全套 24 张位图资产（`design/assets/A~D/`），升级四件套样机的质感层次：登录页铺入全幅硬件主视觉与眼镜配对浮卡，任务大厅与状态页加入顶栏光学氛围带、真实第一视角缩略图、取景录制角标、三步 HUD 胶囊、名额进度细条与两级质检流水轨。
