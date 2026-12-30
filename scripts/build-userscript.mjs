/**
 * 生成油猴脚本 apiplayer.user.js（自包含：内嵌完整 ApiPlayer 页面，无需部署、无需安装扩展）。
 *
 * 原理：
 *   1. 把 extension/ 的构建产物（index.html + app.js + vendor 下的 alpine/hls/artplayer/tailwind）
 *      内联成一份可独立运行的 HTML；
 *   2. 在 HTML 头部注入桥接引导脚本：内嵌页通过 parent.__apiplayerBridge 复用宿主页油猴脚本的
 *      GM 存储（localStorage 代理，跨站点共享同一份数据）与 GM_xmlhttpRequest（跨域请求不受 CORS 限制）；
 *   3. 把 HTML 以 gzip + base64 压缩后写入用户脚本，运行时用 DecompressionStream 解压，
 *      在 Shadow DOM 全屏浮层的 iframe 中加载。
 *
 * 用法：node scripts/build-userscript.mjs  或  pnpm build:userscript
 * 输出：仓库根目录 apiplayer.user.js（已提交，CI 通过 check:artifacts 校验其与构建输出一致）
 *
 * 依赖输入（均已提交，构建无需联网）：
 *   extension/index.html、extension/app.js、extension/vendor/{alpine,hls,artplayer}.js、extension/vendor/tailwind.css
 * 修改页面逻辑请改 worker.js，然后依次执行 pnpm build:extension 与 pnpm build:userscript。
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const USERSCRIPT_FILENAME = 'apiplayer.user.js';
export const REPO_URL = 'https://github.com/ccysb/ApiPlayer';
export const RAW_URL = 'https://raw.githubusercontent.com/ccysb/ApiPlayer/main/apiplayer.user.js';

const ICON_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="#7c3aed"/><path d="M25 18v28l23-14z" fill="#fff"/></svg>';

/** 统一为 LF，避免 Windows 检出（autocrlf）与 Linux 构建产物不一致 */
function readText(rel) {
    return fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
}

function safeInlineScript(code) {
    return code.replace(/<\/script/gi, '<\\/script');
}

function safeInlineStyle(css) {
    return css.replace(/<\/style/gi, '<\\/style');
}

/**
 * 注入内嵌页头部的桥接引导脚本：仅在由油猴脚本浮层打开（存在 parent.__apiplayerBridge）时生效；
 * 独立打开该 HTML（无桥）时不做任何改写，回退浏览器原生 localStorage / fetch。
 */
