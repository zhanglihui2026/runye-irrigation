const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.message().slice(0, 100)); await d.accept(); });
  page.on('pageerror', e => console.error('pageerror:', e.message.slice(0, 140)));
  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  const clearAnn = () => page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await clearAnn();
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  /* 种子：地图坐标基准 + 当前地块号（模拟用户从地图回传的地块） */
  await page.evaluate(() => { window.__runyeGeoBase = { refLat: 36.0, refLng: 117.0 }; window.currentPlotId = 'probe-p1'; });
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
  /* 模拟旧自动主管时代的悬挂节点 */
  await page.evaluate(() => {
    if (window.RyTlNodes && typeof window.RyTlNodes.upsert === 'function')
      window.RyTlNodes.upsert({ id: 'N-STALE-A', pid: 'main-2', kind: 'main', mi: 2, atM: 15, fittings: {} });
    if (window.RyTlNodes && typeof window.RyTlNodes.upsert === 'function')
      window.RyTlNodes.upsert({ id: 'N-STALE-B', pid: 'main-3', kind: 'main', mi: 3, atM: 25, fittings: {} });
  });
  await clearAnn();
  await page.evaluate(() => { const b = document.getElementById('tlGenerateDiagram'); if (b) b.click(); });
  await page.waitForTimeout(4000);
  const r = await page.evaluate(() => {
    const dd = window.tlDiagramData;
    const store = window.RyIrrigationDataStore;
    const network = store && store.readNetworkLayout ? store.readNetworkLayout() : null;
    if (!network) return { hasNetwork: false };
    const geomSig = JSON.stringify([dd.frontPipe, dd.mainPipes, dd.branchPipes, dd.valves, dd.poly]);
    const st = store.readNetworkLayoutStateForCurrentPlot ? store.readNetworkLayoutStateForCurrentPlot(network) : {};
    const route = network.routeGeometry || {};
    const pub = network.publishedNodes || {};
    const expectedMain = dd.mainPipes.filter(l => Array.isArray(l) && l.length >= 2).length;
    const expectedBranch = dd.branchPipes.filter(l => Array.isArray(l) && l.length >= 2).length;
    const routeValveMi = (route.valves || []).map(v => v.mi);
    const valvesOk = (route.valves || []).every(v => Number.isInteger(Number(v.mi)) && Number(v.mi) >= 0 && Number(v.mi) < expectedMain);
    const nodesOk = (route.nodes || []).every(n => {
      const m = /^(main|branch)-(\d+)$/.exec(String(n.pid || ''));
      return !!m && Number(m[2]) === Number(n.mi) && Number(n.mi) >= 0 && Number(n.mi) < (n.kind === 'main' ? expectedMain : expectedBranch);
    });
    const nodeIdsPublished = (pub.items || []).map(x => x.id);
    return {
      hasNetwork: true, status: st.status,
      sigMatchRoute: route.geometrySig === geomSig, sigMatchPub: pub.geometrySig === geomSig,
      routeMains: (route.mains || []).length, expectedMain, routeBranches: (route.branches || []).length, expectedBranch,
      routeValves: (route.valves || []).length, ddValves: (dd.valves || []).length, routeValveMi, valvesOk,
      routeNodes: (route.nodes || []).length, pubNodes: (pub.items || []).length, nodesOk,
      stalePublished: nodeIdsPublished.filter(id => /STALE/.test(id)),
      allPublishedIds: nodeIdsPublished
    };
  });
  console.log('发布诊断:', JSON.stringify(r, null, 1));
  console.log('dialogs:', JSON.stringify(dialogs, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
