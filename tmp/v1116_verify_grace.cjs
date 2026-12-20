/* v1116 验证：橙色警示宽限显示 6 秒。注入矩形地块 → 点 #ppRotateZones（转分区角度）
   → 400ms 防抖自动重算成功 → 宽限期内橙色警示原文应持续显示（截图 t≈2s / t≈5s）
   → 期满定时重绘换绿色回执（截图 t≈8s）。
   再验手动路径：点 #ppMainDirBtn（走 ppUpdatePipesNow）同样宽限显示。 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 200)));
  page.on('dialog', async d => { console.log('[dialog]', (d.message() || '').slice(0, 150)); await d.dismiss(); });
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { const x = document.querySelector('.ry-ann-x'); if (x) x.click(); const b = [...document.querySelectorAll('.ry-ann-btn')].find(n => /开始使用|知道了|关闭/.test(n.textContent || '')); if (b) b.click(); });
  await page.waitForTimeout(600);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);
  /* 关掉「免费开源灌溉设计工具」推广弹窗（× 按钮），避免遮挡画布与右上区域 */
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button, .ry-dialog-x, span, div')].filter(n => {
      const t = (n.textContent || '').trim();
      return (t === '×' || t === '✕') && n.offsetParent !== null;
    });
    btns.forEach(b => { try { b.click(); } catch (e) {} });
    const free = [...document.querySelectorAll('button')].find(n => /复制链接|登录 \/ 云同步/.test(n.textContent || ''));
    const dlg = free ? free.closest('div[style*="position"]') : null;
    if (dlg && dlg.style) dlg.style.display = 'none';
  });
  await page.waitForTimeout(500);
  const cv = await page.$('#ppCanvas');

  /* --- 自动路径：转分区角度 --- */
  const t0 = Date.now();
  await page.evaluate(() => document.getElementById('ppRotateZones').click());
  await page.waitForTimeout(2000); // t0+2s：警示应已由宽限期接管（重算在 ~0.5s 完成）
  if (cv) await cv.screenshot({ path: 'tmp/v1116_grace_t2.png', timeout: 30000 });
  console.log('t2 shot at', Date.now() - t0, 'ms');
  await page.waitForTimeout(3000); // t0+5s：仍在宽限期内
  if (cv) await cv.screenshot({ path: 'tmp/v1116_grace_t5.png', timeout: 30000 });
  console.log('t5 shot at', Date.now() - t0, 'ms');
  await page.waitForTimeout(3000); // t0+8s：宽限已过（6s+150ms 定时）
  if (cv) await cv.screenshot({ path: 'tmp/v1116_receipt_t8.png', timeout: 30000 });
  console.log('t8 shot at', Date.now() - t0, 'ms');
  const sig = await page.evaluate(() => { const st = window.RunyeBridge.state; return st.__ppGenCutSig && st.__ppGenCutSig.includes('zone-edge-v1') ? 'aligned' : 'missing'; });
  console.log('auto-path sig:', sig);

  /* --- 手动路径：主管转向（ppUpdatePipesNow） --- */
  await page.waitForTimeout(1500); // 确保上一轮宽限/定时全部结束
  const t1 = Date.now();
  await page.evaluate(() => document.getElementById('ppMainDirBtn').click());
  await page.waitForTimeout(2000);
  if (cv) await cv.screenshot({ path: 'tmp/v1116_manual_t2.png', timeout: 30000 });
  console.log('manual t2 shot at', Date.now() - t1, 'ms');
  await page.waitForTimeout(5500);
  if (cv) await cv.screenshot({ path: 'tmp/v1116_manual_t7.png', timeout: 30000 });
  console.log('manual t7 shot at', Date.now() - t1, 'ms');
  const rot = await page.evaluate(() => { const st = window.RunyeBridge.state; const btn = document.getElementById('ppMainDirBtn'); return { rot: !!st.mainDirRot, btnText: btn ? btn.textContent : null }; });
  console.log('manual-path state:', JSON.stringify(rot));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