const BRIDGE_BOOTSTRAP = `
(function () {
  var B = null;
  try {
    if (window.parent && window.parent !== window) B = window.parent.__apiplayerBridge || null;
    if (!B && window.opener) B = window.opener.__apiplayerBridge || null;
  } catch (e) { B = null; }
  if (!B) return;
  try { window.__API_PLAYER_DIRECT__ = true; } catch (e) {}
  try {
    var LS = {
      getItem: function (k) { var v = B.storageGet(String(k)); return v === null || v === undefined ? null : String(v); },
      setItem: function (k, v) { B.storageSet(String(k), String(v)); },
      removeItem: function (k) { B.storageDel(String(k)); },
      clear: function () { B.storageClear(); },
      key: function (i) { try { var ks = JSON.parse(B.storageKeys()); return (i >= 0 && i < ks.length) ? ks[i] : null; } catch (e) { return null; } },
      get length() { try { return JSON.parse(B.storageKeys()).length; } catch (e) { return 0; } }
    };
    Object.defineProperty(window, 'localStorage', { configurable: true, get: function () { return LS; } });
  } catch (e) {}
  try {
    var nativeFetch = window.fetch ? window.fetch.bind(window) : null;
    window.fetch = function (input, init) {
      init = init || {};
      var url = typeof input === 'string' ? input : ((input && input.url) || '');
      if (!/^https?:\\/\\//i.test(url)) {
        return nativeFetch ? nativeFetch(input, init) : Promise.reject(new Error('fetch unavailable'));
      }
      return new Promise(function (resolve, reject) {
        var headers = {};
        try {
          if (init.headers) {
            if (typeof init.headers.forEach === 'function') init.headers.forEach(function (v, k) { headers[k] = v; });
            else if (Array.isArray(init.headers)) init.headers.forEach(function (h) { headers[h[0]] = h[1]; });
            else Object.keys(init.headers).forEach(function (k) { headers[k] = init.headers[k]; });
          }
        } catch (e) {}
        var body = init.body;
        if (body !== undefined && body !== null && typeof body !== 'string') { try { body = String(body); } catch (e) { body = null; } }
        var req = { method: String(init.method || 'GET').toUpperCase(), url: url, headers: headers, body: body == null ? null : body };
        B.xhr(JSON.stringify(req), function (raw) {
          var r;
          try { r = JSON.parse(String(raw)); } catch (e) { reject(new Error('ApiPlayer 桥接响应解析失败')); return; }
          if (!r || !r.ok) { reject(new Error((r && r.error) || '网络请求失败')); return; }
          var status = r.status || 200;
          var noBody = status === 204 || status === 205 || status === 304;
          try {
            resolve(new Response(noBody ? null : (r.responseText || ''), {
              status: status,
              statusText: r.statusText || '',
              headers: { 'Content-Type': 'application/json; charset=utf-8' }
            }));
          } catch (e) { reject(new Error('构造响应失败：' + (e && e.message ? e.message : e))); }
        });
      });
    };
  } catch (e) {}
})();
`.trim();

/**
 * 把扩展构建产物内联为一份可独立运行的单文件 HTML。
 * - tailwind.css → <style>
 * - hls.js / artplayer.js 原位内联（原为同步脚本）
 * - app.js 原位内联；alpine.js 原为 defer，改为紧跟在 app.js 之后内联，保持「先注册 alpine:init、再启动 Alpine」的顺序
 */
export function buildStandaloneHtml() {
    let html = readText('extension/index.html');
    const css = safeInlineStyle(readText('extension/vendor/tailwind.css'));
    const alpine = safeInlineScript(readText('extension/vendor/alpine.js'));
    const hls = safeInlineScript(readText('extension/vendor/hls.js'));
    const artplayer = safeInlineScript(readText('extension/vendor/artplayer.js'));
    const app = safeInlineScript(readText('extension/app.js'));

    function replaceOnce(pattern, replacement, label) {
        if (!pattern.test(html)) {
            throw new Error(`extension/index.html 中未找到 ${label}，请先运行 pnpm build:extension`);
        }
        // 使用函数替换，避免 vendor 代码里的 $& / $1 等被当作替换模式展开
        html = html.replace(pattern, () => replacement);
    }

    replaceOnce(/<link rel="stylesheet" href="vendor\/tailwind\.css">/, '<style>\n' + css + '\n</style>', 'tailwind.css 引用');
    replaceOnce(/\s*<script src="vendor\/alpine\.js" defer><\/script>/, '', 'alpine.js 引用');
    replaceOnce(/<script src="vendor\/hls\.js"><\/script>/, '<script>\n' + hls + '\n</script>', 'hls.js 引用');
    replaceOnce(/<script src="vendor\/artplayer\.js"><\/script>/, '<script>\n' + artplayer + '\n</script>', 'artplayer.js 引用');
    replaceOnce(
        /<script src="app\.js"><\/script>/,
        '<script>\n' + app + '\n</script>\n<script>\n' + alpine + '\n</script>',
        'app.js 引用'
    );
    replaceOnce(/<head>/, '<head>\n<script>\n' + BRIDGE_BOOTSTRAP + '\n</script>', '<head> 标签');

    // 自包含校验：不应再残留任何外部本地引用
    for (const leftover of ['vendor/tailwind.css', 'vendor/alpine.js', 'vendor/hls.js', 'vendor/artplayer.js', '"app.js"']) {
        if (html.includes(leftover)) throw new Error(`内联后仍残留引用：${leftover}`);
    }
    return html;
}

