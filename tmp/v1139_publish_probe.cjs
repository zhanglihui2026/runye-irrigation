const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.message().slice(0, 90)); await d.accept(); });
  page.on('pageerror', e => console.error('pageerror:', e.message.slice(0, 120)));
  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  const clearAnn = () => page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await clearAnn();
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  await clearAnn();
  const valvePixels = await page.evaluate(() => {
    const cv = document.getElementById('ppCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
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
  const cvBox = await page.locator('#ppCanvas').boundingBox();
  const v1 = valvePixels[1], v3 = valvePixels[valvePixels.length - 2] || valvePixels[valvePixels.length - 1];
  await clearAnn();
  await page.evaluate(() => { document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(300);
  for (const p of [v1, { x: (v1.x + v3.x) / 2, y: (v1.y + v3.y) / 2 }, v3]) {
    await clearAnn();
    await page.mouse.click(cvBox.x + p.x, cvBox.y + p.y);
    await page.waitForTimeout(250);
  }
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);

  /* 模拟用户真实场景：残留挂在旧自动主管上的历史节点（main-1..main-4 已不存在） */
  await page.evaluate(() => {
    if (window.RyTlNodes && typeof window.RyTlNodes.upsert === 'function') {
      window.RyTlNodes.upsert({ id: 'N-STALE-1', pid: 'main-1', kind: 'main', mi: 1, atM: 10, fittings: {} });
    }
  });
  const nodeShape = await page.evaluate(() => {
    const list = (window.RyTlNodes ? window.RyTlNodes.list() : []);
    return { n: list.length, sample: list.slice(0, 3).map(x => ({ id: x.id, pid: x.pid, kind: x.kind, mi: x.mi, atM: x.atM })) };
  });
  console.log('节点现状:', JSON.stringify(nodeShape));

  /* 点「生成施工图」走完整发布 */
  await clearAnn();
  await page.evaluate(() => { const b = document.getElementById('tlGenerateDiagram'); if (b) b.click(); });
  await page.waitForTimeout(3000);

  /* 复刻 tlSyncGeneratedMapSnapshot 的校验，逐条找失败子句 */
  const diag = await page.evaluate(() => {
    const dd = window.tlDiagramData;
    const out = { dialogs: 'see-console' };
    const store = window.RyIrrigationDataStore;
    const network = store && store.readNetworkLayout ? store.readNetworkLayout() : null;
    out.hasNetwork = !!network;
    if (network) {
      out.networkStatus = (store.readNetworkLayoutStateForCurrentPlot ? store.readNetworkLayoutStateForCurrentPlot(network) : {}).status;
      out.routeMains = network.routeGeometry ? network.routeGeometry.mains.length : -1;
      out.routeBranches = network.routeGeometry ? network.routeGeometry.branches.length : -1;
      out.routeValves = network.routeGeometry ? network.routeGeometry.valves.length : -1;
      out.routeNodes = network.routeGeometry ? network.routeGeometry.nodes.length : -1;
      out.pubNodes = network.publishedNodes ? network.publishedNodes.items.length : -1;
      const geomSig = JSON.stringify([dd.frontPipe, dd.mainPipes, dd.branchPipes, dd.valves, dd.poly]);
      out.sigMatchRoute = network.routeGeometry && network.routeGeometry.geometrySig === geomSig;
      out.sigMatchNodes = network.publishedNodes && network.publishedNodes.geometrySig === geomSig;
      const expectedMain = dd.mainPipes.filter(l => Array.isArray(l) && l.length >= 2).length;
      const expectedBranch = dd.branchPipes.filter(l => Array.isArray(l) && l.length >= 2).length;
      out.expectedMain = expectedMain; out.expectedBranch = expectedBranch;
      out.valveMi = (dd.valves || []).map(v => v.mi);
      /* 节点 pid/mi 越界清单 */
      const badNodes = (network.publishedNodes ? network.publishedNodes.items : []).filter(it => {
        const m = /^(main|branch)-(\d+)$/.exec(String(it.pid || ''));
        if (!m) return true;
        const mi = Number(m[2]);
        return mi < 0 || mi >= (m[1] === 'main' ? expectedMain : expectedBranch);
      });
      out.danglingNodes = badNodes.map(x => ({ id: x.id, pid: x.pid }));
    }
    out.ddMains = dd.mainPipes.length;
    return out;
  });
  console.log('诊断:', JSON.stringify(diag, null, 1));
  console.log('dialogs:', JSON.stringify(dialogs, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
