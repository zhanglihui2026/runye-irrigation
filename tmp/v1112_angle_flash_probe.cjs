/* v1112 探针：复现「分区与管路」页点击分区角度后右上角文字一闪而过。
   步骤：打开主页 → 直接注入 window.measuredPolygon → ppLoadPolygon()
   → 全页 MutationObserver 记录「出现后又消失」的节点（含文本+位置+存活时长）
   → 点 ↻+90° / 改角度输入 → 收集右上区域 transient 节点报告。 */
const { chromium } = require('playwright');
const fs = require('fs');

const url = process.argv[2] || 'http://127.0.0.1:8766/index.html';
const outPng = 'tmp/v1112_angle_flash.png';

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.on('pageerror', e => console.log('[pageerror]', e.message));

  await page.goto(url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });

  // 先切到「分区与管路」功能区
  await page.evaluate(() => {
    try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {}
  });
  await page.waitForTimeout(1200);

  // 注入一个 300m x 220m 的矩形地块
  await page.evaluate(() => {
    window.measuredPolygon = [
      { x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 },
    ];
    window.measuredArea = 66000;
    try { window.ppLoadPolygon(); } catch (e) { console.log('ppLoadPolygon err', e.message); }
  });
  await page.waitForTimeout(1500);

  // 装 MutationObserver：记录 added→removed 的 transient 节点
  await page.evaluate(() => {
    window.__v1112Transients = [];
    const seen = new WeakSet();
    const mo = new MutationObserver(muts => {
      for (const m of muts) {
        m.addedNodes.forEach(n => {
          if (n.nodeType !== 1) return;
          try { seen.add(n); n.__v1112AddedAt = performance.now(); } catch (e) {}
        });
        m.removedNodes.forEach(n => {
          if (n.nodeType !== 1 || !seen.has(n)) return;
          const txt = (n.textContent || '').trim().slice(0, 200);
          let rect = null;
          try { rect = n.getBoundingClientRect().toJSON(); } catch (e) {}
          // 只记录：有实际文本 + 可见尺寸 + 位于视口右上区域（x > 45% 宽，y < 45% 高）
          const W = window.innerWidth, H = window.innerHeight;
          const inTopRight = rect && rect.width > 8 && rect.height > 6 &&
            rect.left >= 0 && rect.top >= 0 &&
            (rect.left + rect.width / 2) > W * 0.45 &&
            (rect.top + rect.height / 2) < H * 0.45;
          if (txt && inTopRight) {
            window.__v1112Transients.push({
              tag: n.tagName, id: n.id || '', cls: String(n.className || '').slice(0, 80),
              text: txt, addedAt: n.__v1112AddedAt || 0,
              removedAt: performance.now(), lifetimeMs: performance.now() - (n.__v1112AddedAt || 0),
              rect,
            });
          }
          seen.delete(n);
        });
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });
    // 同时盯 #atToast 的显隐
    window.__v1112ToastEvents = [];
    const t = document.getElementById('atToast');
    if (t) {
      const mo2 = new MutationObserver(() => {
        window.__v1112ToastEvents.push({
          at: performance.now(), showing: t.classList.contains('show'),
          text: (t.textContent || '').slice(0, 160),
          rect: t.getBoundingClientRect().toJSON(),
        });
      });
      mo2.observe(t, { attributes: true, attributeFilter: ['class'], childList: true, characterData: true, subtree: true });
    }
  });

  // 点击 ↻ +90°
  const rot = await page.$('#ppRotateZones');
  console.log('ppRotateZones present:', !!rot);
  if (rot) { await rot.click(); console.log('clicked #ppRotateZones'); }
  await page.waitForTimeout(3500);

  // 再改角度输入（模拟手动输入 15°）
  await page.evaluate(() => {
    const inp = document.getElementById('ppZoneAngleInput');
    if (!inp) return;
    inp.focus();
    inp.value = '15';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(3500);

  const report = await page.evaluate(() => ({
    transients: window.__v1112Transients || [],
    toastEvents: window.__v1112ToastEvents || [],
  }));
  console.log(JSON.stringify(report, null, 2));

  await page.screenshot({ path: outPng, timeout: 60000 });
  console.log('screenshot:', outPng);
  await browser.close();
})().catch(e => { console.error('FATAL', e); process.exit(1); });
