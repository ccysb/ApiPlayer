/**
 * 只读产物校验：确认生成物与唯一源码 worker.js 一致、版本统一、脚本语法有效。
 * 用法：node scripts/check-artifacts.mjs（CI 与 pnpm check 调用，不写任何文件）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const exists = (p) => fs.existsSync(path.join(root, p));
const fails = [];

// 1) 模板求值必须与 index.html 逐字节一致（与 build-static.mjs 使用同一正则与求值方式）
const source = read('worker.js');
const match = source.match(/const HTML = `([\s\S]*?)`;/);
if (!match) {
    fails.push('worker.js 中未找到 const HTML 模板');
} else {
    let html;
    try {
        html = new Function('return `' + match[1] + '`')();
    } catch (e) {
        fails.push('模板字面量求值失败：' + e.message);
    }
    if (html !== undefined) {
        if (!exists('index.html')) {
            fails.push('缺少 index.html，请先运行 pnpm build:static');
        } else if (read('index.html') !== html) {
            fails.push('index.html 与 worker.js 模板不一致，请重新运行 pnpm build:static');
        } else {
            console.log('PASS  index.html 与 worker.js 模板逐字节一致');
        }
        // 内联脚本语法必须可解析（只解析不执行）
        const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
        for (let i = 0; i < scripts.length; i++) {
            if (scripts[i][1].includes('tailwind.config')) continue; // 运行时 Tailwind 配置将被构建丢弃
            try {
                new Function(scripts[i][1]);
            } catch (e) {
                fails.push(`index.html 第 ${i + 1} 个内联脚本语法错误：${e.message}`);
            }
        }
    }
}

// 2) 版本号单一真源：package.json 与扩展 manifest 必须一致
try {
    const pkg = JSON.parse(read('package.json'));
    if (!exists('extension/manifest.json')) {
        fails.push('缺少 extension/manifest.json，请先运行 pnpm build:extension');
    } else {
        const manifest = JSON.parse(read('extension/manifest.json'));
        if (manifest.version !== pkg.version) {
            fails.push(`版本不一致：package.json=${pkg.version}，extension/manifest.json=${manifest.version}，请重新运行 pnpm build:extension`);
        } else {
            console.log(`PASS  版本号一致（${pkg.version}）`);
        }
        // 设置中心「关于」页显示的版本号同样以 package.json 为唯一真源
        const appVer = source.match(/appVersion:\s*'([^']+)'/);
        if (!appVer) {
            fails.push('worker.js 缺少 appVersion 字段（设置中心-关于页版本号）');
        } else if (appVer[1] !== pkg.version) {
            fails.push(`版本不一致：package.json=${pkg.version}，worker.js appVersion=${appVer[1]}`);
        } else {
            console.log(`PASS  关于页版本号一致（v${appVer[1]}）`);
        }
    }
} catch (e) {
    fails.push('解析 package.json / manifest.json 失败：' + e.message);
}

// 3) 扩展产物软检查：仅当 extension/index.html 是「外置脚本版」（含 vendor 引用）时校验其不变量。
// build-static 会把它写成原始内嵌版，属正常中间状态，此时跳过，避免误报。
if (exists('extension/index.html')) {
    const extHtml = read('extension/index.html');
    const isExternal = extHtml.includes('vendor/alpine.js');
    if (isExternal) {
        if (/<script>/.test(extHtml)) fails.push('extension/index.html 仍含内联脚本（不符合 MV3）');
        if (extHtml.includes('cdn.tailwindcss.com')) fails.push('extension/index.html 仍引用 Tailwind CDN');
        for (const v of ['vendor/alpine.js', 'vendor/hls.js', 'vendor/artplayer.js', 'vendor/tailwind.css']) {
            if (!extHtml.includes(v)) fails.push(`extension/index.html 缺少 ${v} 引用`);
        }
        if (fails.length === 0 || !fails.some((f) => f.includes('extension/index.html'))) {
            console.log('PASS  extension/index.html 外置脚本与本地 vendor 引用正确');
        }
    } else {
        console.log('SKIP  extension/index.html 为原始内嵌版（build-static 中间态），跳过外置检查');
    }
}

// 4) 油猴脚本产物必须与构建脚本输出一致（避免改了页面忘记重新生成 apiplayer.user.js）
// 注意：内嵌页面以 gzip 压缩存储，压缩字节随 Node 内置 zlib 版本略有差异，
// 因此不做整文件逐字节比较，而是分别校验「脚本主体（metadata + runtime）」与「解压后的内嵌页面」。
// 若 extension/index.html 处于 build-static 刚覆盖后的原始内嵌中间态（如 ci.yml 的产物复核步骤），
// 无法重建外置版扩展产物，此时跳过并提示（CI 前面的 pnpm check 已在正常态完成过校验）。
const extHtmlForUserscript = exists('extension/index.html') ? read('extension/index.html') : '';
if (!extHtmlForUserscript) {
    fails.push('缺少 extension/index.html，请先运行 pnpm build:extension');
} else if (!extHtmlForUserscript.includes('vendor/alpine.js')) {
    console.log('SKIP  extension/index.html 为原始内嵌版（build-static 中间态），跳过油猴脚本校验');
} else {
    try {
        const { buildUserscript, buildStandaloneHtml } = await import('./build-userscript.mjs');
        const { gunzipSync } = await import('node:zlib');
        const expected = buildUserscript();
        const normalize = (s) => s.replace(/\r\n/g, '\n');
        const stripPayload = (s) => s.replace(/var APP_HTML_GZ = '[^']*';/, "var APP_HTML_GZ = '__APP_HTML_GZ__';");
        if (!exists('apiplayer.user.js')) {
            fails.push('缺少 apiplayer.user.js，请先运行 pnpm build:userscript');
        } else {
            const actual = normalize(read('apiplayer.user.js'));
            const payload = actual.match(/var APP_HTML_GZ = '([^']+)';/);
            let ok = true;
            if (stripPayload(actual) !== stripPayload(expected)) {
                fails.push('apiplayer.user.js 的脚本主体与构建脚本不一致，请重新运行 pnpm build:userscript');
                ok = false;
            }
            if (!payload) {
                fails.push('apiplayer.user.js 缺少内嵌页面载荷');
                ok = false;
            } else {
                try {
                    const decoded = gunzipSync(Buffer.from(payload[1], 'base64')).toString('utf8');
                    if (decoded !== buildStandaloneHtml()) {
                        fails.push('apiplayer.user.js 内嵌页面与当前构建产物不一致，请重新运行 pnpm build:userscript');
                        ok = false;
                    }
                } catch (e) {
                    fails.push('apiplayer.user.js 内嵌页面解压失败：' + (e && e.message ? e.message : e));
                    ok = false;
                }
            }
            if (ok) console.log('PASS  apiplayer.user.js 与构建脚本输出一致（脚本主体 + 内嵌页面）');
        }
    } catch (e) {
        fails.push('油猴脚本校验失败：' + (e && e.message ? e.message : e));
    }
}

if (fails.length) {
    console.error('\n产物校验失败：');
    fails.forEach((f) => console.error('  - ' + f));
    process.exit(1);
}
console.log('\n全部产物校验通过');
