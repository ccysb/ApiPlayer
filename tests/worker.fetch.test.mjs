import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker.js';

const CORS_ORIGIN = '*';

function jsonResponse(data, init = {}) {
    return new Response(JSON.stringify(data), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
        ...init
    });
}

test('OPTIONS 预检返回 CORS 头', async () => {
    const res = await worker.fetch(new Request('http://localhost/', { method: 'OPTIONS' }));
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), CORS_ORIGIN);
    assert.equal(res.headers.get('access-control-allow-methods'), 'GET, POST, OPTIONS');
    assert.equal(res.headers.get('access-control-allow-headers'), 'Content-Type');
});

test('?u= 缺参返回 400', async () => {
    const res = await worker.fetch(new Request('http://localhost/?u='));
    assert.equal(res.status, 400);
    assert.equal(await res.text(), 'Missing u');
    assert.equal(res.headers.get('access-control-allow-origin'), CORS_ORIGIN);
});

test('?u= 代理透传状态与响应体', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('{"code":1}', {
        status: 201,
        headers: { 'Content-Type': 'application/json' }
    }));
    const res = await worker.fetch(new Request('http://localhost/?u=' + encodeURIComponent('https://api.example.com/vod')));
    assert.equal(res.status, 201);
    assert.equal(res.headers.get('content-type'), 'application/json');
    assert.equal(await res.text(), '{"code":1}');
});

test('?u= 代理异常返回 502', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => { throw new Error('boom'); });
    const res = await worker.fetch(new Request('http://localhost/?u=' + encodeURIComponent('https://api.example.com/vod')));
    assert.equal(res.status, 502);
    assert.match(await res.text(), /Proxy Error: boom/);
});

test('?u= 不做二次解码，保留 %xx', async (t) => {
    let called = '';
    t.mock.method(globalThis, 'fetch', async (u) => { called = u; return new Response('{}'); });
    await worker.fetch(new Request('http://localhost/?u=' + encodeURIComponent('https://x.example.com/a%2Fb')));
    assert.equal(called, 'https://x.example.com/a%2Fb');
});

test('首页返回内嵌页面', async () => {
    const res = await worker.fetch(new Request('http://localhost/'));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    const body = await res.text();
    assert.ok(body.startsWith('<!DOCTYPE html>'));
    assert.ok(body.includes('x-data="app"'));
});

// ---------- m3u8 代理 ----------

function m3u8Request(url, extra = '') {
    return new Request('http://localhost/?m3u8=' + encodeURIComponent(url) + extra);
}

test('m3u8 相对分片地址绝对化（skip=0）', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(
        '#EXTM3U\n#EXTINF:10,\nseg0.ts\n#EXTINF:10,\nseg1.ts\n#EXT-X-ENDLIST\n'
    ));
    const res = await worker.fetch(m3u8Request('https://cdn.example.com/live/index.m3u8', '&skip=0'));
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /application\/vnd\.apple\.mpegurl/);
    const body = await res.text();
    assert.ok(body.includes('https://cdn.example.com/live/seg0.ts'));
    assert.ok(body.includes('https://cdn.example.com/live/seg1.ts'));
});

test('m3u8 skip=1 跳过首个分片但保留标签', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response(
        '#EXTM3U\n#EXTINF:10,\nseg0.ts\n#EXTINF:10,\nseg1.ts\n#EXT-X-ENDLIST\n'
    ));
    const res = await worker.fetch(m3u8Request('https://cdn.example.com/live/index.m3u8', '&skip=1'));
    const body = await res.text();
    assert.ok(!body.includes('https://cdn.example.com/live/seg0.ts'));
    assert.ok(body.includes('https://cdn.example.com/live/seg1.ts'));
    assert.ok(body.includes('#EXTINF:10,'));
});

test('m3u8 master playlist 二次抓取子列表', async (t) => {
    const urls = [];
    let n = 0;
    t.mock.method(globalThis, 'fetch', async (u) => {
        urls.push(u);
        n++;
        if (n === 1) return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000\nsub/index.m3u8\n');
        return new Response('#EXTM3U\n#EXTINF:10,\nchunk.ts\n#EXT-X-ENDLIST\n');
    });
    const res = await worker.fetch(m3u8Request('https://cdn.example.com/live/master.m3u8', '&skip=0'));
    assert.equal(n, 2);
    assert.equal(urls[1], 'https://cdn.example.com/live/sub/index.m3u8');
    assert.ok((await res.text()).includes('https://cdn.example.com/live/sub/chunk.ts'));
});

