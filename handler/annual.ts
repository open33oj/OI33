import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { Context, Handler, PRIV, SystemModel } from 'hydrooj';
import QRCode from 'qrcode';
import { checkUserFlag } from './utils';
import { ANNUAL_RELEASE_AT, ANNUAL_WINDOW_END, buildAnnualReport } from '../model/annual';

// 年报页面：模板随插件分发，数据按当前登录用户和当前域实时聚合。
const REPORT_FILE = resolve(__dirname, '../data/annual-report.html');
const RELEASE_AT_ISO = '2026-12-22T04:50:00+08:00';
const RELEASE_AT_MS = ANNUAL_RELEASE_AT;
const RELEASE_LABEL = '2026-12-22 04:50';
const QR_CACHE = new Map<string, string>();

function escapeHtml(value: string) {
    return value.replace(/[&<>"']/g, (char) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
    }[char] || char));
}

function renderSiteFaviconLinks(handler: Handler) {
    const raw = String(handler.UiContext?.cdn_prefix || '/');
    const prefix = raw.endsWith('/') ? raw : `${raw}/`;
    const icons: [string, string][] = [
        ['favicon-32x32.png', '32x32'],
        ['android-chrome-192x192.png', '192x192'],
        ['favicon-96x96.png', '96x96'],
        ['favicon-16x16.png', '16x16'],
    ];
    return icons
        .map(([file, sizes]) => `<link rel="icon" type="image/png" href="${escapeHtml(`${prefix}${file}`)}" sizes="${sizes}">`)
        .join('\n');
}

// 管理员 = OI33 管理员（realname_flag >= 2）或 Hydro 系统管理员。
// 管理员不受冬至解锁时间限制，并且数据按当前时间实时聚合。
async function isAnnualAdmin(handler: Handler): Promise<boolean> {
    const user = handler.user;
    if (user && typeof user.hasPriv === 'function' && user.hasPriv(PRIV.PRIV_EDIT_SYSTEM)) return true;
    const uid = Number(user?._id) || 0;
    if (!uid) return false;
    try {
        return (await checkUserFlag(uid)) >= 2;
    } catch (error) {
        return false;
    }
}

function renderLockedPage(loginUrl: string, faviconLinks: string) {
    return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#300a24">
${faviconLinks}
<title>三三信奥@33OJ · 2026 年报尚未开放</title>
<style>
:root {
    color-scheme: dark;
    --bg: #300a24;
    --fg: #f8f2f6;
    --dim: #b9a3b6;
    --accent: #8ae234;
    --brand: #8ae234;
    --line: rgba(255, 240, 248, .2);
    --font: "JetBrains Mono", "Cascadia Mono", Menlo, Consolas, "Noto Sans Mono CJK SC", "Sarasa Mono SC", "PingFang SC", "Microsoft YaHei", monospace;
}
* { box-sizing: border-box; }
html, body { min-height: 100%; margin: 0; }
body {
    display: grid;
    place-items: center;
    padding: 24px;
    color: var(--fg);
    background:
        radial-gradient(900px 500px at 50% 0, rgba(138, 226, 52, .08), transparent 65%),
        var(--bg);
    font-family: var(--font);
    font-size: 14px;
    line-height: 1.7;
}
.lock {
    width: min(680px, 100%);
    padding: 28px;
    border: 1px solid var(--line);
    background: rgba(38, 8, 29, .96);
    box-shadow: 0 24px 80px rgba(0, 0, 0, .55);
}
.brand { color: var(--brand); font-weight: 700; letter-spacing: .03em; }
.kicker { margin-top: 4px; color: var(--dim); font-size: .7rem; letter-spacing: .12em; }
h1 { margin: 24px 0 10px; font-size: clamp(1.7rem, 4vw, 2.5rem); line-height: 1.2; }
p { margin: 8px 0; }
.muted { color: var(--dim); font-size: .82rem; }
.count { margin: 18px 0; font-size: 1.05rem; }
.count strong { color: var(--accent); }
a { color: var(--accent); }
.note { margin-top: 22px; padding-left: 14px; border-left: 1px solid var(--line); color: var(--dim); font-size: .76rem; }
</style>
</head>
<body>
<main class="lock">
    <div class="brand">三三信奥@33OJ</div>
    <div class="kicker">2026 年报 // LOCKED</div>
    <h1>2026 年报尚未开放</h1>
    <p>2026 年报将在 <strong>${RELEASE_LABEL}</strong> 开放。</p>
    <p class="count">距离解锁还有 <strong id="countdown">--:--:--</strong></p>
    <p class="muted">管理员登录后可提前查看实时预览；普通用户在开放时间之后可直接查看。</p>
    <p class="muted"><a href="${escapeHtml(loginUrl)}">管理员登录</a></p>
    <div class="note">统计窗口按冬至节点切分；管理员不受此限制。到达开放时间后刷新页面即可。</div>
</main>
<script>
(() => {
    const release = Date.parse('${RELEASE_AT_ISO}');
    const el = document.getElementById('countdown');
    const pad = (value) => String(value).padStart(2, '0');
    function tick() {
        const left = release - Date.now();
        if (left <= 0) {
            window.location.reload();
            return;
        }
        const seconds = Math.floor(left / 1000);
        const days = Math.floor(seconds / 86400);
        const hours = Math.floor((seconds % 86400) / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const secs = seconds % 60;
        if (el) el.textContent = (days ? days + ' 天 ' : '') + pad(hours) + ':' + pad(minutes) + ':' + pad(secs);
    }
    tick();
    window.setInterval(tick, 1000);
})();
</script>
</body>
</html>`;
}

function readReportPage() {
    return existsSync(REPORT_FILE) ? readFileSync(REPORT_FILE, 'utf8') : null;
}

// 二维码的目标域名以系统设置 server.url 为准；未配置时退回当前请求的 host。
function siteBaseUrl(handler: Handler) {
    const configured = String(SystemModel.get('server.url') || '').trim().replace(/\/+$/, '');
    if (configured && configured !== '/') {
        return /^https?:\/\//i.test(configured) ? configured : `https://${configured}`;
    }
    const forwarded = String(handler.request.headers['x-forwarded-proto'] || '').split(',')[0].trim();
    const protocol = forwarded || 'http';
    return `${protocol}://${handler.request.host}`.replace(/\/+$/, '');
}

