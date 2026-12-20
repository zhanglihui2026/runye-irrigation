/* v1152 插入探针：选「阀门」/「节点」后点管线，验证 AE.fits / RyTlNodes 真的落条目。
   坐标取自 SVG 管段的 getPointAtLength 中点 → getScreenCTM 映射到视口。 */
const { chromium } = require('playwright');
const OUT = 'C:/Users/AHS/WorkBuddy/2026-11-29-20-42-12/tmp/';
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { try { ryJumpToSection('pipePlanSection'); } catch (e) { } });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
    window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }];
    window.measuredArea = 66000; try { ppLoadPolygon(); } catch (e) { }
  });
  await page.waitForTimeout(4000);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); try { tlAutoGenerate({ scroll: false }); } catch (e) { } });
  await page.waitForTimeout(2500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); try { ppStatusPanel.close(); } catch (e) { } });

  /* 取一条最长支管的中点屏幕坐标 */
  const pt = await page.evaluate(() => {
    const svg = document.querySelector('#tlWsCanvas svg.tl-ws-svg') || document.querySelector('#tlWsCanvas svg');
    if (!svg) return { err: 'no svg' };
    const paths = Array.from(svg.querySelectorAll('path[data-tlpipe]'))
      .map(p => ({ p, len: p.getTotalLength ? p.getTotalLength() : 0 }))
      .filter(x => x.len > 60).sort((a, b) => b.len - a.len);
    if (!paths.length) return { err: 'no path' };
    const { p, len } = paths[0];
    const sp = p.getPointAtLength(len / 2);
    const m = p.getScreenCTM();
    return { x: sp.x * m.a + sp.y * m.c + m.e, y: sp.x * m.b + sp.y * m.d + m.f, tag: p.getAttribute('data-tlpipe'), len: Math.round(len) };
  });
  console.log('[pipe midpoint]', JSON.stringify(pt));

  const counts = () => page.evaluate(() => ({
    fits: (window.RyTlAutoEdits && window.RyTlAutoEdits.fitsList ? window.RyTlAutoEdits.fitsList() : []).map(f => f.kind),
    nodes: (window.RyTlNodes && window.RyTlNodes.list ? window.RyTlNodes.list() : []).length,
    fitMode: window.RyTlWs.fitMode()
  }));
  const before = await counts();
  console.log('[before]', JSON.stringify(before));

  /* ① 选阀门 → 点管线 */
  await page.click('#tlWsFitMenuBtn'); await page.waitForTimeout(200);
  await page.click('#tlWsFitValve'); await page.waitForTimeout(250);
  await page.mouse.click(pt.x, pt.y); await page.waitForTimeout(600);
  const afterValve = await counts();
  console.log('[afterValve]', JSON.stringify(afterValve));
  await page.screenshot({ path: OUT + 'v1152_insert_valve.png', clip: { x: pt.x - 160, y: pt.y - 110, width: 320, height: 220 } });

  /* ② 选节点 → 点管线（另一处，避免叠在同一位置） */
  await page.click('#tlWsFitMenuBtn'); await page.waitForTimeout(200);
  await page.click('#tlWsFitNode'); await page.waitForTimeout(250);
  await page.mouse.click(pt.x + 40, pt.y + 4); await page.waitForTimeout(600);
  const afterNode = await counts();
  console.log('[afterNode]', JSON.stringify(afterNode));
  await page.screenshot({ path: OUT + 'v1152_insert_node.png', clip: { x: pt.x - 160, y: pt.y - 110, width: 340, height: 240 } });

  console.log('[ERR]', errors.length ? errors.join(' | ') : 'none');
  await browser.close();
})();
