# 幼儿请假单 · PWA 版

原安卓原生 App（`../KindergartenLeave`，v2.2.1）的网页复刻版：纯静态、离线可用，**安卓和 iPhone 都能"添加到主屏幕"，像 App 一样全屏打开**。

## 线上地址（已发布）

**https://925934787.github.io/Leave-pwa/**

代码仓库：https://github.com/925934787/Leave-pwa（GitHub Pages 托管，`main` 分支根目录）。手机直接打开上面的网址即可安装，无需任何配置。

推送更新后 Pages 会自动重新构建，通常 1 分钟内生效。

## 功能

- 首次打开引导填写：幼儿姓名、班级、家长电话、手写签名（写入本地）
- 月历记录请假：点任意日期补记 / 修改，天数与结束日期自动联动，支持跨月自动拆分
- 本月汇总：连续请假自动合并成一段，事由取并集（如「12月28日 - 12月31日 · 4 天 事假、病假」）
- 一键生成园方《幼儿请假单》：A4 一页 3 张，按原 App 的 595×842pt 版式重绘，多页自动分页
- 预览支持点图放大；可保存 / 分享 PNG 图片与 PDF，直接打印

## 目录

```
index.html              四个视图（引导 / 首页 / 预览 / 设置）+ 各类弹层
styles.css              移动优先的浅蓝 Material 风格
app.js                  全部业务逻辑：存储、日历、汇总、Canvas 排版、PNG/PDF 生成、PWA
manifest.webmanifest   PWA 清单（名称、图标、独立窗口、竖屏）
sw.js                  Service Worker，缓存 App Shell 供离线使用
serve.js               本地预览用静态服务器（仅调试用，部署时不需要）
icons/                 192/512/maskable/apple-touch 图标
```

无需任何第三方库，不打包、不编译。

## 本地预览

```powershell
cd "D:\01小东西\幼儿园请假单\PWA"
node serve.js            # 默认 8080，被占用时：$env:PORT="8090"; node serve.js
```

浏览器打开 `http://localhost:8090/`。加 `?nosw=1` 可跳过 Service Worker 注册（改代码调试时避免旧缓存干扰）。

> `localhost` 是唯一允许免 HTTPS 跑 PWA 的例外；用手机通过局域网 IP（如 `http://192.168.1.5:8090`）访问可以看页面，但**不能安装、也没有离线能力**，必须 HTTPS。

## 部署（任选其一，都免费）

| 方式 | 操作 |
| --- | --- |
| **Cloudflare Pages** | 控制台 → Workers & Pages → Create → Pages → Upload assets，把整个 `PWA` 目录（除 `serve.js`、`_test`）拖进去，得到一个 `https://xxx.pages.dev` 地址 |
| **Vercel** | `npm i -g vercel` 后在 `PWA` 目录执行 `vercel --prod`，或网页端拖拽上传 |
| **GitHub Pages** | 把 `PWA` 内容推到仓库 `main` 分支，Settings → Pages 选该分支根目录 |
| **自有 nginx** | 把 `PWA` 目录丢到站点根目录，配好 HTTPS 证书即可 |

部署要点：

1. **必须 HTTPS**（证书任意免费证书均可），否则 Service Worker 不注册、无法安装。
2. `manifest.webmanifest` 要给 `application/manifest+json` 类型（Cloudflare Pages / Vercel / GitHub Pages 都自带，nginx 需在 `mime.types` 里补一行）。
3. `sw.js` 应允许缓存、不要被 CDN 长缓存（Cloudflare Pages 默认没问题）。
4. **改了代码要发新版**：把 `sw.js` 里的 `CACHE = 'kinder-leave-v1.0.0'` 改成新版本号，用户下次打开才会换到新文件（旧的会自动清掉）。静态资源是"先用缓存、后台更新"，所以通常第二次打开才完全是新版。

## 安装到桌面

**安卓（Chrome / Edge / 三星浏览器）**
1. 用浏览器打开部署好的网址；
2. 底部会弹出「安装」，或点右上角 `⋮` → 「安装应用 / 添加到主屏幕」；
3. 桌面出现「请假单」图标，点开是全屏无地址栏。

**iPhone / iPad（必须 Safari）**
1. Safari 打开网址（微信、Chrome、夸克里打开都不行，页面顶部会提示你先跳 Safari）；
2. 点底部「分享」按钮 → 向下找「添加到主屏幕」→ 添加；
3. 从桌面图标打开即为全屏，签名、离线都正常。

装好后首页的安装提示条点「×」即可永久隐藏。

## 数据说明

- 所有数据存在浏览器 `localStorage`（key `kinder.leave.pwa.v1`），**不上传、不联网**。
- 换手机、换浏览器、清理站点数据都会丢；卸载前请先用「预览 → 保存 PDF」留档。
- 同一台设备上，浏览器里打开的网页版和桌面图标版共用一份数据（同源）。

## 导出与打印

- 「预览请假单」→ 右上角分享/保存：可选 **保存图片（PNG）** 与 **保存 PDF**。
- iPhone 走系统分享面板：存到「文件」或相册；安卓逐页下载到「下载」目录，多页时浏览器可能提示"允许下载多个文件"。
- PDF 为 A4 实际尺寸（595.28×841.89pt），直接按 100%、不缩放打印即可与园方原表对齐。

## 已知限制

- 安卓 Chrome 一次导出多页图片会触发"下载多个文件"权限提示，允许即可；iOS 无此问题（走分享面板）。
- iOS 键盘弹出时底部弹层已被上顶适配（`visualViewport`），极端小屏 + 超大字号仍可能需要手动滚动一下。
- 无云同步、无多幼儿档案（与原 App 一致，仅一个孩子一份档案）。
