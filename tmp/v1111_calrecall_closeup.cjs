/* 线上「改径结果」按钮高清特写（6× DPR），验证 clipboard SVG 实际渲染。 */
const { chromium } = require('playwright');
const path = require('path');

(async () => {
  const browser = await chromium.launch({
    channel: 'msedge',
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
    args: ['--no-first-run', '--no-default-browser-check'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 6 });
  const page = await ctx.newPage();
  await page.goto('https://zhanglihui2026.github.io/runye-irrigation/index.html?full=1#pipePlanSection', { waitUntil: 'load', timeout: 90000 });
  await page.waitForSelector('#tlCalRecallBtn .ry-ico', { timeout: 30000 });
  await page.evaluate(() => {
    try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {}
    const x = document.querySelector('.ry-ann-x'); if (x) x.click();
    const b = [...document.querySelectorAll('.ry-ann-btn')].find((n) => /开始使用|知道了|关闭/.test(n.textContent || ''));
    if (b) b.click();
  });
  await page.waitForTimeout(800);
  const btn = await page.$('#tlCalRecallBtn');
  const info = await page.evaluate(() => {
    const b = document.getElementById('tlCalRecallBtn');
    return { text: b.textContent.trim(), aria: b.getAttribute('aria-label'), icon: b.getAttribute('data-ry-icon'), hasSvg: !!b.querySelector('.ry-ico') };
  });
  console.log(JSON.stringify(info, null, 2));
  if (btn) await btn.screenshot({ path: path.join(__dirname, 'v1111_calrecall_closeup.png'), animations: 'disabled', timeout: 60000 });
  console.log('screenshot -> tmp/v1111_calrecall_closeup.png');
  await browser.close();
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; });
