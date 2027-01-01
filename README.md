# Best Buy ISO-8859-1 Fix

修复中文 (zh-CN) 等非 Latin-1 时区名环境下 Best Buy 注册页报 `String contains non ISO-8859-1 code point`, 导致注册请求发不出去的问题

[![安装用户脚本](https://img.shields.io/badge/安装-Tampermonkey-00ad0f?logo=tampermonkey&logoColor=white)](https://raw.githubusercontent.com/lwmacct/261231-bestbuy-iso8859-fix/main/bestbuy-iso8859-fix.user.js)
[![许可证: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## 为什么需要它

在中文系统 (以及其它时区名含非 Latin-1 字符的环境) 上用 Chrome 或 Edge 打开 Best Buy 注册页, 填完表单点 "Create an Account", 页面会弹出:

```
Failed to execute 'fetch' on 'Window': Failed to read the 'headers' property from 'RequestInit': String contains non ISO-8859-1 code point.
```

注册请求根本没发出去, 页面也没有网络失败记录; 根因是 Best Buy 的反爬脚本 `sc-grid` 把本地化时区名 (例如 `中国标准时间`) 塞进 `x-grid-b` 请求头, 而 HTTP 头值只允许 ISO-8859-1 字符; `fetch()` 在读取 `RequestInit.headers` 时同步抛错, 注册流程被中断

完整分析见 [docs/root-cause.md](docs/root-cause.md)

## 安装

### 方式一: Tampermonkey 用户脚本 (推荐, 最简单)

1. 安装 [Tampermonkey](https://www.tampermonkey.net/) 或 Violentmonkey 等兼容的脚本管理器
2. 点击 [安装用户脚本](https://raw.githubusercontent.com/lwmacct/261231-bestbuy-iso8859-fix/main/bestbuy-iso8859-fix.user.js), 在打开的页面确认安装

### 方式二: Chrome/Edge 扩展 (时序最稳)

1. 下载本仓库 (Code -> Download ZIP) 并解压
2. 打开 `chrome://extensions` (Edge 用 `edge://extensions`), 打开右上角的开发者模式
3. 点 "加载已解压的扩展程序", 选择 `extension/` 目录 (包含 `manifest.json` 的那一层)

扩展只匹配 `https://www.bestbuy.com/*`, 不申请任何额外权限

## 使用

1. 打开 `https://www.bestbuy.com/identity/newAccount` 或任意 Best Buy 注册入口
2. 正常填写并提交表单
3. 不再出现 non ISO-8859-1 报错即表示生效

## 验证

打开任意 `https://www.bestbuy.com/*` 页面, 在控制台执行:

```js
window.__iso8859Fix
// 扩展: {version: "0.2.1"}
// 用户脚本: {version: "userscript-0.2.1"}
```

能看到版本号, 说明脚本已经在站点脚本之前注入

## 工作原理

脚本在 `document_start` 以页面主世界 (`world: MAIN` / `@grant none`) 执行, 早于 Best Buy 的站点脚本:

- 包装 `window.fetch`, `Headers`, `Request` 和 `XMLHttpRequest.setRequestHeader`
- 只在头值确实包含非 Latin-1 字符时清洗, 干净的值原样透传
- 清洗规则: 去掉非 ISO-8859-1 字符, 再清掉空括号, 例如 `GMT+0800 (中国标准时间)` 变成 `GMT+0800`

不改系统语言, 不绕过人机验证, 不修改 Best Buy 服务端

## 常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 控制台没有 `window.__iso8859Fix` | 脚本未启用, 或不在 bestbuy.com 域 | 在 Tampermonkey 或扩展管理页确认已启用 |
| 改了代码不生效 | 未打包扩展不会自动重载 | 在扩展管理页点该扩展的刷新按钮 |
| 扩展 ID 变了 | 未打包扩展的 ID 由目录路径哈希决定 | 正常现象, 不影响使用 |
| 换机器后失效 | 扩展没有跟过去 | 重新走一遍加载流程 |
| 安装页作者显示 `<未设置>`, 或版本还是旧的 | 拿到的是 CDN 缓存的旧文件 | 等几分钟再试, 或用带 commit 的固定链接重装; 已安装的脚本在管理面板里点更新 |
| 还是报错 | 站点脚本结构变了 | 提 issue, 附上控制台报错和 `window.__iso8859Fix` 的值 |
| 会绕过风控吗 | 不会 | 只清洗请求头里的非法字符, 不伪造指纹 |

## 本地开发

```bash
git clone https://github.com/lwmacct/261231-bestbuy-iso8859-fix.git
cd 261231-bestbuy-iso8859-fix/test
npm install
node repro.js        # 不加载扩展, 期望脏头值全部 throw
node repro.js --ext  # 加载扩展, 期望全部 ok 且头值被清洗
```

首次运行如果提示缺少浏览器:

```bash
npx playwright-core install chromium
```

## 目录结构

```
.
├── bestbuy-iso8859-fix.user.js   # Tampermonkey 用户脚本
├── extension/                    # Chrome/Edge MV3 扩展
│   ├── manifest.json
│   └── fix.js
├── docs/
│   └── root-cause.md             # 根因分析与验证记录
└── test/
    └── repro.js                  # 本地回归
```

## 免责声明

本项目与 Best Buy 无任何隶属, 背书或支持关系
这是一个独立的小工具, 只修改你浏览器里发往 `www.bestbuy.com` 的请求头
使用风险自负
站点结构可能随时变化, 本项目不保证持续可用

## 许可证

MIT © 2026 lwmacct
