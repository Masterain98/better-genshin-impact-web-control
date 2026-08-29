<p align="center">
  <img src="public/logo.png" alt="BetterGI Web Cloud Bridge" width="240">
</p>

# BetterGI Web Cloud Bridge

让 **[BetterGI](https://github.com/babalae/better-genshin-impact)（better-genshin-impact）** 能够桥接 **网页云原神** 画面与输入的 Chrome 扩展。

[网页云原神](https://ys.mihoyo.com/cloud)运行在浏览器标签页中，BetterGI 原本无法直接读取其画面或注入操作。本项目提供一个 **Manifest V3 Chrome 扩展**，在用户主动选择的云原神标签页上建立「画面回传 + 输入注入」的双向桥接：BetterGI 侧通过 WebSocket 接收标准化画面帧，并把键鼠操作经 CDP 注入到该标签页。当前只支持云原神标签页处于前台并具有焦点时运行任务，不承诺后台标签页控制。

本仓库同时附带一个零依赖的 **Node 测试台（位于 `demo/`）**，用于在不接入完整 BetterGI 的情况下验证扩展的画面捕获与输入链路。

---

## 它解决什么问题

| 痛点 | 本项目的做法 |
| --- | --- |
| BetterGI 无法获取云原神画面 | 通过 `chrome.tabCapture` 捕获标签页画面，裁剪黑边并缩放为标准 1920×1080，经 Offscreen Document 编码为 WebP/JPEG 帧流回传 |
| BetterGI 无法操作云原神 | 通过 Chrome DevTools Protocol（CDP）向标签页注入键盘、绝对点击、拖拽、滚轮等输入 |
| 会话范围与资源占用 | 仅在用户主动绑定的标签页上工作，断线/关闭时幂等释放所有按键与鼠标状态 |
| 安全与隐私 | 调试权限仅附加到用户选择的标签页，停止会话后立即 detach，不读取历史、不导出 Cookie、不开放远程调试端口 |
| [BGI](https://github.com/babalae/better-genshin-impact) 只能控制本机运行的云原神 | 桥接通道基于本地回环 WebSocket，BGI 与扩展可部署在不同机器上：将扩展装入远端运行网页云原神的机器，BGI 侧经可控转发连回该机器即可远程驱动非本机的网页云原神（控制端与被控端解耦，互不要求同机） |

---

## 核心能力

- **标签页绑定与会话管理**：生成 `sessionId`，监控 tab / CDP / WebSocket 生命周期，会话隔离（sessionId / sequence / viewportRevision 校验）。
- **标签页画面捕获**：`chrome.tabCapture` + Offscreen Document 处理前台标签页画面，自动裁剪黑边并缩放至 1920×1080。
- **低带宽帧传输**：自定义二进制帧头 + WebSocket，仅保留最新帧（背压控制），支持 JPEG / WebP。
- **CDP 输入注入**：键盘、绝对鼠标点击、拖拽、滚轮，以及相对鼠标（视角控制，见下方说明）。
- **安全释放**：断线 / detach / 关闭时幂等 `ReleaseAll`，避免按键卡死。
- **握手与心跳**：`hello`/`hello_ack` 握手，1 秒心跳，连续 3 次失联自动停止。
- **独占控制**：可选 3 秒租约输入拦截，避免人工输入干扰 BetterGI；异常退出自动恢复人工操作。
- **状态面板与诊断**：Popup 实时显示独占租约和拦截计数，Options 高级设置、诊断信息导出。

> **焦点要求**：键盘持续按压与相对鼠标视角控制依赖浏览器原生前台输入上下文；切走标签页或让 Chrome 窗口失焦后，任务可能无法继续，应先停止任务或恢复焦点。

---

## 目录结构

```
better-genshin-impact-web-control/
├── manifest.json                  # 扩展清单（Manifest V3）
├── README.md                      # 本文件
├── CONTRIBUTING.md                # 开发指南
├── script/
│   └── package-extension.ps1      # 打包脚本（排除 demo/）
├── src/                           # Chrome 扩展源码
│   ├── background/
│   │   ├── service-worker.js      # 控制中心：会话、控制通道 WS、握手/心跳、资源释放
│   │   └── cdp-input.js           # CDP 输入注入（键盘/鼠标/滚轮/相对/ReleaseAll）
│   ├── offscreen/
│   │   ├── offscreen.html         # Offscreen 容器（隐藏 <video>）
│   │   └── offscreen.js           # tabCapture 消费、裁剪缩放编码、帧通道 WS、背压
│   ├── content/
│   │   ├── content-script.js      # 游戏视口几何检测与上报
│   │   └── exclusive-control.js   # 可选的前台人工输入拦截租约
│   ├── popup/                     # 控制界面
│   ├── options/                   # 高级设置
│   └── common/                    # 协议常量、配置、坐标、键映射、日志
└── demo/                          # Node 测试台（详见 demo/README.md）
    ├── server.js                  # HTTP + WebSocket 测试服务端
    ├── package.json
    ├── lib/                       # miniws.js（WS）、frame.js（帧解析）
    └── public/                    # 浏览器端查看器
```

---

## 安装与加载（开发者模式）

1. 打开 Chrome，访问 `chrome://extensions`。
2. 右上角开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择本仓库根目录（含 `manifest.json`）。
4. 打开 <https://ys.mihoyo.com/cloud/#/> 并进入云原神。
5. 在 BetterGI 侧启动本地桥接服务（默认 `ws://127.0.0.1:51888/bridge`）。
6. 点击扩展图标 → 「连接 BetterGI」。

> `debugger` 权限会显示较强的安全提示，调试仅附加到用户主动选择的云原神标签页，停止会话后立即 detach。

**环境要求**：Chrome 125+（使用 flat CDP sessions 定位同进程及跨进程游戏 frame）。

---

## 通信协议摘要（供 BetterGI 侧对接）

WebSocket 端点：`ws://127.0.0.1:<port>/bridge`（仅回环）。扩展建立两条连接，通过 `channel` 字段区分：

- `channel: "control"`（Service Worker）：JSON 控制通道，承载握手 / 输入 / 心跳 / 状态。
- `channel: "frame"`（Offscreen）：二进制画面帧 + `capture_status`。

### 握手

扩展发送 `hello`：

```json
{
  "type": "hello",
  "channel": "control",
  "protocolVersion": 1,
    "extensionVersion": "0.1.7",
  "sessionId": "…",
  "token": "…",
  "browser": "Chrome",
  "capabilities": ["tab_capture","absolute_mouse","keyboard","mouse_wheel","relative_mouse","foreground_relative_input_v1","mouse_drag","input_ack_v2","input_cancel"]
}
```

BetterGI 返回 `hello_ack`：

```json
{
  "type": "hello_ack",
  "protocolVersion": 1,
  "accepted": true,
  "logicalWidth": 1920,
  "logicalHeight": 1080,
  "targetFps": 15
}
```

### 二进制帧头（小端）

```
magic(uint32='BGIF') protocolVersion(uint16) codec(uint8:0=jpeg,1=webp) flags(uint8)
frameSequence(uint32) captureTimestamp(float64,ms)
width(uint16) height(uint16) viewportRevision(uint32)
sessionIdLen(uint16) sessionId(utf8...) payloadLength(uint32) payload(...)
```

### 消息类型

- 扩展 → BetterGI：`hello` `frame(二进制)` `capture_status` `viewport_changed` `tab_status` `input_status` `heartbeat` `video_stalled` `debugger_detached` `session_error` `release_all_ack`
- BetterGI → 扩展：`hello_ack` `start_capture` `stop_capture` `key_event` `mouse_click` `mouse_move_absolute` `mouse_move_relative` `mouse_drag` `mouse_wheel` `cancel_input` `release_all` `ping` `update_config` `shutdown_session`

输入消息应携带 `sessionId`、递增 `sequence`；坐标类默认使用 `bgi-logical`（1920×1080）坐标空间。`mouse_drag` 使用 `from`、`to`、`steps`、`durationMs`，并可附带 1–60 个 `points` 以原子执行自定义轨迹。拖拽可携带 `viewportRevision`，版本不匹配时拒绝执行并返回失败回执。

新版 `input_status` 使用原请求的 `ackSequence` 关联执行结果，`status` 为 `completed`、`cancelled` 或 `failed`，并可携带 `inputType`、`viewportRevision`、`finalX/finalY` 与 `error`。仅包含 `ackSequence` 的旧版回执仍视为成功。BetterGI 可通过 `cancel_input.targetSequence` 中断正在执行的拖拽；扩展会在最后实际位置释放鼠标。

---

## 打包发布

使用 `script/package-extension.ps1` 将扩展打包为 zip（自动排除 `demo/` 等无关内容）：

```powershell
pwsh ./script/package-extension.ps1
```

输出 `dist/BetterGI-Web-Control_v0.1.7.zip`，可解压后在 `chrome://extensions` 中通过「加载已解压的扩展程序」加载。

---

## 已知限制

- 不支持后台标签页或失焦 Chrome 窗口的自动化控制；扩展不会伪造焦点、可见性、页面生命周期或 Pointer Lock。
- 相对鼠标视角控制使用仅前台的可信 CDP 事件和最小 movement shim；每次输入必须确认实际游戏 frame 观察到精确位移，否则立即失败。
- Native Messaging 端口发现与 Token 下发尚未接入，当前使用固定端口 + 可选 Token（Options 配置）。

---

## 相关文档

- [CONTRIBUTING.md](./CONTRIBUTING.md) — 开发环境、目录结构、协议约定与提交流程。
- [demo/README.md](./demo/README.md) — Node 测试台用法，用于独立验证扩展链路。
