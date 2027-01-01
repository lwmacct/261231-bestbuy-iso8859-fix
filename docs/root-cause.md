# Best Buy 注册报 non ISO-8859-1 的分析与解决

## 现象

在中文系统上打开 `https://www.bestbuy.com/identity/newAccount?token=...`, 页面能正常渲染, 但点 "Create an Account" 后表单弹出一个红色 alert:

```
Failed to execute 'fetch' on 'Window': Failed to read the 'headers' property from 'RequestInit': String contains non ISO-8859-1 code point.
```

注册请求根本没有发出去, 页面上也看不到任何网络层面的失败

## 结论

不是 Best Buy 服务端的问题, 也不是网络问题; 是站点自带的反爬脚本 `sc-grid` 在中文语言环境下把本地化的时区名塞进了 HTTP 请求头, 而请求头只允许 ISO-8859-1 字符, `fetch()` 在真正发请求之前就同步抛出了 `TypeError`

## 根因链路

### 1. fetch 被站点重写

`sc-react-sign-on` 的 vendor 包 `vendors-common-c98e953c13916692097577b87acd1240.js` 里打入了 `sc-grid/src/bootstrap.js`, 它用下面的逻辑包装了 `window.fetch` (简化示意, 原码是压缩后的):

```js
// 只要请求路径以 /identity 开头 (排除 /api/csiservice), 就附加两个头
if (path.startsWith("/identity") && path.indexOf("/api/csiservice") === -1) {
  headers["x-grid"] = encryptedGrid;          // RSA 加密后的指纹
  headers["x-grid-b"] = JSON.stringify(grid); // 明文指纹
  return fetch(input, init);
}
```

### 2. 指纹里混进了本地化时区名

`x-grid-b` 的内容由 `sc-grid` 的 `im()` 生成, 其中 `sT` 字段的取值方式是:

```js
var f = function () {
  return (new Date).toString().match(/([A-Z]+[+-][0-9]+.*)/)[1];
};
```

在英文环境下 `new Date().toString()` 返回:

```
Thu Dec 31 2026 13:17:23 GMT+0800 (China Standard Time)
```

在中文环境下返回:

```
Thu Dec 31 2026 13:17:23 GMT+0800 (中国标准时间)
```

正则取到的 `sT` 就是 `GMT+0800 (中国标准时间)`, 里面含 `中` (码点 20013)

### 3. HTTP 头不允许非 Latin-1 字符

`fetch()` 的 `headers` 值按 Fetch 规范是 ByteString, 码点必须 `<= 0xFF`; 中文越界, Chrome 在读取 `RequestInit.headers` 时直接抛:

```
TypeError: Failed to execute 'fetch' on 'Window':
  Failed to read the 'headers' property from 'RequestInit':
  String contains non ISO-8859-1 code point.
```

站点把这个异常捕获后渲染成 alert, 于是表现为"页面报错, 注册不了"

## 现场证据

给 `window.fetch` 打桩后, 提交表单时抓到的头值结构如下 (设备相关值已脱敏):

```json
{
  "gCV": "<GPU vendor>",
  "gCN": "<GPU renderer>",
  "aB": "<audio fingerprint>",
  "sR": "<screen resolution>",
  "sL": "zh-CN",
  "sF": "<font hash>",
  "sFC": 82,
  "sT": "GMT+0800 (中国标准时间)"
}
```

调用栈:

```
at window.fetch (<anonymous>)
at https://www.bestbuy.com/~assets/bby/_com/sc-react-sign-on/dist/vendors/vendors-common-c98e953c13916692097577b87acd1240.js:2:73361
```

字段含义: `gCV` 显卡厂商, `gCN` 显卡名, `aB` 音频指纹, `sR` 屏幕分辨率, `sL` 语言, `sF` 字体, `sFC` 字体数量, `sT` 时区字符串

## 为什么只在提交时才炸