test('m3u8 HTTP 错误返回 502', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('not found', { status: 404 }));
    const res = await worker.fetch(m3u8Request('https://cdn.example.com/live/x.m3u8'));
    assert.equal(res.status, 502);
    const body = await res.json();
    assert.match(body.error, /HTTP_404_/);
    assert.match(body.error, /not found/);
});

test('m3u8 空响应返回 502 EMPTY_RESPONSE', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('short'));
    const res = await worker.fetch(m3u8Request('https://cdn.example.com/live/x.m3u8'));
    assert.equal(res.status, 502);
    assert.match((await res.json()).error, /EMPTY_RESPONSE/);
});

test('m3u8 请求头带 UA 与 Referer', async (t) => {
    let init;
    t.mock.method(globalThis, 'fetch', async (_u, i) => { init = i; return new Response('#EXTM3U\n#EXTINF:1,\na.ts\n'); });
    await worker.fetch(m3u8Request('https://cdn.example.com/live/index.m3u8'));
    assert.match(init.headers['User-Agent'], /Chrome\/120/);
    assert.equal(init.headers['Referer'], 'https://cdn.example.com/live/');
    assert.equal(init.headers['Origin'], 'https://cdn.example.com');
});

// ---------- /parse/ 地址嗅探 ----------

test('/parse/ 直接播放地址返回 direct', async () => {
    const res = await worker.fetch(new Request('http://localhost/parse/https://cdn.example.com/a.m3u8'));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.type, 'direct');
    assert.equal(data.resolved, true);
    assert.equal(data.origin, 'https://cdn.example.com');
});

test('/parse/ 网页含 m3u8 返回 webpage_with_m3u8', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('<html><script>url="https://cdn.example.com/v.m3u8"</script></html>'));
    const res = await worker.fetch(new Request('http://localhost/parse/https://example.com/play/123'));
    const data = await res.json();
    assert.equal(data.type, 'webpage_with_m3u8');
    assert.equal(data.m3u8, 'https://cdn.example.com/v.m3u8');
    assert.equal(data.resolved, true);
});

test('/parse/ ArtPlayer 配置返回 player_video', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response("<html>new Artplayer({url:'https://x.example.com/a.mp4'})</html>"));
    const res = await worker.fetch(new Request('http://localhost/parse/https://example.com/play/123'));
    const data = await res.json();
    assert.equal(data.type, 'player_video');
    assert.equal(data.m3u8, 'https://x.example.com/a.mp4');
});

test('/parse/ JSON 配置递归提取视频地址（api_video）', async (t) => {
    const html = '<html>var cfg = {"data":[{"url":"https://x.example.com/b.mp4"}]};</html>';
    let n = 0;
    t.mock.method(globalThis, 'fetch', async () => { n++; return new Response(html); });
    const res = await worker.fetch(new Request('http://localhost/parse/https://example.com/play/123'));
    const data = await res.json();
    assert.equal(data.type, 'api_video');
    assert.equal(data.m3u8, 'https://x.example.com/b.mp4');
    assert.equal(n, 1); // JSON 分支直接返回，不再发起后续 API 请求
});

test('/parse/ 排除含 example/config 的误判字符串', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('<html>var cfg = {"note":"http://example.com/config/a-very-long-url"};</html>'));
    const res = await worker.fetch(new Request('http://localhost/parse/https://example.com/page.html'));
    const data = await res.json();
    assert.equal(data.resolved, false);
    assert.equal(data.m3u8, null);
});

test('/parse/ iframe 返回 iframe 且未解析', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('<html><iframe src="https://embed.example.com/v"></iframe></html>'));
    const res = await worker.fetch(new Request('http://localhost/parse/https://example.com/play/123'));
    const data = await res.json();
    assert.equal(data.type, 'iframe');
    assert.equal(data.url, 'https://embed.example.com/v');
    assert.equal(data.resolved, false);
});

test('/parse/ JS 跳转返回 js_redirect 且未解析', async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('<html><script>window.location="https://next.example.com/v"</script></html>'));
    const res = await worker.fetch(new Request('http://localhost/parse/https://example.com/play/123'));
    const data = await res.json();
    assert.equal(data.type, 'js_redirect');
    assert.equal(data.url, 'https://next.example.com/v');
    assert.equal(data.resolved, false);
});

test('/parse/ 未知地址返回 unknown', async () => {
    const res = await worker.fetch(new Request('http://localhost/parse/https://example.com/about'));
    const data = await res.json();
    assert.equal(data.type, 'unknown');
    assert.equal(data.resolved, false);
});

test('/parse/ 百分号编码地址先解码再解析', async () => {
    const res = await worker.fetch(new Request('http://localhost/parse/https%3A%2F%2Fcdn.example.com%2Fa.m3u8'));
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.type, 'direct');
    assert.equal(data.url, 'https://cdn.example.com/a.m3u8');
    assert.equal(data.resolved, true);
});

