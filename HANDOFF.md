# Rokid Bounty 工程交接文档

**Rokid Bounty** 是一套面向具身智能（VLA）数据采集的端到端众包系统：采集者在网页或手机端按 3D 空间场景浏览并认领日常操作任务，佩戴一体式 **Rokid Glasses** 扫码后在光波导视野中查看极简步骤引导，解放双手完成第一视角 `1080p` 视频与 `100Hz` 硬件 IMU 同步录制，经无线回传与质量检验后即时结算赏金，并为下游单目 3D 手部重建与 VLA 训练管线持续供给标准化数据。

---

## 1. 分支布局与当前进度

| 分支 | 用途与当前状态 |
| :--- | :--- |
| `main` | 存放前期单目 3D 手部动作后处理、Being-H0.5 / LIBERO 多跳任务训练验证与演示视频相关资产。 |
| `feat/glasses-live` | **当前开发分支**（基于 `feat/user-web`）。包含 3D 网页任务终端、局域网通信网桥以及 Rokid Glasses 原生安卓采集端。 |

**已验证就绪的能力：**
- **网页端（`user-web/`）**：Three.js 3D 场景工作台与桌面拍照道具匹配、任务列表、排行榜、3D 资产库、管理端数据缺口视图，以及单任务认领二维码弹窗与质检状态看板。
- **局域网网桥（`user-web/server/`）**：单任务认领令牌签发、SSE 网页实时同步、UDP 局域网自动发现、`1080p MP4 + 100Hz IMU JSONL` 多部分流接收与评分，以及基于 macOS `AVFoundation` 的隐藏式 AR 叠加 `.mp4` 硬件编码器。
- **眼镜端原生应用（`rokid-glasses-app/`）**：离线广角远距离扫码、60fps 原生 `Canvas` 极简无边框 HUD、CameraX `1080p@30fps` 视频与 `100Hz` 陀螺仪/重力向量同步录制上传、第一视角虚实叠加调试推流。

---

## 2. 系统架构与核心设计决策

```mermaid
flowchart LR
    Web["Web / Phone Dashboard<br/>(Vite :5173)"]
    Bridge["Local Wi-Fi Bridge<br/>(Node HTTP / SSE / UDP :8787)"]
    Glasses["Rokid Glasses App<br/>(Native Canvas + CameraX + IMU)"]
    Storage["Captured Clips & AR Debug MP4<br/>(user-web/uploads/)"]

    Web -- "1. Claim Task -> Mint QR" --> Bridge
    Glasses -- "2. Scan QR -> Fetch Checklist & Steps" --> Bridge
    Glasses -- "3. Upload 1080p Video + 100Hz IMU" --> Bridge
    Bridge -- "4. Live Status & Rework Details (SSE)" --> Web
    Bridge -- "5. Persist Raw Clips & H.264 Overlay" --> Storage
```

1. **扫码即领单（无独立配对步骤、眼镜端不切任务）**
   任务浏览、领单与重拍原因查看全部放在网页或手机端。点击任务的 `CLAIM ON GLASSES` 会签发一次性短令牌并渲染 `21×21`（QR Version 1）高对比二维码（`RB1/<IP+Port Hex>/<Token>`）。眼镜扫码后直接拉取该任务进入准备页：若上传质检通过，显示赏金后自动解绑并回到扫码页准备领下一单；若需重拍，眼镜保持当前任务绑定并回到准备页直接重录，详细报错在手机/网页端查看。