/** 生成完整的 apiplayer.user.js 文本 */
export function buildUserscript() {
    const pkg = JSON.parse(readText('package.json'));
    const version = pkg.version;
    const html = buildStandaloneHtml();
    const gz = zlib.gzipSync(Buffer.from(html, 'utf8'), { level: 9 });
    const b64 = gz.toString('base64');
    const icon = 'data:image/svg+xml;base64,' + Buffer.from(ICON_SVG, 'utf8').toString('base64');

    const meta = [
        '// ==UserScript==',
        '// @name         ApiPlayer - CMS 聚合播放器',
        '// @namespace    ' + REPO_URL,
        '// @version      ' + version,
        '// @description  免部署、免扩展：在任意网页一键打开 ApiPlayer 聚合播放器（多 CMS 源聚合 / HLS.js 与 ArtPlayer 双内核 / 收藏历史 / Gist 同步），数据保存在脚本存储中',
        '// @author       ccysb',
        '// @homepageURL  ' + REPO_URL,
        '// @supportURL   ' + REPO_URL + '/issues',
        '// @updateURL    ' + RAW_URL,
        '// @downloadURL  ' + RAW_URL,
        '// @source       ' + REPO_URL,
        '// @license      MIT',
        '// @icon         ' + icon,
        '// @match        *://*/*',
        '// @noframes',
        '// @grant        GM_xmlhttpRequest',
        '// @grant        GM_getValue',
        '// @grant        GM_setValue',
        '// @grant        GM_deleteValue',
        '// @grant        GM_listValues',
        '// @grant        GM_registerMenuCommand',
        '// @grant        GM_openInTab',
        '// @grant        unsafeWindow',
        '// @connect      *',
        '// @run-at       document-idle',
        '// ==/UserScript=='
    ].join('\n');

    const runtime = RUNTIME.replace('__APP_HTML_GZ__', () => b64);
    return meta + '\n\n' + runtime.trim() + '\n';
}

/**
 * 油猴脚本运行时主体（不含 metadata 块）。
 * 注意：此模板用 String.raw 书写，内部不要出现反引号与 ${}。
 * 占位符 __APP_HTML_GZ__ 会被替换为 gzip+base64 的内嵌页面。
 */