test('/parse/ 非法编码序列不崩溃，返回 JSON 错误响应', async () => {
    const res = await worker.fetch(new Request('http://localhost/parse/https%ZZ%2Fcdn.example.com/a.m3u8'));
    // 解码失败回退原值，无法构成合法 URL 时由 handleParse catch 兜底返回 500 JSON
    assert.ok(res.status === 200 || res.status === 500);
    await res.json(); // 响应体必为合法 JSON
});

test('/?m3u8= 改写 AES 密钥 URI 为同源代理转发', async (t) => {
    const m3u8 = [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        '#EXT-X-KEY:METHOD=AES-128,URI="https://ks.example.com/key.key",IV=0x1234',
        '#EXTINF:5,',
        'seg0.ts',
        ''
    ].join('\n');
    t.mock.method(globalThis, 'fetch', async () => new Response(m3u8, { headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } }));
    const res = await worker.fetch(new Request('http://localhost/?m3u8=' + encodeURIComponent('https://src.example.com/index.m3u8') + '&skip=0'));
    assert.equal(res.status, 200);
    const text = await res.text();
    // 密钥 URI 被改写为同源代理，ref 携带源站地址供防盗链校验
    assert.ok(text.includes('#EXT-X-KEY:METHOD=AES-128,URI="http://localhost/?u=https%3A%2F%2Fks.example.com%2Fkey.key&ref='));
    assert.ok(text.includes('https://src.example.com/seg0.ts')); // 分片仍为绝对 URL 直连
    assert.ok(!text.includes('skip')); // skip=0 时不跳过任何分片
});

test('/?u= 代理二进制安全转发并携带 Referer', async (t) => {
    const keyBytes = new Uint8Array([0, 1, 2, 250, 251, 252]);
    const mock = t.mock.method(globalThis, 'fetch', async () => new Response(keyBytes, { headers: { 'Content-Type': 'application/octet-stream' } }));
    const res = await worker.fetch(new Request('http://localhost/?u=' + encodeURIComponent('https://ks.example.com/key.key') + '&ref=' + encodeURIComponent('https://src.example.com/index.m3u8')));
    assert.equal(res.status, 200);
    const buf = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual(Array.from(buf), [0, 1, 2, 250, 251, 252]); // 二进制不被 text 损坏
    const init = mock.mock.calls[0].arguments[1];
    assert.equal(init.headers['Referer'], 'https://src.example.com/index.m3u8'); // 防盗链 Referer 转发
});

test('/?m3u8= skip=2 成对删除片头分片并修正 MEDIA-SEQUENCE', async (t) => {
    const m3u8 = [
        '#EXTM3U',
        '#EXT-X-VERSION:3',
        '#EXT-X-MEDIA-SEQUENCE:0',
        '#EXT-X-KEY:METHOD=AES-128,URI="https://ks.example.com/key.key"',
        '#EXTINF:3,',
        'ad0.ts',
        '#EXT-X-DISCONTINUITY',
        '#EXTINF:3,',
        'ad1.ts',
        '#EXTINF:5,',
        'main0.ts',
        '#EXT-X-ENDLIST',
        ''
    ].join('\n');
    t.mock.method(globalThis, 'fetch', async () => new Response(m3u8, { headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } }));
    const res = await worker.fetch(new Request('http://localhost/?m3u8=' + encodeURIComponent('https://src.example.com/index.m3u8') + '&skip=2'));
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(text.includes('#EXT-X-MEDIA-SEQUENCE:2')); // 隐式 IV 依赖序列号，必须偏移
    assert.ok(!text.includes('ad0.ts') && !text.includes('ad1.ts')); // 广告分片连 EXTINF 一起删除
    assert.ok(text.includes('main0.ts')); // 正片保留
    assert.ok(text.includes('key.key')); // KEY 块保留供正片解密
    assert.equal((text.match(/#EXT-X-DISCONTINUITY/g) || []).length, 1); // 连续边界去重
});

test('/?m3u8= skip 大于分片总数时原样返回', async (t) => {
    const m3u8 = '#EXTM3U\n#EXTINF:5,\nmain0.ts\n#EXT-X-ENDLIST\n';
    t.mock.method(globalThis, 'fetch', async () => new Response(m3u8, { headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } }));
    const res = await worker.fetch(new Request('http://localhost/?m3u8=' + encodeURIComponent('https://src.example.com/index.m3u8') + '&skip=5'));
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(text.includes('main0.ts')); // 一个都删不了时不破坏清单
});

test('/?m3u8= auto=1 自动识别片头广告区块（DISCONTINUITY 首块时长小于阈值）', async (t) => {
    const m3u8 = [
        '#EXTM3U',
        '#EXT-X-TARGETDURATION:6',
        '#EXT-X-MEDIA-SEQUENCE:0',
        '#EXTINF:3,',
        'ad0.ts',
        '#EXTINF:3,',
        'ad1.ts',
        '#EXT-X-DISCONTINUITY',
        '#EXT-X-KEY:METHOD=AES-128,URI="https://ks.example.com/key.key"',
        '#EXTINF:240,',
        'main0.ts',
        '#EXTINF:240,',
        'main1.ts',
        '#EXT-X-ENDLIST',
        ''
    ].join('\n');
    t.mock.method(globalThis, 'fetch', async () => new Response(m3u8, { headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } }));
    const res = await worker.fetch(new Request('http://localhost/?m3u8=' + encodeURIComponent('https://src.example.com/index.m3u8') + '&skip=0&auto=1'));
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes('ad0.ts') && !text.includes('ad1.ts')); // 首块 6s 判定为片头广告被删除
    assert.ok(text.includes('main0.ts') && text.includes('key.key')); // 正片与 KEY 保留
    assert.ok(text.includes('#EXT-X-MEDIA-SEQUENCE:2')); // 序列号修正兼容隐式 IV
});