async function buildAnnualQrUrl(handler: Handler, domainId: string) {
    const target = `${siteBaseUrl(handler)}${handler.url('oi33_annual')}`;
    let data = QR_CACHE.get(target);
    if (!data) {
        const buffer = await QRCode.toBuffer(target, {
            type: 'png',
            width: 480,
            margin: 1,
            errorCorrectionLevel: 'M',
        });
        data = `data:image/png;base64,${buffer.toString('base64')}`;
        QR_CACHE.set(target, data);
    }
    return { domainId, target, data };
}

async function renderReportPage(handler: Handler, admin: boolean) {
    const html = readReportPage();
    if (!html) return null;

    const uid = Number(handler.user?._id) || 0;
    if (!uid) return null;
    const domainId = handler.domain?._id || 'system';
    const domainName = handler.domain?.name || domainId;
    const asOfMs = admin ? Math.min(Date.now(), ANNUAL_WINDOW_END) : ANNUAL_WINDOW_END;
    const report = await buildAnnualReport({
        uid,
        uname: handler.user.uname || String(uid),
        regat: handler.user.regat,
        domainId,
        domainName,
        asOfMs,
    });

    let qr: { domainId: string; target: string; data: string } | null = null;
    try {
        qr = await buildAnnualQrUrl(handler, domainId);
    } catch (error) {
        console.error('[oi33] annual QR generation failed:', error);
    }

    const globals: Record<string, unknown> = {
        __ANNUAL_REPORTS__: { [domainId]: report },
    };
    if (qr) globals.__ANNUAL_QR_URLS__ = { [qr.domainId]: qr.data };
    if (admin) globals.__ANNUAL_ADMIN_PREVIEW__ = true;
    if (!html.includes('</head>')) return html;

    const script = `<script>Object.assign(window, ${JSON.stringify(globals).replace(/</g, '\\u003c')});</script>`;
    const faviconLinks = renderSiteFaviconLinks(handler);
    return html.replace('</head>', `${faviconLinks}${script}</head>`);
}

function sendHtml(handler: Handler, html: string) {
    handler.response.status = 200;
    handler.response.type = 'text/html; charset=utf-8';
    handler.response.addHeader('Cache-Control', 'no-store');
    handler.response.body = html;
}

class AnnualHandler extends Handler {
    noCheckPermView = true;

    async get() {
        const admin = await isAnnualAdmin(this);
        const loginUrl = `/login?redirect=${encodeURIComponent(this.request.path)}`;

        // 管理员可随时查看；普通用户必须等到冬至解锁时间。
        if (!admin && Date.now() < RELEASE_AT_MS) {
            sendHtml(this, renderLockedPage(loginUrl, renderSiteFaviconLinks(this)));
            return;
        }

        // 年报是个人数据，解锁时间后也必须登录才能查看。
        if (!(Number(this.user?._id) || 0)) {
            this.response.redirect = loginUrl;
            return;
        }

        const html = await renderReportPage(this, admin);
        if (!html) {
            this.response.status = 404;
            this.response.type = 'text/plain; charset=utf-8';
            this.response.body = 'annual report not found';
            return;
        }
        sendHtml(this, html);
    }
}

export function apply(ctx: Context) {
    // /oi33/annual 是年报入口：管理员可提前预览，普通用户要等冬至解锁。
    ctx.Route('oi33_annual', '/oi33/annual', AnnualHandler);
}