2. **原生 `Canvas` 极简无干扰 HUD（放弃 WebView）**
   Rokid Glasses（`RG-glasses`）搭载骁龙 AR1（`1.8 GB` 内存、约 `210 mAh` 电池、`480×640` 单绿色 MicroLED 光波导）。为避免 WebView 带来的内存开销与发热，整套 UI 由单视图原生 `Canvas` + `ValueAnimator`（`BountyHudView.kt`）直接绘制，去除所有装饰框、角标与冗余图标，仅保留7个纯净状态：
   - `01 · SCAN QR CODE`：居中取景框与自上而下流动的绿色渐变扫描线。
   - `02 · CLAIMING TASK...`：居中标题与横向流动进度条。
   - `03 · TASK READY`：自然口语化环境与道具清单（自动处理英文单复数与不定冠词 `A` / `An`，如 `· An electric kettle`）+ `1/2/3` 分步动作说明 + 底部 `Ready? Tap touchpad to start`。
   - `04 · RECORDING`：中央视野完全留空，仅保留左上角脉冲绿点计时器与底部轻提示 `Tap touchpad to stop`。
   - `05 · UPLOADING...`：居中标题与渐变流动进度条。
   - `06A · DONE` / `06B · RETRY`：通过时无框显示 `✓ +$X.XX`（约 2.8 秒或轻触触控板回到扫码）；未通过时显示 `↻ RETRY` 与 `Check phone for details`（自动回到当前任务准备页）。
3. **广角镜头远距离扫码优化**
   眼镜搭载 `109°` 大广角定焦镜头，常规低分辨率预览下二维码像素极少且屏幕高光易过曝。`QrAnalyzer.kt` 直接绑定 `12 MP` 原生分辨率（`4032×3024 @ 15fps`）并压低曝光补偿（`-3 EV`），交替使用全画幅与中心 `0.45×` 无损裁切帧送入离线 Google ML Kit 解码，无需把脸贴近屏幕即可稳定识别。
4. **隐藏式第一视角 AR 叠加调试录制**
   开启调试流时，眼镜端 `ArOverlayComposer.kt` 在不破坏相机缓冲区游标的前提下，将实时画面与 `480×640` 绿色光波导 HUD 按真实眼盒比例合成为单帧回传网桥；网桥调用 `arMp4Writer.swift` 实时封装为标准 H.264 `.mp4` 存入 `user-web/uploads/debug/`。在网页端按 `Shift + D`（或访问 `?debug=1`）即可开关实时监看并下载合成录像。

---

## 3. 代码结构速览

| 路径 | 职责说明 |
| :--- | :--- |
| `user-web/src/App.tsx` | 前端主状态机、SSE 事件订阅、单任务二维码认领与结算状态流转。 |
| `user-web/src/components/GlassesModal.tsx` | 任务认领二维码弹窗（`RB1` 紧凑编码）与活跃任务释放弹窗。 |
| `user-web/src/components/ArDebugMonitor.tsx` | `Shift + D` 唤出的隐藏式 AR 第一视角实时监看与 `.mp4` 录像管理浮窗。 |
| `user-web/server/bridge.mjs` | 局域网 HTTP / SSE / UDP 网桥服务、自然语言道具清单格式化、上传接收与质检评估。 |
| `user-web/server/arMp4Writer.swift` | macOS 原生 `AVAssetWriter` H.264 视频流封装器（网桥启动时自动增量编译）。 |
| `user-web/uploads/` | 运行期落盘目录（已 gitignore）：`<submissionId>/{video.mp4, imu.jsonl, meta.json}` 与 `debug/*.mp4`。 |
| `rokid-glasses-app/.../MainActivity.kt` | 眼镜端相机生命周期管理、触控板按键交互、录制/上传/轮询状态机。 |
| `rokid-glasses-app/.../BountyHudView.kt` | 眼镜端全流程 7 屏原生 `Canvas` 渲染与 60fps 动效实现。 |
| `rokid-glasses-app/.../QrAnalyzer.kt` | `4032×3024` 全幅与中心裁切双路离线 ML Kit 二维码识别及调试帧调度。 |
| `rokid-glasses-app/.../ImuRecorder.kt` | `100Hz` 硬件陀螺仪（`gyro`）与重力向量（`grav`）同步采集器（`imu.jsonl`）。 |
| `rokid-glasses-app/.../ArOverlayComposer.kt` | 相机 `YUV_420_888` 转正与光波导绿色 HUD 虚实叠加合成器。 |