test('/?m3u8= auto=1 首块超过阈值或直播流不删除', async (t) => {
    const vod = [
        '#EXTM3U',
        '#EXT-X-MEDIA-SEQUENCE:0',
        '#EXTINF:120,',
        'intro0.ts',
        '#EXT-X-DISCONTINUITY',
        '#EXTINF:240,',
        'main0.ts',
        '#EXT-X-ENDLIST',
        ''
    ].join('\n');
    t.mock.method(globalThis, 'fetch', async () => new Response(vod, { headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } }));
    let res = await worker.fetch(new Request('http://localhost/?m3u8=' + encodeURIComponent('https://src.example.com/index.m3u8') + '&skip=0&auto=1'));
    let text = await res.text();
    assert.ok(text.includes('intro0.ts')); // 首块 120s 超过阈值，不判为广告

    const live = [
        '#EXTM3U',
        '#EXT-X-MEDIA-SEQUENCE:100',
        '#EXTINF:6,',
        'live0.ts',
        '#EXT-X-DISCONTINUITY',
        '#EXTINF:6,',
        'live1.ts',
        '' // 无 ENDLIST：直播窗口流
    ].join('\n');
    t.mock.method(globalThis, 'fetch', async () => new Response(live, { headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } }));
    res = await worker.fetch(new Request('http://localhost/?m3u8=' + encodeURIComponent('https://src.example.com/live.m3u8') + '&skip=0&auto=1'));
    text = await res.text();
    assert.ok(text.includes('live0.ts') && text.includes('live1.ts')); // 直播流不识别不删除
});

test('/?m3u8= px=1 分片改写为同源代理并携带 ref 防盗链', async (t) => {
    const m3u8 = [
        '#EXTM3U',
        '#EXTINF:6,',
        'seg0.ts',
        '#EXTINF:6,',
        'https://cdn.example.com/abs/seg1.ts',
        '#EXT-X-ENDLIST',
        ''
    ].join('\n');
    t.mock.method(globalThis, 'fetch', async () => new Response(m3u8, { headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } }));
    const res = await worker.fetch(new Request('http://localhost/?m3u8=' + encodeURIComponent('https://src.example.com/index.m3u8') + '&skip=0&px=1'));
    assert.equal(res.status, 200);
    const text = await res.text();
    // 相对分片绝对化后再代理化；绝对分片直接代理化；ref 携带 m3u8 地址
    assert.ok(text.includes('/?u=' + encodeURIComponent('https://src.example.com/seg0.ts') + '&ref='));
    assert.ok(text.includes('/?u=' + encodeURIComponent('https://cdn.example.com/abs/seg1.ts') + '&ref='));
    assert.ok(!text.includes('seg0.ts\n')); // 不再有直连分片行
});

test('/?m3u8= 不带 skip 参数时默认不删分片（外部播放器完整播放）', async (t) => {
    const m3u8 = '#EXTM3U\n#EXTINF:6,\nseg0.ts\n#EXT-X-ENDLIST\n';
    t.mock.method(globalThis, 'fetch', async () => new Response(m3u8, { headers: { 'Content-Type': 'application/vnd.apple.mpegurl' } }));
    const res = await worker.fetch(new Request('http://localhost/?m3u8=' + encodeURIComponent('https://src.example.com/index.m3u8')));
    const text = await res.text();
    assert.ok(text.includes('seg0.ts'));
});
