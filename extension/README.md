# ISO-8859-1 Header Fix (扩展)

MV3 扩展, 修掉 Best Buy 注册在 zh-CN 环境下的 non ISO-8859-1 报错; 完整安装与验证步骤见根目录 [README.md](../README.md)

## 权限与匹配范围

- 只匹配 `https://www.bestbuy.com/*`
- 不申请 `host_permissions`, `cookies`, `storage` 等额外权限
- 内容脚本以 `world: MAIN` + `document_start` 注入, 早于站点脚本执行

## 加载

1. 打开 `chrome://extensions` (Edge 用 `edge://extensions`)
2. 右上角打开开发者模式
3. 点 "加载已解压的扩展程序", 选择本目录 (`extension/`)

未打包扩展的 ID 由目录路径哈希决定, 每台机器不同, 属正常现象

## 验证

打开 `https://www.bestbuy.com/*`, 控制台执行:

```js
window.__iso8859Fix
// {version: "0.2.1"}
```

有版本号说明内容脚本已在 `document_start` 注入主世界

## 更新

改完 `fix.js` 后, 在扩展管理页点该扩展的刷新按钮; 未打包扩展不会自动重载

## 卸载

在扩展管理页点移除, 无残留配置

## 为什么不用 .crx

macOS 上从 Chrome 44 起禁用了拖拽安装 `.crx`, 只能靠企业策略或 Chrome Web Store 分发; 自用场景下未打包目录最省事, 且重启 Chrome 后依然保留
