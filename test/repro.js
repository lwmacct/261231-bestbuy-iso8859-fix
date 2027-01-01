// 本地回归: 起一个带严格 CSP 的页面, 复现 Best Buy 的报错, 再验证扩展是否修好
// 用法: node repro.js        # 不加载扩展, 期望全部 throw
//       node repro.js --ext  # 加载扩展, 期望全部 ok 且头值被清洗
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { chromium } = require('playwright-core');

const SRC = path.join(__dirname, '..', 'extension');
const PAGE = `<!doctype html><meta charset="utf-8"><script src="/page.js"></script>`;
const SCRIPT = `
window.__fixAtParse = window.__iso8859Fix ? window.__iso8859Fix.version : null;
(async () => {
  const sT = new Date().toString().match(/([A-Z]+[+-][0-9]+.*)/)[1];
  const body = JSON.stringify({ sT });
  const cases = {
    plainObject: () => fetch('/identity/api/plain', { method: 'POST', headers: { 'x-grid-b': body }, body: '{}' }),
    headersInstance: () => fetch('/identity/api/headers', { method: 'POST', headers: new Headers({ 'x-grid-b': body }), body: '{}' }),
    requestObject: () => fetch(new Request('/identity/api/request', { method: 'POST', headers: { 'x-grid-b': body }, body: '{}' })),
    cleanValue: () => fetch('/identity/api/clean', { method: 'POST', headers: { 'x-plain': 'ASCII-only' }, body: '{}' }),
    xhr: () => new Promise((resolve) => {
      const x = new XMLHttpRequest();
      x.open('POST', '/identity/api/xhr');
      x.setRequestHeader('x-grid-b', body);
      x.onloadend = () => resolve({ status: x.status });
      x.onerror = () => resolve({ status: 0 });
      x.send('{}');
    }),
  };
  window.__results = {};
  for (const [name, run] of Object.entries(cases)) {
    try {
      const r = await run();
      window.__results[name] = 'ok:' + (r && r.status);
    } catch (e) {
      window.__results[name] = 'throw:' + e.message;
    }
  }
})();
`;

const seen = {};
const server = http.createServer((req, res) => {
  if (req.url.startsWith('/identity/api/')) {
    const key = req.url.split('/').pop() || '';
    seen[key] = { gridb: req.headers['x-grid-b'] ?? null, plain: req.headers['x-plain'] ?? null };
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"ok":true}');
    return;
  }
  const isJs = req.url.endsWith('.js');
  res.writeHead(200, {
    'content-type': isJs ? 'application/javascript' : 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'self'; script-src 'self'; connect-src 'self'",
  });
  res.end(isJs ? SCRIPT : PAGE);
});

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  // 生产 manifest 只匹配 bestbuy.com, 本地测试复制一份并放宽 matches
  const EXT = fs.mkdtempSync(path.join(os.tmpdir(), 'iso8859-ext-'));
  const manifest = JSON.parse(fs.readFileSync(path.join(SRC, 'manifest.json'), 'utf8'));
  manifest.content_scripts[0].matches = ['http://127.0.0.1/*', 'https://www.bestbuy.com/*'];
  fs.writeFileSync(path.join(EXT, 'manifest.json'), JSON.stringify(manifest, null, 2));
  fs.copyFileSync(path.join(SRC, 'fix.js'), path.join(EXT, 'fix.js'));

  const useExt = process.argv.includes('--ext');
  const args = ['--no-sandbox', '--disable-dev-shm-usage', '--lang=zh-CN'];
  if (useExt) args.push(`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`);

  const ctx = await chromium.launchPersistentContext(path.join(os.tmpdir(), `iso8859-${Date.now()}`), {
    channel: 'chromium',
    headless: true,
    ignoreDefaultArgs: ['--disable-extensions'],
    args,
    locale: 'zh-CN',
    env: { ...process.env, LANG: 'zh_CN.UTF-8', LC_ALL: 'zh_CN.UTF-8' },
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.error('PAGEERROR:', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('CONSOLE:', m.text().slice(0, 200)); });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  const res = await page.evaluate(() => ({
    results: window.__results,
    fixAtParse: window.__fixAtParse,
    fix: window.__iso8859Fix ? window.__iso8859Fix.version : null,
    tz: new Date().toString().match(/([A-Z]+[+-][0-9]+.*)/)?.[1],
  }));

  if (!res.results) { console.error('NO RESULTS, body:', await page.evaluate(() => document.body.innerText.slice(0, 200))); await ctx.close(); server.close(); process.exit(2); }
  const gridb = Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, v.gridb]));
  const dirty = ['plainObject', 'headersInstance', 'requestObject', 'xhr'];
  const ok = useExt
    ? Object.values(res.results).every((v) => v.startsWith('ok:')) && Object.values(gridb).every((v) => v === null || !/[^\x00-\xff]/.test(v))
    : dirty.every((k) => res.results[k].startsWith('throw:')) && res.results.cleanValue.startsWith('ok:');
  console.log(JSON.stringify({ useExt, ...res, serverSawGridB: gridb, pass: ok }, null, 2));
  await ctx.close();
  server.close();
  process.exit(ok ? 0 : 1);
})();