`x-grid-b` 的值来自一个异步 Promise, 页面刚打开时它还没 resolve, 早期请求不带这个头; 等指纹计算完成后, 后续所有 `/identity/*` 请求都会带上, 所以直到点击提交才暴露

这也解释了为什么"打开页面时看起来一切正常"

## 复现步骤

1. 准备一个 `navigator.language` 为 `zh-CN` 的 Chrome 或 Edge 环境 (普通浏览器, 或 Playwright MCP 通过 `--cdp-endpoint` 附着的 Chrome)
2. 打开 `https://www.bestbuy.com/identity/newAccount?token=...`
3. 填完表单, 点击 "Create an Account"
4. 页面弹出上述 alert

验证语言环境是否命中:

```js
new Date().toString()
// "Thu Dec 31 2026 13:17:23 GMT+0800 (中国标准时间)" 即命中
```

## 解决方案

### 方案一: 浏览器扩展 (已采用, 时序最稳)

`extension/` 里的 MV3 扩展以 `world: MAIN` + `document_start` 注入, 在站点脚本之前包住 `fetch`, `Headers`, `Request` 和 `XMLHttpRequest.setRequestHeader`, 只在头值确实含非 Latin-1 字符时改写

相比全局补丁, 它把影响面收在 `https://www.bestbuy.com/*`, 干净的头值原样透传; 加载步骤见 [extension/README.md](../extension/README.md)

选它而不是改 MCP 配置, 是因为扩展装在 Chrome 里, 与 MCP 的启动参数解耦, 换客户端不用重配

### 方案二: Tampermonkey 用户脚本 (已验证)

[bestbuy-iso8859-fix.user.js](../bestbuy-iso8859-fix.user.js) 是同一套逻辑的用户脚本版本:

```
// @match        https://www.bestbuy.com/*
// @run-at       document-start
// @grant        none
```

`@grant none` 让脚本跑在页面主世界, 才能改到站点真正调用的 `window.fetch`; `@run-at document-start` 保证早于站点脚本

真机验证: 提交后 `POST /identity/createAccount` 返回 200, 出站 `x-grid-b` 为 `{"sT":"GMT+0800", ...}`, 页面无 alert, 按钮正常恢复可用

代价是注入时机由 Tampermonkey 的内容脚本决定, 比浏览器原生注入的扩展晚一点, 但仍早于站点脚本

### 方案三: MCP initScript 补丁 (不装扩展时的替代)

Playwright MCP 的 `browser.initScript` 会挂到 context 上, 在页面脚本执行前运行, 对 CDP 附着的默认 context 同样有效

补丁内容与扩展的 `fix.js` 不同: 它直接清洗 `Date.prototype.toString` 的返回值, 作用域是整个 context, 不限于 bestbuy.com

```js
// Chrome 在 zh-CN 等语言下, Date#toString() 会返回本地化的时区名, 例如
//   "Thu Dec 31 2026 13:17:23 GMT+0800 (中国标准时间)"
// Best Buy 的 sc-grid 会把这个值塞进 x-grid-b 请求头, 而 HTTP 头值只允许 ISO-8859-1,
// 于是 fetch() 抛出 "String contains non ISO-8859-1 code point";
// 这里把结尾括号里的非 ASCII 时区名去掉, 让它退化成 "GMT+0800"
(() => {
  const orig = Date.prototype.toString;
  Date.prototype.toString = function () {
    const s = orig.call(this);
    return s.replace(/\([^)]*\)$/, (m) => (/[^\x00-\xff]/.test(m) ? '' : m));
  };
})();
```

接入方式一, 直接写进 MCP 启动参数:

```toml
# ~/.codex/config.toml
[mcp_servers.playwright]
args = ["-y", "@playwright/mcp@latest",
        "--cdp-endpoint=http://127.0.0.1:9222",
        "--init-script", "/path/to/fix-date-tz.js"]
```

接入方式二, 用 MCP 配置文件:

