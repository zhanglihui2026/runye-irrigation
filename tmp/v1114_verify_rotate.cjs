/* v1114 验证：主管转向 90° 端到端。注入矩形地块 → 等首次布管 → 截图(默认∥支管)
   → 点 #ppMainDirBtn → 等重排+回执 → 截图(⊥支管) → 校验 mainPipes 轴向翻转、
   支管轴向不变、按钮文案与签名 mainRot。 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message.slice(0, 200)));
  page.on('dialog', async d => { console.log('[dialog]', (d.message() || '').slice(0, 150)); await d.dismiss(); });
  await page.goto(process.argv[2] || 'http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { const x = document.querySelector('.ry-ann-x'); if (x) x.click(); const b = [...document.querySelectorAll('.ry-ann-btn')].find(n => /开始使用|知道了|关闭/.test(n.textContent || '')); if (b) b.click(); });
  await page.waitForTimeout(600);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1000);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);

  const axes = st => (st.mainPipes || []).map(l => {
    const a = l[0], b = l[l.length - 1];
    return Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? 'h' : 'v';
  });
  const s1 = await page.evaluate(() => { const st = window.RunyeBridge.state; return { mains: st.mainPipes.length, rot: !!st.mainDirRot }; });
  const a1 = await page.evaluate(() => { const st = window.RunyeBridge.state; return (st.mainPipes || []).map(l => { const a = l[0], b = l[l.length - 1]; return Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? 'h' : 'v'; }); });
  console.log('before:', JSON.stringify({ ...s1, mainAxes: a1 }));
  const cv = await page.$('#ppCanvas');
  if (cv) await cv.screenshot({ path: 'tmp/v1114_before_rotate.png', timeout: 30000 });

  await page.evaluate(() => document.getElementById('ppMainDirBtn').click());
  await page.waitForTimeout(4000);
  const s2 = await page.evaluate(() => {
    const st = window.RunyeBridge.state;
    const btn = document.getElementById('ppMainDirBtn');
    return {
      mains: st.mainPipes.length, rot: !!st.mainDirRot,
      btnText: btn ? btn.textContent : null,
      sig: st.__ppGenCutSig ? (st.__ppGenCutSig.includes('mainRot=1') ? 'has-mainRot' : 'no-mainRot') : null,
    };
  });
  const a2 = await page.evaluate(() => { const st = window.RunyeBridge.state; return (st.mainPipes || []).map(l => { const a = l[0], b = l[l.length - 1]; return Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? 'h' : 'v'; }); });
  const bAxes = await page.evaluate(() => (window.RunyeBridge.state.branchPipes || []).map(l => {
    const a = l[0], b = l[l.length - 1];
    return Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? 'h' : 'v';
  }));
  console.log('after:', JSON.stringify({ ...s2, mainAxes: a2, branchAxes: bAxes }));
  if (cv) await cv.screenshot({ path: 'tmp/v1114_after_rotate.png', timeout: 30000 });

  // 再切回默认
  await page.evaluate(() => document.getElementById('ppMainDirBtn').click());
  await page.waitForTimeout(4000);
  const s3 = await page.evaluate(() => { const st = window.RunyeBridge.state; return { rot: !!st.mainDirRot, mains: st.mainPipes.length }; });
  const a3 = await page.evaluate(() => { const st = window.RunyeBridge.state; return (st.mainPipes || []).map(l => { const a = l[0], b = l[l.length - 1]; return Math.abs(a.x - b.x) >= Math.abs(a.y - b.y) ? 'h' : 'v'; }); });
  console.log('toggled-back:', JSON.stringify({ ...s3, mainAxes: a3 }));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
