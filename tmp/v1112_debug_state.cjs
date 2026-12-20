/* v1112 调试：检查自动布管是否成功、回执是否落位 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 200)));
  page.on('dialog', async d => { console.log('[dialog]', d.type(), (d.message() || '').slice(0, 200)); await d.dismiss(); });
  await page.goto(process.argv[2] || 'http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { const x = document.querySelector('.ry-ann-x'); if (x) x.click(); const b = [...document.querySelectorAll('.ry-ann-btn')].find(n => /开始使用|知道了|关闭/.test(n.textContent || '')); if (b) b.click(); });
  // 等公告遮罩彻底消失；若再现则反复关
  for (let i = 0; i < 10; i++) {
    const masked = await page.evaluate(() => {
      const m = document.querySelector('.ry-ann-mask');
      return !!(m && m.offsetParent !== null && getComputedStyle(m).display !== 'none' && getComputedStyle(m).visibility !== 'hidden');
    });
    if (!masked) break;
    await page.evaluate(() => { const x = document.querySelector('.ry-ann-x'); if (x) x.click(); const b = [...document.querySelectorAll('.ry-ann-btn')].find(n => /开始使用|知道了|关闭/.test(n.textContent || '')); if (b) b.click(); });
    await page.waitForTimeout(400);
  }
  await page.waitForTimeout(800);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) { console.log('load err', e.message); } });
  await page.waitForTimeout(4000);
  const s1 = await page.evaluate(() => { const st = window.RunyeBridge && window.RunyeBridge.state; return { mains: st && st.mainPipes ? st.mainPipes.length : -1, branches: st && st.branchPipes ? st.branchPipes.length : -1, poly: st && st.polyPts ? st.polyPts.length : -1, api: typeof window.ppClearRegenReceipt, genSig: st && st.__ppGenCutSig ? String(st.__ppGenCutSig).slice(0, 60) : null }; });
  console.log('before rotate:', JSON.stringify(s1));
  await page.evaluate(() => document.getElementById('ppRotateZones').click());
  await page.waitForTimeout(150);
  const cv = await page.$('#ppCanvas');
  if (cv) await cv.screenshot({ path: 'tmp/v1112_stale2.png', timeout: 30000 });
  await page.waitForTimeout(4500);
  const s2 = await page.evaluate(() => { const st = window.RunyeBridge && window.RunyeBridge.state; return { mains: st && st.mainPipes ? st.mainPipes.length : -1, branches: st && st.branchPipes ? st.branchPipes.length : -1, genSig: st && st.__ppGenCutSig ? String(st.__ppGenCutSig).slice(0, 60) : null }; });
  console.log('after rotate:', JSON.stringify(s2));
  if (cv) await cv.screenshot({ path: 'tmp/v1112_receipt2.png', timeout: 30000 });
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