---

## 4. 本地启动与真机部署

### 4.1 启动网页端与局域网网桥
首次在新 Mac 上开发时，使用有仓库访问权限的 GitHub 账号克隆此分支。准备 Node.js 22.x（至少 22.12.0）和 Xcode 命令行工具。网桥启动时会编译 Swift 录像程序，当前目标是 Apple Silicon 和 macOS 14 或更高版本。

```bash
git clone --branch feat/glasses-live https://github.com/darthjaja6/rokidhackathon.git
cd rokidhackathon
npm ci --prefix user-web
```

本地采集数据、调试录像、根目录的演示视频和 APK 不随 Git 同步。眼镜已装好应用时，可直接扫描新 Mac 网页上的任务二维码。

两个终端都从仓库根目录开始。确保电脑与 Rokid 眼镜连接在同一个 Wi-Fi 网络下。

```bash
# 终端 1：启动局域网网桥（HTTP + SSE + UDP 8787）
cd user-web
npm run bridge

# 终端 2：启动前端开发服务器（http://localhost:5173/，自动代理 /api 与 /uploads 到 8787）
cd user-web
npm run dev -- --port 5173
```

### 4.2 编译并安装眼镜端 APK
使用 JDK 17、Android SDK Platform 34 和 Gradle 8.7。将 `ANDROID_HOME` 指向 SDK 目录，确保 `gradle` 和 `adb` 在 PATH 中。

换机后若要用 `adb install -r` 覆盖眼镜上的旧版本，新 APK 必须沿用原来的调试签名。新 Mac 默认会生成新的调试密钥。请勿将签名密钥提交到 Git。

```bash
cd rokid-glasses-app
gradle assembleDebug --no-daemon

adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell pm grant com.rokid.bounty android.permission.CAMERA
adb shell am start -n com.rokid.bounty/.MainActivity
```

### 4.3 Rokid Glasses 硬件排障要点（必读）
1. **镜腿按键冲突**：右侧镜腿**最前端的物理实体按键**属于系统级抓拍/录像键，按下会唤醒高优先级系统后台服务并直接抢占相机。应用内所有交互仅使用右侧镜腿**侧面的扁平触控板**：
   - **单击**（`ENTER` / `DPAD_CENTER`）：开始录制 / 停止并上传 / 跳过结算页。
   - **双击**（`BACK`）：录制中取消重来 / 任务准备页放弃当前任务退回扫码。
   - **长按**：随时释放当前认领任务并退回 `SCAN QR CODE`。
2. **重启后 Wi-Fi 默认关闭**：眼镜重启或未佩戴自动关机重开后，系统默认关闭 Wi-Fi。插上五触点磁吸 USB 线后可执行以下命令恢复联网与无线 ADB：
   ```bash
   adb shell cmd wifi set-wifi-enabled enabled
   adb shell cmd wifi connect-network <WIFI_SSID> wpa2 <WIFI_PASSWORD>
   adb tcpip 5555
   ```
3. **禁止对相机服务直接用管道截断输出**：调试相机占用时**切勿**运行 `adb shell dumpsys media.camera | head`——管道提前关闭产生的 `SIGPIPE` 会直接导致高通相机 HAL 进程崩溃重启；如需查看请先重定向到设备端临时文件（`dumpsys media.camera > /data/local/tmp/cam.txt`）再读取。

---

## 5. 下一步待办事项

**打通远端 GPU 真实质检与 3D 后处理闭环**。目前 `user-web/server/bridge.mjs` 中的 `evaluateCapture` 采用本地时长与 `100Hz IMU` 运动平稳度启发式规则做即时质检。后续可将 `user-web/uploads/<submissionId>/` 落盘的 `video.mp4` 与 `imu.jsonl` 异步转发至 GPU 服务器上的单目 3D 手部重建与视觉-语言语义质检管线，回填真实步骤级评分并自动导出 LeRobot v3 训练数据包。
