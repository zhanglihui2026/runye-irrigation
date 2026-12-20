/* 山地规划现状预览：打开独立分支导出的演示页 + work-d 出图证据，截图并抓关键状态。
   前置：python -m http.server 8766 --bind 127.0.0.1（目录 tmp/mountain-preview）
   用法：node tmp/mountain_preview.cjs */
const { chromium } = require('playwright');
const path = require('path');

const BASE = 'http://127.0.0.1:8766';
const OUT = path.join(__dirname, 'mountain-preview');

(async () => {
  const browser = await chromium.launch({
    channel: 'msedge',
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
    args: ['--no-first-run', '--no-default-browser-check'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1200 }, deviceScaleFactor: 1 });
  const errs = [];
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text()); });

  /* ── 1. 山地规划演示页（mountain-execution 分支）───────────────────── */
  await page.goto(BASE + '/mountain-demo/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForSelector('.mtn-toolbar', { timeout: 15000 });
  await page.waitForTimeout(600);
  await page.click('[data-act="import-sample"]');
  await page.waitForFunction(() => {
    const z = document.getElementById('mtn-st-zones');
    return z && z.textContent.trim() !== '—' && /\d/.test(z.textContent);
  }, { timeout: 12000 }).catch(() => {});
  await page.waitForTimeout(900);

  const demo = await page.evaluate(() => {
    const t = (id) => ((document.getElementById(id) || {}).textContent || '').trim();
    const canvas = document.getElementById('mtn-canvas');
    let painted = null;
    if (canvas) {
      try {
        const d = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
        let nz = 0;
        for (let i = 3; i < d.length; i += 4) if (d[i] !== 0) nz++;
        painted = +(nz / (canvas.width * canvas.height) * 100).toFixed(1);
      } catch (e) { painted = 'err:' + e.message; }
    }
    return {
      title: document.title,
      h1: ((document.querySelector('h1') || {}).textContent || '').trim(),
      subtitle: ((document.querySelector('.mtn-sub') || {}).textContent || '').trim(),
      badges: t('mtn-badges'),
      banners: t('mtn-banners'),
      status: {
        projectId: t('mtn-st-project'), revision: t('mtn-st-revision'),
        zones: t('mtn-st-zones'), area: t('mtn-st-area'),
        cal: t('mtn-st-cal'), ready: t('mtn-st-ready'),
      },
      canvasPaintedPct: painted,
      buttons: [...document.querySelectorAll('.mtn-toolbar button')].map((b) => b.textContent.trim()),
    };
  });
  console.log('=== 演示页状态 ===');
  console.log(JSON.stringify(demo, null, 2));
  /* canvas 持续重绘时 fullPage 截图等不到稳定帧会超时 —— 固定视口截图 */
  await page.screenshot({ path: path.join(OUT, 'mountain_demo_full.png'), animations: 'disabled', timeout: 60000 });
  const wrap = await page.$('.mtn-canvas-wrap');
  if (wrap) await wrap.screenshot({ path: path.join(OUT, 'mountain_demo_canvas.png'), animations: 'disabled', timeout: 60000 });

  /* ── 2. work-d 阶段施工图出图证据（SVG）───────────────────────────── */
  const svgs = ['mountain-A1.svg', 'mountain-A3.svg', 'mountain-verified-A3.svg'];
  const svgInfo = [];
  for (const f of svgs) {
    const p2 = await ctx.newPage();
    p2.on('pageerror', (e) => errs.push('svg ' + f + ': ' + e.message));
    await p2.setViewportSize({ width: 1500, height: 1100 });
    await p2.goto(BASE + '/_work-d/' + f, { waitUntil: 'load', timeout: 30000 });
    await p2.waitForTimeout(400);
    const meta = await p2.evaluate(() => {
      const s = document.querySelector('svg');
      if (!s) return null;
      return {
        viewBox: s.getAttribute('viewBox'),
        width: s.getAttribute('width'), height: s.getAttribute('height'),
        textNodes: [...s.querySelectorAll('text')].slice(0, 14).map((t) => t.textContent.trim()),
        pathCount: s.querySelectorAll('path').length,
      };
    });
    svgInfo.push({ file: f, meta });
    await p2.screenshot({ path: path.join(OUT, f.replace('.svg', '.png')), animations: 'disabled', timeout: 60000 });
    await p2.close();
  }
  console.log('=== work-d 出图证据 ===');
  console.log(JSON.stringify(svgInfo, null, 2));
  console.log('=== 运行期错误 ===');
  console.log(JSON.stringify(errs, null, 2));
  console.log('截图目录 -> ' + OUT);
  await browser.close();
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; });
