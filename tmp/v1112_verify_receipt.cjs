/* v1112 验证：点 ↻+90° 后，抓「重算前(橙色警示)」与「重算后(绿色回执)」两张画布右上特写。
   同时用 elementFromPoint 检查 ppCanvas 右上是否被三级图层盖住。 */
const { chromium } = require('playwright');

const url = process.argv[2] || 'http://127.0.0.1:8766/index.html';

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message));
  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  /* 关公告模态，避免 .ry-ann-mask 挡住点击 */
  await page.evaluate(() => {
    const x = document.querySelector('.ry-ann-x'); if (x) x.click();
    const b = [...document.querySelectorAll('.ry-ann-btn')].find(n => /开始使用|知道了|关闭/.test(n.textContent || ''));
    if (b) b.click();
  });
  await page.waitForTimeout(600);

  await page.evaluate(() => {
    try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {}
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    window.measuredPolygon = [
      { x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 },
    ];
    window.measuredArea = 66000;
    try { window.ppLoadPolygon(); } catch (e) {}
  });
  await page.waitForTimeout(4000);   // 等首次自动布管完成
  await page.evaluate(() => { try { window.ppClearRegenReceipt && window.ppClearRegenReceipt(); } catch (e) {} });

  // 点击 ↻+90°，抓防抖窗口内的「橙色警示」帧
  await page.click('#ppRotateZones');
  await page.waitForTimeout(120);
  const info1 = await page.evaluate(() => {
    const c = document.getElementById('ppCanvas');
    if (!c) return { err: 'no ppCanvas' };
    const r = c.getBoundingClientRect();
    const cx = Math.min(r.right - 30, window.innerWidth - 30);
    const cy = r.top + 30;
    const el = document.elementFromPoint(cx, cy);
    return {
      rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      topRightHit: el ? (el.tagName + '#' + (el.id || '') + '.' + String(el.className || '').slice(0, 40)) : null,
      hitIsCanvas: el === c,
      receiptClearedApi: typeof window.ppClearRegenReceipt,
    };
  });
  console.log('during-stale info:', JSON.stringify(info1));
  const cv = await page.$('#ppCanvas');
  if (cv) await cv.screenshot({ path: 'tmp/v1112_stale_window.png', timeout: 30000 });

  // 等自动重算完成 → 抓「绿色回执」帧
  await page.waitForTimeout(4000);
  const info2 = await page.evaluate(() => {
    const c = document.getElementById('ppCanvas');
    const r = c.getBoundingClientRect();
    const cx = Math.min(r.right - 30, window.innerWidth - 30);
    const cy = r.top + 30;
    const el = document.elementFromPoint(cx, cy);
    return {
      topRightHit: el ? (el.tagName + '#' + (el.id || '') + '.' + String(el.className || '').slice(0, 40)) : null,
      hitIsCanvas: el === c,
    };
  });
  console.log('after-regen info:', JSON.stringify(info2));
  if (cv) await cv.screenshot({ path: 'tmp/v1112_receipt_frame.png', timeout: 30000 });

  // 再验证「更新管路」手动路径
  await page.evaluate(() => { try { window.ppClearRegenReceipt && window.ppClearRegenReceipt(); } catch (e) {} });
  const upd = await page.$('#ppUpdatePipes');
  if (upd) { await upd.click(); await page.waitForTimeout(1500); }
  if (cv) await cv.screenshot({ path: 'tmp/v1112_updatepipes_frame.png', timeout: 30000 });

  await browser.close();
  console.log('done');
})().catch(e => { console.error('FATAL', e); process.exit(1); });
