---
title: 写了个本地工具 FlowBridge，把 Google Flow 的 Nano Banana 3 接进各种生图软件
date: 2026-12-13 21:30:00
updated: 2026-12-13 21:30:00
cover: /img/post-flowbridge-cover.webp
top_img: /img/post-top.webp
categories:
  - 作品
tags:
  - AIGC
  - Google Flow
  - Nano Banana 3
  - 工具
---
简单说：把 Google Flow 网页端里 0 积分的 Nano Banana 3（Pro 会员支持原生 2K 和 2K 放大）封装成本地标准的 Gemini / OpenAI 接口，套了一个 Windows 系统托盘小软件，让所有支持填「接口地址 + API Key」的生图和修图软件都能直接连上用。

<!-- more -->

## 为什么要做这个

开了 Google AI Pro 会员以后，Google Flow 网页端每天其实给了一堆独立额度——Nano Banana 3 生图 0 积分，免费号能跑 1K，Pro 会员每天能跑原生 1K 和 2K 放大，不扣每月的视频积分。

问题在于，它只在网页里。平时在 PS 里配合修图工具（比如修图轮椅、或者之前自己写的那个选区生图插件）改图，或者在 Cherry Studio、ChatBox 这类客户端里出图，总不能每次都手动把局部图导出来、拖进网页、等出完再下回来对齐。想走官方 Gemini API 的话，一是有地区限制，二是要绑卡按量扣费，折腾一次预付款押金也嫌麻烦。

社区里其实已经有现成的开源项目 [GTAI-1/flow-mcp](https://github.com/GTAI-1/flow-mcp)，能用本地独立浏览器走 CDP 驱动 Google Flow，但它暴露的是 MCP，绝大多数生图和修图软件压根不认 MCP，只认标准的「Base URL + API Key」。

所以我干脆在它外面套了一层本地协议转换网关，再包了一个 Windows 原生托盘外壳，叫 **FlowBridge**。**目标很简单：本地起个 `127.0.0.1:8788`，填进任何支持自定义接口的软件，把 Flow 的 NB3 当普通 API 直接调。**

## 它干的活

1. **双协议通用转发**：同时兼容 **Gemini 原生生图格式**（`/v1beta/models/...:generateContent`）和 **OpenAI 兼容格式**（`/v1/images/generations`、`/v1/images/edits`、`/v1/chat/completions`），`Bearer`、Query 参数和 `x-goog-api-key` 三种验证头全都放行，也补了常见中转站的模型列表和查余额探活接口。
2. **专门避开了几个修图坑**：
   - 写死 `max_credits: 0`，绝不会误扣你的视频积分；
   - 自动读参考图的真实宽高，去匹配 Nano Banana 3 支持的 14 种长宽比，贴回 PS 时尽量减少变形；
   - 输入提示词改成文本直插，不再模拟逐字敲键盘——既省了十几秒打字时间，也不会因为修图软件提示词里带了正则或滑块用的半角 `@` 符号，把 Flow 的 `@` 资源搜索弹窗给误触出来。
3. **不留后台垃圾**：做了原生深色 WebView2 桌面窗口加右下角系统托盘，不是常驻黑框。点右上角 `×` 会弹出二选一对话框，选 **B 隐藏到托盘** 就缩在右下角继续干活，选 **A 彻底退出** 会通过 Windows Job Object 把 `8787`、`8788` 全部子进程和端口一次清干净。

## 并发和画质限制，提前说明白

底层跑的毕竟是真实浏览器操作 Google Flow 网页，不是按量付费的高并发云端接口，有两条硬限制提前写在软件顶栏了：

- **最多 4 并发（全软件通用监听）**：Flow 网页端单次最多支持 `x4` 并行出图。网关层对**所有接入 `127.0.0.1:8788` 的软件和插件**做了统一监控：短时间窗口（1.4 秒）内收到 2～4 个同图同提示词的抽卡并发，会自动合并成 1 次 Flow 的 `x2 / x3 / x4` 并行出图，速度直接快几倍，也只传一次参考图；如果检测到单次或者同一批冲进来 **5 张及以上并发**，会自动压回最多 4 张，超出的直接拦截提示，免得队列排到超时。
- **分辨率看账号档位**：Pro 会员在 Flow 里最高开放到 **2K 放大**（软件默认就是 2K，想更快可以在面板切 1K 极速）；4K 和 8K 放大是 Google AI Ultra 会员专属。面板里把 4K / 8K 档位也接好了，Ultra 账号能直接用，Pro 账号会自动降级拉 2K，不会报错。

## 怎么用

去 Releases 下载绿色免装包（内置便携版 Node.js 和轻量 WebView2 组件，不用装开发环境），解压到**非 OneDrive 同步目录**，双击 `FlowBridge.exe`：

1. 点面板里的 **「打开 Flow 浏览器 / 去登录」**，在弹出的独立干净浏览器里登一次你自己的 Google 账号并进一个 Flow 项目（登录态存在独立目录里，重启电脑不会掉，也不影响日常浏览器）；
2. 在你的生图或修图软件里填上：
   - 接口地址：`http://127.0.0.1:8788/`
   - 接口密钥：随便填，比如 `sk-flow-local`
   - 修图轮椅 V7 选 `Gemini 生图格式` + `标准 Bearer`，模型任选 NB3 或 Gemini 图像模型就行；
3. 需要的话在面板里勾一下 **「开机自动静默启动」**，以后开机缩在托盘里，打开修图软件直接跑。

仓库地址：[arr1chino/FlowBridge](https://github.com/arr1chino/FlowBridge)
绿色免装包下载：[GitHub Releases](https://github.com/arr1chino/FlowBridge/releases)

## 更新日志

- **V1.1.0 · 原生深色窗口与通用 4 并发调度**：换掉早期的浏览器借壳窗口，改为内嵌微软官方 WebView2 的原生深色桌面窗口，适配高 DPI、沉浸式暗色标题栏、极细深色滚动条与任务栏 `FB` 图标；点击右上角关闭按钮改为弹出二选一深色窗（A 彻底退出 / B 隐藏到右下角托盘）；新增网关层全软件通用并发监控，同图 2～4 张自动合并 `x2/x3/x4` 并行出图，检测到 5 张及以上并发自动压至 4 张；补齐 Ultra 账号 4K / 8K 放大档位匹配（Pro 自动降级 2K）。
- **V1.0.0 · 首个开源可用版**：基于 `GTAI-1/flow-mcp` 实现本地双协议网关（Gemini / OpenAI 通用）与 Windows 系统托盘宿主，引入 Windows Job Object 托管子进程确保退出零残留；支持自动探测 Chrome / Edge / Brave 浏览器、中文网页控制面板、开机静默自启、参考图自动匹配 14 种比例、`insertText` 保留原始 `@` 符号不触发弹窗，并提供内置便携 Node.js 的绿色免装包。
