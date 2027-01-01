// ==UserScript==
// @name         Best Buy ISO-8859-1 Header Fix
// @namespace    https://github.com/lwmacct/261231-bestbuy-iso8859-fix
// @author       lwmacct
// @version      0.2.1
// @description  清洗 fetch/XHR 请求头里的非 ISO-8859-1 字符, 修掉 zh-CN 环境下 Best Buy 注册报错
// @match        https://www.bestbuy.com/*
// @run-at       document-start
// @grant        none
// @license      MIT
// @homepageURL  https://github.com/lwmacct/261231-bestbuy-iso8859-fix
// @supportURL   https://github.com/lwmacct/261231-bestbuy-iso8859-fix/issues
// @downloadURL  https://raw.githubusercontent.com/lwmacct/261231-bestbuy-iso8859-fix/main/bestbuy-iso8859-fix.user.js
// @updateURL    https://raw.githubusercontent.com/lwmacct/261231-bestbuy-iso8859-fix/main/bestbuy-iso8859-fix.user.js
// ==/UserScript==

(() => {
  const BAD = /[^\x00-\xff]/;
  const strip = (v) => v.replace(/[^\x00-\xff]/g, '').replace(/\s*\(\s*\)/g, '').trim();
  const clean = (value) => (typeof value === 'string' && BAD.test(value) ? strip(value) : value);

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

  const OrigHeaders = window.Headers;
  function Headers(init) { return new OrigHeaders(sanitizeHeaders(init)); }
  Headers.prototype = OrigHeaders.prototype;
  Object.defineProperty(Headers, 'name', { value: 'Headers' });
  window.Headers = Headers;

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

  window.__iso8859Fix = { version: 'userscript-0.2.1' };
})();
