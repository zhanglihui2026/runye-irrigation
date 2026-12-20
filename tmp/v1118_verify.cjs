/* v1118 验证：重排状态合并面板。注入地块 → 转分区角度 → 面板自动弹出且含
   橙色警示段+绿色回执段（同一框内两段）→ 点 ✕ 关闭 → 点 #ppStatusBtn 调出
   → 等 6.5s 宽限期满 → 警示行撤掉、只留绿色回执。 */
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
  await page.waitForTimeout(4500);

  /* 关推广弹窗 */
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll('button, span, div')].filter(n => { const t = (n.textContent || '').trim(); return (t === '×' || t === '✕') && n.offsetParent !== null; });
    btns.slice(0, 3).forEach(b => { try { b.click(); } catch (e) {} });
  });
  await page.waitForTimeout(400);

  /* ① 转分区角度：自动重算 → 面板应自动弹出 */
  await page.evaluate(() => document.getElementById('ppRotateZones').click());
  await page.waitForTimeout(2000);
  const s1 = await page.evaluate(() => {
    const p = document.getElementById('ppStatusPanel');
    return { exists: !!p, visible: p && p.style.display !== 'none', text: p ? p.innerText.slice(0, 220) : null };
  });
  console.log('① 自动弹出:', JSON.stringify(s1, null, 1));
  const cv = await page.$('#ppCanvas');
  if (cv) await cv.screenshot({ path: 'tmp/v1118_panel_open.png', timeout: 30000 });

  /* ② ✕ 关闭 */
  await page.evaluate(() => { const b = document.querySelector('#ppStatusPanel [data-ppsp-close]'); if (b) b.click(); });
  await page.waitForTimeout(300);
  const s2 = await page.evaluate(() => { const p = document.getElementById('ppStatusPanel'); return p ? p.style.display : 'gone'; });
  console.log('② 关闭后 display:', s2);

  /* ③ 工具栏调出 */
  await page.evaluate(() => { const b = document.getElementById('ppStatusBtn'); if (b) b.click(); else console.log('NO ppStatusBtn'); });
  await page.waitForTimeout(300);
  const s3 = await page.evaluate(() => { const p = document.getElementById('ppStatusPanel'); const btn = document.getElementById('ppStatusBtn'); return { display: p ? p.style.display : 'gone', btnText: btn ? btn.textContent : null, btnHasSvg: btn ? !!btn.querySelector('svg') : false }; });
  console.log('③ 工具栏调出:', JSON.stringify(s3));

  /* ④ 宽限期满（转角度后已过 ~2.5s+0.3+0.3 ≈ 3s，再等 4s = 7s > 6.15s） */
  await page.waitForTimeout(4000);
  const s4 = await page.evaluate(() => { const p = document.getElementById('ppStatusPanel'); return { text: p ? p.innerText.slice(0, 220) : null, hasWarn: p ? p.innerText.includes('⚠') : null, hasReceipt: p ? p.innerText.includes('✓') : null }; });
  console.log('④ 期满后:', JSON.stringify(s4, null, 1));
  if (cv) await cv.screenshot({ path: 'tmp/v1118_panel_after.png', timeout: 30000 });
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
