const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  page.on('dialog', async d => { await d.accept(); });
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });

  const valvePixels = await page.evaluate(() => {
    const cv = document.getElementById('ppCanvas');
    const ctx = cv.getContext('2d');
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
    const pts = [];
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      const i = (y * cv.width + x) * 4;
      if (d[i] > 180 && d[i + 1] < 130 && d[i + 2] < 130) pts.push([x, y]);
    }
    const clusters = [];
    pts.forEach(p => {
      let hit = null;
      for (const c of clusters) if (Math.hypot(c.cx - p[0], c.cy - p[1]) < 14) { hit = c; break; }
      if (hit) { hit.n++; hit.cx = (hit.cx * (hit.n - 1) + p[0]) / hit.n; hit.cy = (hit.cy * (hit.n - 1) + p[1]) / hit.n; }
      else clusters.push({ cx: p[0], cy: p[1], n: 1 });
    });
    return clusters.filter(c => c.n >= 6).map(c => ({ x: Math.round(c.cx), y: Math.round(c.cy) }));
  });

  /* 手绘主管：吸附首末阀门（沿阀门连线直画，让中间阀门都在 3m 内） */
  const cvBox = await page.locator('#ppCanvas').boundingBox();
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(400);
  const v1 = valvePixels[0], v5 = valvePixels[valvePixels.length - 1];
  for (let k = 0; k <= 4; k++) {
    const px = v1.x + (v5.x - v1.x) * k / 4, py = v1.y + (v5.y - v1.y) * k / 4;
    await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
    await page.mouse.click(cvBox.x + px, cvBox.y + py);
    await page.waitForTimeout(200);
  }
  await page.mouse.dblclick(cvBox.x + v5.x, cvBox.y + v5.y);
  await page.waitForTimeout(500);

  /* 隐藏自动主管 */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppAutoMainBtn').click(); });
  await page.waitForTimeout(500);

  /* 发布到地图 */
  const pub = await page.evaluate(async () => {
    let err = null;
    try {
      if (typeof window.tlGenerateDiagramToMap === 'function') {
        const r = window.tlGenerateDiagramToMap();
        if (r && typeof r.then === 'function') await r;
      } else err = 'tlGenerateDiagramToMap not a function';
    } catch (e) { err = e.message.slice(0, 160); }
    return { err };
  });
  await page.waitForTimeout(1500);

  /* 验证发布快照与阀门节点挂接 */
  const result = await page.evaluate(() => {
    const out = {};
    /* ① dd（发布几何）：mainPipes 应只含手绘折线 */
    const dd = window.tlDiagramData;
    out.ddMains = dd && Array.isArray(dd.mainPipes) ? dd.mainPipes.length : -1;
    out.ddNodes = dd && Array.isArray(dd.nodes) ? dd.nodes.length : -1;
    out.ddAutoValveNodes = dd && Array.isArray(dd.nodes) ? dd.nodes.filter(n => n && n.autoValve).map(n => ({ id: n.id, pid: n.pid, atM: Math.round(n.atM * 10) / 10 })) : null;
    /* ② RyTlNodes 节点表 */
    out.tlNodes = (window.RyTlNodes && window.RyTlNodes.list ? window.RyTlNodes.list() : []).filter(n => n && n.autoValve).map(n => ({ id: n.id, pid: n.pid, atM: Math.round(n.atM * 10) / 10 }));
    /* ③ dataStore 发布快照 */
    try {
      const ds = window.RyIrrigationDataStore;
      const pid = window.currentPlotId || null;
      const net = ds && pid != null && typeof ds.readNetworkLayoutForPlot === 'function' ? ds.readNetworkLayoutForPlot(String(pid)) : null;
      if (net) {
        out.pub = {
          mainsLen: net.routeGeometry && Array.isArray(net.routeGeometry.mainPipes) ? net.routeGeometry.mainPipes.length : (net.publishedCouplers ? 'no-rg-main' : '?'),
          rgNodes: net.routeGeometry && Array.isArray(net.routeGeometry.nodes) ? net.routeGeometry.nodes.filter(n => n && n.autoValve).map(n => ({ id: n.id, pid: n.pid })) : null,
          pubNodes: net.publishedNodes && Array.isArray(net.publishedNodes.items) ? net.publishedNodes.items.filter(n => n && n.autoValve).map(n => ({ id: n.id, pid: n.pid, hasKey: !!n.valveKey })) : null
        };
      } else out.pub = { netFound: false, plotId: pid };
    } catch (e) { out.pub = { err: e.message.slice(0, 120) }; }
    /* ④ 快照口径复核：getPartitionSnapshot 有效集 */
    try {
      const snap = window.RunyeBridge.getPartitionSnapshot();
      out.snapMains = snap.mainPipes.length;
    } catch (e) { out.snapMains = 'err:' + e.message.slice(0, 60); }
    return out;
  });

  console.log(JSON.stringify({ valvePixels: valvePixels.length, pub, result, errors }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
