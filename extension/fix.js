// 页面主世界 (world: MAIN) 的 document_start 内容脚本, 早于站点脚本执行
// 站点 sc-grid 会把 new Date().toString() 的本地化时区名 (如 "(中国标准时间)")
// 塞进 x-grid-b 请求头, 而 HTTP 头值必须是 ISO-8859-1, 于是 fetch/Headers/Request 抛 TypeError
//
// 覆盖四条路径: fetch(url, init) 的 init.headers, fetch(Request), new Headers(), XMLHttpRequest
// 清洗只发生在头值确实含非 Latin-1 字符时, 干净的值原样透传
(() => {
  const BAD = /[^\x00-\xff]/;
  // 先去掉所有非 Latin-1 字符, 再清掉因此留下的空括号, "GMT+0800 (中国标准时间)" -> "GMT+0800"
  const strip = (v) => v.replace(/[^\x00-\xff]/g, '').replace(/\s*\(\s*\)/g, '').trim();
  const clean = (value) => (typeof value === 'string' && BAD.test(value) ? strip(value) : value);

  // 返回新的头集合, 不改动调用方传入的对象
  const sanitizeHeaders = (headers) => {
    if (!headers) return headers;
    if (headers instanceof Headers) {
      const out = new Headers();
      headers.forEach((v, k) => out.set(k, clean(v)));
      return out;
    }
    if (Array.isArray(headers)) {
      return headers.map((pair) => (pair && pair.length > 1 ? [pair[0], clean(pair[1])] : pair));
    }
    const out = {};
    for (const key of Object.keys(headers)) out[key] = clean(headers[key]);
    return out;
  };

  const needsCleaning = (headers) => {
    if (!headers) return false;
    if (headers instanceof Headers) {
      let hit = false;
      headers.forEach((v) => { if (BAD.test(v)) hit = true; });
      return hit;
    }
    if (Array.isArray(headers)) return headers.some((p) => p && p.length > 1 && BAD.test(String(p[1])));
    return Object.values(headers).some((v) => typeof v === 'string' && BAD.test(v));
  };

  // 包一层 Headers 构造器: new Headers({bad}) 本身就会抛, 必须在构造前清洗
  const OrigHeaders = window.Headers;
  function Headers(init) { return new OrigHeaders(sanitizeHeaders(init)); }
  Headers.prototype = OrigHeaders.prototype;
  Object.defineProperty(Headers, 'name', { value: 'Headers' });
  window.Headers = Headers;

  // 同理包一层 Request 构造器, 顺带覆盖 fetch(new Request(...)) 这条路径
  const OrigRequest = window.Request;
  function Request(input, init) {
    if (init && init.headers) init = { ...init, headers: sanitizeHeaders(init.headers) };
    return new OrigRequest(input, init);
  }
  Request.prototype = OrigRequest.prototype;
  Object.defineProperty(Request, 'name', { value: 'Request' });
  window.Request = Request;

  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      if (init && needsCleaning(init.headers)) init = { ...init, headers: sanitizeHeaders(init.headers) };
    } catch (e) { /* 清洗失败不阻断原调用 */ }
    return origFetch.call(this, input, init);
  };

  const origSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;
  XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    try { value = clean(value); } catch (e) { /* 同上 */ }
    return origSetRequestHeader.call(this, name, value);
  };

  window.__iso8859Fix = { version: '0.2.1' };
})();
