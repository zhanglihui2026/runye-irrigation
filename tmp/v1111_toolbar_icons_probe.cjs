/* 分区与管路顶部工具栏图标探针：列出每个按钮的 id / 文案 / data-ry-icon / SVG 是否存在。
   用法：node tmp/v1111_toolbar_icons_probe.cjs [url] */
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({
    channel: 'msedge',
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
    args: ['--allow-file-access-from-files', '--no-first-run', '--no-default-browser-check'],
  });
  const page = await browser.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  const url = process.argv[2] || ('file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/') + '?full=1#pipePlanSection');
  await page.goto(url, { waitUntil: 'load', timeout: 90000 });
  await page.waitForSelector('.ry-drawing-toolbar', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(2500);

  const data = await page.evaluate(() => {
    const bar = document.querySelector('.ry-drawing-toolbar');
    const buttons = [...(bar ? bar.querySelectorAll('button') : [])];
    const desc = (b, i) => {
      const cs = getComputedStyle(b);
      const r = b.getBoundingClientRect();
      return {
        i, id: b.id || '', cls: b.className || '',
        text: (b.textContent || '').trim(), aria: b.getAttribute('aria-label') || '', title: b.title || '',
        dataIcon: b.getAttribute('data-ry-icon') || '',
        hasSvg: !!b.querySelector(':scope > .ry-ico'),
        display: cs.display, visibility: cs.visibility, fontSize: cs.fontSize, color: cs.color,
        w: +r.width.toFixed(1), h: +r.height.toFixed(1),
      };
    };
    const visible = buttons.filter((b) => {
      const r = b.getBoundingClientRect();
      const cs = getComputedStyle(b);
      return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
    });
    return {
      url: location.href,
      hasToolbar: !!bar,
      hasRyIcons: !!window.RyIcons,
      visibleCount: visible.length,
      visible: visible.map(desc),
      missingVisible: visible.filter((b) => !b.querySelector(':scope > .ry-ico')).map(desc),
      allMissing: buttons.filter((b) => !b.querySelector(':scope > .ry-ico')).map(desc),
      toolbarHtml: bar ? bar.innerHTML.slice(0, 3000) : '',
    };
  });
  console.log(JSON.stringify({ ...data, pageErrors: errs }, null, 2));
  /* 关公告模态，避免遮住工具栏（不改变被测 DOM） */
  await page.evaluate(() => {
    try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {}
    const x = document.querySelector('.ry-ann-x'); if (x) x.click();
    const b = [...document.querySelectorAll('.ry-ann-btn')].find((n) => /开始使用|知道了|关闭/.test(n.textContent || ''));
    if (b) b.click();
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(__dirname, 'v1111_toolbar_after.png'), animations: 'disabled', timeout: 60000 }).catch(() => {});
  await browser.close();
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; });