```json
{
  "browser": {
    "cdpEndpoint": "http://127.0.0.1:9222",
    "initScript": ["fix-date-tz.js"]
  }
}
```

```toml
[mcp_servers.playwright]
args = ["-y", "@playwright/mcp@latest", "--config", "/path/to/config.json"]
```

代价是每个 MCP 客户端都要配一遍, 换机器也要重配

### 方案四: 换成英文浏览器环境

把系统语言改成英文, 或者不用 CDP 而让 MCP 自己启动浏览器, 并在配置里指定:

```json
{
  "browser": {
    "browserName": "chromium",
    "contextOptions": { "locale": "en-US" }
  }
}
```

代价是会丢掉当前 Chrome 的登录态和 cookie, 对需要已有会话的场景不合适

### 方案五: 清洗 fetch 的 header (早期评估为不推荐)

包一层 `window.fetch`, 把所有头值里的非 Latin-1 字符替换掉; 全局做副作用太大, 但限定在单个站点并只改脏值之后, 就是方案一采用的做法

## 踩坑记录

### contextOptions 在 CDP 模式下不生效

`@playwright/mcp` 的源码里, 附着已有浏览器时的逻辑是:

```js
if (!browser.contexts().length) await browser.newContext(config.browser.contextOptions);
```

连上已经开着的 Chrome 时, `browser.contexts()` 里已经有默认 context, `newContext` 根本不会执行; 所以 `browser.contextOptions.locale` 在 `--cdp-endpoint` 模式下是空配置

### --lang 改不动 ICU 默认 locale

在 Linux Chromium 上实测 (`chromium_headless_shell` 1259):

| 环境 | navigator.language | Date#toString |
| --- | --- | --- |
| `LANG=C.UTF-8` | en-US | `... GMT+0800 (China Standard Time)` |
| `LANG=zh_CN.UTF-8` | zh-CN | `... GMT+0800 (中国标准时间)` |
| `LANG=zh_CN.UTF-8` + `--lang=en-US` | zh-CN | `... GMT+0800 (中国标准时间)` |

时区名跟随系统 `LANG`, `--lang` 无效; 真正能改的是渲染进程的 locale override (Playwright 的 `contextOptions.locale` 走 `Emulation.setLocaleOverride`, 实测切到 `en-US` 后时区名变成 ASCII)

## 验证结果

### 本地回归

`test/repro.js` 用带严格 CSP 的本地页面复现同一条报错, 并覆盖四条脏路径和一条干净路径:

| 场景 | 不装扩展 | 装扩展 |
| --- | --- | --- |
| `fetch(url, {headers})` | throw | ok, 头值清洗为 `GMT+0800` |
| `fetch(new Request(...))` | 构造期 throw | ok |
| `new Headers({bad})` | 构造期 throw | ok |
| `XMLHttpRequest.setRequestHeader` | throw | ok |
| 干净的头值 | ok | ok, 原样透传 |

### 真机

2026-12-31 在 macOS Chrome (Playwright MCP 经 CDP 附着) 上验证:

- 页面 `window.__iso8859Fix` 为 `{version: "0.2.1"}`, 同页 `new Date().toString()` 仍是 `(中国标准时间)`, 说明只清洗了头, 没动语言环境
- 提交后 `alerts: []`, 不再有 non ISO-8859-1 报错
- 出站 `x-grid-b` 为 `{"sT":"GMT+0800", ...}`, `sL` 仍是 `zh-CN`
- `POST /identity/createAccount` 返回 200, 服务端回 `CIA_CA_002` (邮箱已注册), 说明请求已正常到达
- 首次验证时账号创建成功, 页面跳到 `https://www.bestbuy.com/customer/myaccount` 并显示已登录用户名

## 附: 无关噪音

控制台里还有两个 404, 是 Best Buy 自己的资源缺失, 与本问题无关:

- `~/_assets/bby/_com/sc-react-sign-on/dist/609/609-bundle.js`
- `/federation/platformContainer.11.20.10.js`