const RUNTIME = String.raw`
(function () {
  'use strict';

  // ===== 由 scripts/build-userscript.mjs 注入：gzip + base64 的自包含 ApiPlayer 页面 =====
  var APP_HTML_GZ = '__APP_HTML_GZ__';

  var BRIDGE_KEY = '__apiplayerBridge';
  var LS_PREFIX = 'ls:';
  var POS_KEY = 'ui:pos';
  var HIDE_KEY = 'ui:hidden';
  var REPO_URL = 'https://github.com/ccysb/ApiPlayer';

  var overlayHost = null;
  var overlayUrl = '';
  var keyHandler = null;
  var htmlPromise = null;

  // ---------- GM 存储 + GM_xmlhttpRequest 桥：供内嵌的 ApiPlayer 页面调用 ----------
  // 内嵌页是宿主页同源的 blob iframe，直接访问 parent.__apiplayerBridge；
  // 进出沙箱的复合数据统一用 JSON 字符串传递，兼容 Tampermonkey / Violentmonkey。
  function lsKey(k) { return LS_PREFIX + String(k); }

  var bridge = {
    version: 1,
    storageGet: function (k) {
      try { var v = GM_getValue(lsKey(k), null); return (v === undefined) ? null : v; } catch (e) { return null; }
    },
    storageSet: function (k, v) {
      try { GM_setValue(lsKey(k), String(v)); } catch (e) {}
    },
    storageDel: function (k) {
      try { GM_deleteValue(lsKey(k)); } catch (e) {}
    },
    storageKeys: function () {
      try {
        var all = (typeof GM_listValues === 'function') ? GM_listValues() : [];
        var out = [];
        for (var i = 0; i < all.length; i++) {
          var n = String(all[i]);
          if (n.indexOf(LS_PREFIX) === 0) out.push(n.slice(LS_PREFIX.length));
        }
        return JSON.stringify(out);
      } catch (e) { return '[]'; }
    },
    storageClear: function () {
      try {
        var all = (typeof GM_listValues === 'function') ? GM_listValues() : [];
        for (var i = 0; i < all.length; i++) {
          var n = String(all[i]);
          if (n.indexOf(LS_PREFIX) === 0) GM_deleteValue(n);
        }
      } catch (e) {}
    },
    xhr: function (reqJson, cb) {
      var req = null;
      try { req = JSON.parse(String(reqJson)); } catch (e) { req = null; }
      if (!req || !req.url) {
        try { cb(JSON.stringify({ ok: false, error: 'ApiPlayer 桥接请求参数无效' })); } catch (e2) {}
        return;
      }
      var called = false;
      function done(obj) {
        if (called) return;
        called = true;
        try { cb(JSON.stringify(obj)); } catch (e) {}
      }
      try {
        GM_xmlhttpRequest({
          method: req.method || 'GET',
          url: req.url,
          headers: req.headers || {},
          data: (req.body === null || req.body === undefined) ? undefined : req.body,
          timeout: 30000,
          onload: function (res) {
            done({ ok: true, status: res.status || 0, statusText: res.statusText || '', responseText: res.responseText || '' });
          },
          onerror: function () { done({ ok: false, error: 'GM_xmlhttpRequest 网络请求失败' }); },
          ontimeout: function () { done({ ok: false, error: 'GM_xmlhttpRequest 请求超时（30 秒）' }); },
          onabort: function () { done({ ok: false, error: 'GM_xmlhttpRequest 请求已取消' }); }
        });
      } catch (e) {
        done({ ok: false, error: 'GM_xmlhttpRequest 调用失败：' + (e && e.message ? e.message : e) });
      }
    }
  };
  try { unsafeWindow[BRIDGE_KEY] = bridge; } catch (e) {}

  // ---------- 内嵌页面解压（首次打开时执行，之后复用） ----------
  function getAppHtml() {
    if (htmlPromise) return htmlPromise;
    htmlPromise = new Promise(function (resolve, reject) {
      try {
        if (typeof DecompressionStream !== 'function') {
          reject(new Error('当前浏览器不支持 DecompressionStream，请升级到较新版本的 Chrome / Edge / Firefox'));
          return;
        }
        var bin = atob(APP_HTML_GZ);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        new Response(stream).text().then(resolve, reject);
      } catch (e) { reject(e); }
    });
    return htmlPromise;
  }

  // ---------- 全屏浮层：Shadow DOM 隔离宿主页样式，内部 iframe 加载 ApiPlayer ----------
  function closePlayer() {
    if (keyHandler) { try { document.removeEventListener('keydown', keyHandler, true); } catch (e) {} keyHandler = null; }
    if (overlayHost) { try { overlayHost.remove(); } catch (e) {} overlayHost = null; }
    if (overlayUrl) {
      var u = overlayUrl;
      overlayUrl = '';
      setTimeout(function () { try { URL.revokeObjectURL(u); } catch (e) {} }, 100);
    }
  }

  function mountOverlay(blobUrl) {
    var host = document.createElement('div');
    host.id = 'apiplayer-overlay-host';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:block;';
    var shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    shadow.innerHTML = [
      '<style>',
      '*{box-sizing:border-box}',
      '.wrap{position:fixed;inset:0;display:flex;flex-direction:column;background:#0b0b12;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}',
      '.bar{height:36px;flex:0 0 36px;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 8px 0 12px;background:#111827;color:#e5e7eb;font-size:13px;line-height:1;border-bottom:1px solid #1f2937}',
      '.brand{display:flex;align-items:center;gap:8px;font-weight:600;min-width:0}',
      '.dot{width:18px;height:18px;border-radius:6px;background:linear-gradient(135deg,#8b5cf6,#6d28d9);display:flex;align-items:center;justify-content:center;flex:0 0 18px}',
      '.dot svg{width:10px;height:10px;fill:#fff;margin-left:1px}',
      '.tip{color:#9ca3af;font-weight:400;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.actions{display:flex;align-items:center;gap:6px;flex:0 0 auto}',
      '.btn{appearance:none;border:0;cursor:pointer;height:26px;padding:0 10px;border-radius:7px;font-size:12px;line-height:1;color:#e5e7eb;background:#1f2937;font-family:inherit}',
      '.btn:hover{background:#374151}',
      '.btn.close:hover{background:#dc2626;color:#fff}',
      '.frame{flex:1 1 auto;width:100%;height:100%;border:0;display:block;background:#fff}',
      '</style>',
      '<div class="wrap">',
      '  <div class="bar">',
      '    <div class="brand"><span class="dot"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span><span>ApiPlayer</span><span class="tip">油猴脚本模式 · 数据保存在脚本存储中 · Esc 关闭</span></div>',
      '    <div class="actions">',
      '      <button type="button" class="btn" data-act="reload" title="重新加载 ApiPlayer">刷新</button>',
      '      <button type="button" class="btn close" data-act="close" title="关闭（Esc）">关闭</button>',
      '    </div>',
      '  </div>',
      '  <iframe class="frame" allow="autoplay; fullscreen; picture-in-picture; encrypted-media; clipboard-write" allowfullscreen></iframe>',
      '</div>'
    ].join('');
    var iframe = shadow.querySelector('.frame');
    iframe.src = blobUrl;
    shadow.querySelector('[data-act="close"]').addEventListener('click', closePlayer);
    shadow.querySelector('[data-act="reload"]').addEventListener('click', function () {
      try { iframe.src = 'about:blank'; } catch (e) {}
      setTimeout(function () { try { iframe.src = blobUrl; } catch (e) {} }, 30);
    });
    (document.body || document.documentElement).appendChild(host);
    overlayHost = host;
    overlayUrl = blobUrl;
    keyHandler = function (e) { if (e.key === 'Escape' || e.keyCode === 27) closePlayer(); };
    document.addEventListener('keydown', keyHandler, true);
  }

  function openPlayer() {
    if (overlayHost && overlayHost.isConnected) return;
    getAppHtml().then(function (html) {
      if (overlayHost && overlayHost.isConnected) return;
      var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      mountOverlay(URL.createObjectURL(blob));
    }, function (err) {
      alert('ApiPlayer 启动失败：' + (err && err.message ? err.message : err));
    });
  }

  // ---------- 悬浮按钮（可拖动，位置与显隐记在脚本存储中） ----------
  function isHidden() {
    try { return GM_getValue(HIDE_KEY, false) === true; } catch (e) { return false; }
  }
  function setHidden(v) {
    try { GM_setValue(HIDE_KEY, !!v); } catch (e) {}
  }
  function clampPos(pos) {
    var size = 44;
    var maxL = Math.max(0, (window.innerWidth || 0) - size);
    var maxT = Math.max(0, (window.innerHeight || 0) - size);
    return { left: Math.max(0, Math.min(pos.left, maxL)), top: Math.max(0, Math.min(pos.top, maxT)) };
  }
  function createLauncher() {
    if (isHidden()) return;
    if (document.getElementById('apiplayer-launcher-host')) return;
    var host = document.createElement('div');
    host.id = 'apiplayer-launcher-host';
    host.style.cssText = 'position:fixed;z-index:2147483646;right:16px;bottom:16px;width:44px;height:44px;';
    var saved = null;
    try { saved = JSON.parse(GM_getValue(POS_KEY, 'null')); } catch (e) { saved = null; }
    if (saved && typeof saved.left === 'number' && typeof saved.top === 'number') {
      var p = clampPos(saved);
      host.style.left = p.left + 'px';
      host.style.top = p.top + 'px';
      host.style.right = 'auto';
      host.style.bottom = 'auto';
    }
    var shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
    shadow.innerHTML = [
      '<style>',
      ':host{all:initial}',
      '.ap-btn{width:44px;height:44px;border:0;border-radius:50%;cursor:pointer;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#8b5cf6,#6d28d9);box-shadow:0 6px 18px rgba(109,40,217,.45);opacity:.82;transition:opacity .18s ease,transform .18s ease;padding:0;margin:0;touch-action:none;user-select:none;-webkit-user-select:none}',
      '.ap-btn:hover{opacity:1;transform:scale(1.06)}',
      '.ap-btn:active{transform:scale(.96)}',
      '.ap-btn svg{width:22px;height:22px;fill:#fff;margin-left:2px;pointer-events:none;display:block}',
      '</style>',
      '<button class="ap-btn" type="button" title="打开 ApiPlayer（可拖动）" aria-label="打开 ApiPlayer"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></button>'
    ].join('');
    var btn = shadow.querySelector('.ap-btn');
    var drag = null;
    btn.addEventListener('pointerdown', function (e) {
      if (e.button !== undefined && e.button !== 0) return;
      var rect = host.getBoundingClientRect();
      drag = { sx: e.clientX, sy: e.clientY, l0: rect.left, t0: rect.top, moved: false };
      try { btn.setPointerCapture(e.pointerId); } catch (err) {}
    });
    btn.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
      drag.moved = true;
      var p = clampPos({ left: drag.l0 + dx, top: drag.t0 + dy });
      host.style.left = p.left + 'px';
      host.style.top = p.top + 'px';
      host.style.right = 'auto';
      host.style.bottom = 'auto';
    });
    function endDrag() {
      if (!drag) return;
      var moved = drag.moved;
      drag = null;
      if (!moved) { openPlayer(); return; }
      var rect = host.getBoundingClientRect();
      try { GM_setValue(POS_KEY, JSON.stringify({ left: Math.round(rect.left), top: Math.round(rect.top) })); } catch (e) {}
    }
    btn.addEventListener('pointerup', endDrag);
    btn.addEventListener('pointercancel', function () { drag = null; });
    btn.addEventListener('click', function (e) { if (e.detail === 0) openPlayer(); }); // 键盘回车触发
    (document.body || document.documentElement).appendChild(host);
    window.addEventListener('resize', function () {
      var el = document.getElementById('apiplayer-launcher-host');
      if (!el || el.style.left === '') return;
      var p = clampPos({ left: parseFloat(el.style.left) || 0, top: parseFloat(el.style.top) || 0 });
      el.style.left = p.left + 'px';
      el.style.top = p.top + 'px';
    });
  }

  // ---------- 菜单命令 ----------
  try {
    if (typeof GM_registerMenuCommand === 'function') {
      GM_registerMenuCommand('打开 ApiPlayer', openPlayer);
      GM_registerMenuCommand('显示 / 隐藏悬浮按钮', function () {
        setHidden(!isHidden());
        var el = document.getElementById('apiplayer-launcher-host');
        if (el) { el.remove(); return; }
        createLauncher();
      });
      GM_registerMenuCommand('GitHub 仓库 / 问题反馈', function () {
        if (typeof GM_openInTab === 'function') GM_openInTab(REPO_URL, { active: true });
        else window.open(REPO_URL, '_blank');
      });
    }
  } catch (e) {}

  // ---------- 启动 ----------
  function boot() {
    try {
      if (!document.body) return;
      if (!document.documentElement || String(document.documentElement.tagName).toLowerCase() !== 'html') return;
      if (document.body.hasAttribute('x-data')) return; // 已是 ApiPlayer 页面本身，无需悬浮入口
      createLauncher();
    } catch (e) {}
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
`;

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
    const out = buildUserscript();
    fs.writeFileSync(path.join(root, USERSCRIPT_FILENAME), out, 'utf8');
    const html = buildStandaloneHtml();
    console.log(`已生成 ${USERSCRIPT_FILENAME}（${Math.round(Buffer.byteLength(out) / 1024)} KB；内嵌页面 ${Math.round(Buffer.byteLength(html) / 1024)} KB）`);
}
