import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { buildUserscript, buildStandaloneHtml } from '../scripts/build-userscript.mjs';

const root = new URL('../', import.meta.url);

test('油猴脚本 metadata：版本与 package.json 一致，链接全部指向 GitHub 仓库', () => {
    const pkg = JSON.parse(fs.readFileSync(new URL('package.json', root), 'utf8'));
    const out = buildUserscript();
    const end = out.indexOf('// ==/UserScript==');
    assert.ok(end > 0, '缺少 metadata 结束标记');
    const meta = out.slice(0, end);
    assert.match(meta, /^\/\/ ==UserScript==/);
    assert.ok(meta.includes(`// @version      ${pkg.version}`));
    assert.ok(meta.includes('// @namespace    https://github.com/ccysb/ApiPlayer'));
    assert.ok(meta.includes('// @homepageURL  https://github.com/ccysb/ApiPlayer'));
    assert.ok(meta.includes('// @supportURL   https://github.com/ccysb/ApiPlayer/issues'));
    assert.ok(meta.includes('// @source       https://github.com/ccysb/ApiPlayer'));
    assert.ok(meta.includes('// @updateURL    https://raw.githubusercontent.com/ccysb/ApiPlayer/main/apiplayer.user.js'));
    assert.ok(meta.includes('// @downloadURL  https://raw.githubusercontent.com/ccysb/ApiPlayer/main/apiplayer.user.js'));
    assert.ok(meta.includes('// @license      MIT'));
    assert.ok(meta.includes('// @match        *://*/*'));
    assert.ok(meta.includes('// @grant        GM_xmlhttpRequest'));
    assert.ok(meta.includes('// @grant        unsafeWindow'));
});

test('仓库内 apiplayer.user.js 与构建输出一致（脚本主体逐字节、内嵌页面解压后逐字节）', () => {
    const out = buildUserscript();
    const file = fs.readFileSync(new URL('apiplayer.user.js', root), 'utf8').replace(/\r\n/g, '\n');
    const strip = (s) => s.replace(/var APP_HTML_GZ = '[^']*';/, "var APP_HTML_GZ = '__APP_HTML_GZ__';");
    // gzip 字节随 zlib 版本而异，因此脚本主体单独比较，载荷解压后比较
    assert.equal(strip(file), strip(out));
    const m = file.match(/var APP_HTML_GZ = '([^']+)';/);
    assert.ok(m);
    const decoded = zlib.gunzipSync(Buffer.from(m[1], 'base64')).toString('utf8');
    assert.equal(decoded, buildStandaloneHtml());
});

test('内嵌页面为自包含单文件：无外部 vendor / app.js 引用，并注入桥接引导', () => {
    const html = buildStandaloneHtml();
    for (const ref of ['vendor/tailwind.css', 'vendor/alpine.js', 'vendor/hls.js', 'vendor/artplayer.js', '"app.js"', '<script src=']) {
        assert.ok(!html.includes(ref), '内嵌页面不应残留外部引用：' + ref);
    }
    assert.ok(html.includes('__apiplayerBridge'));
    assert.ok(html.includes('__API_PLAYER_DIRECT__'));
    assert.ok(html.includes('<style>') && html.includes('</html>'));
});

test('内嵌页面保持 Alpine 初始化顺序：app.js 注册 alpine:init 后再内联 alpine.js', () => {
    const html = buildStandaloneHtml();
    const appIdx = html.indexOf("Alpine.data('app', app)");
    assert.ok(appIdx > 0);
    const lastInlineScript = html.lastIndexOf('<script>');
    assert.ok(lastInlineScript > appIdx, 'alpine.js 应内联在 app.js 之后');
});

test('内嵌页面 gzip+base64 可完整解压还原', () => {
    const out = buildUserscript();
    const m = out.match(/var APP_HTML_GZ = '([^']+)';/);
    assert.ok(m, '未找到内嵌页面占位符');
    const html = zlib.gunzipSync(Buffer.from(m[1], 'base64')).toString('utf8');
    assert.ok(html.startsWith('<!DOCTYPE html>'));
    assert.ok(html.includes('x-data="app"'));
    assert.ok(html.length > 500000);
});
