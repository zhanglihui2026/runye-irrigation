const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.waitForTimeout(500);
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  /* 阶段A1：管线生成后 autoValve 节点应与阀门一一对应 */
  const a1 = await page.evaluate(() => {
    const dd = window.tlDiagramData || {};
    const valves = dd.valves || [];
    const av = (window.RyTlNodes.list() || []).filter(n => n && n.autoValve);
    return {
      valveCount: valves.length,
      avCount: av.length,
      sample: av.slice(0, 3).map(n => ({ id: n.id, pid: n.pid, atM: n.atM, valveKey: n.valveKey, fits: n.fittings })),
      mainsLen: (dd.mainPipes || []).length,
      hasUpser: typeof window.RyTlNodes.upsertAutoValveNodes === 'function'
    };
  });
  /* 阶段A2：设计侧不可见 —— 工作区与简图的 data-tlnode 圆点不得包含 autoValve id */
  const a2 = await page.evaluate(() => {
    const avIds = (window.RyTlNodes.list() || []).filter(n => n && n.autoValve).map(n => n.id);
    const wsDots = Array.from(document.querySelectorAll('.tl-ws-node[data-tlnode], [data-tlnode]')).map(e => e.getAttribute('data-tlnode'));
    const leaked = avIds.filter(id => wsDots.includes(id));
    return { avIds, dotCount: wsDots.length, leaked };
  });
  /* 阶段A3：重算幂等 —— 再触发一次生成，节点 id 保持不变 */
  const a3 = await page.evaluate(async () => {
    const before = (window.RyTlNodes.list() || []).filter(n => n && n.autoValve).map(n => n.id + '@' + n.pid + ':' + n.atM);
    let genErr = null;
    try {
      if (typeof window.tlGenerateDiagram === 'function') await window.tlGenerateDiagram({});
      else if (typeof window.tlAutoGenerate === 'function') await window.tlAutoGenerate({});
    } catch (e) { genErr = e.message.slice(0, 120); }
    const after = (window.RyTlNodes.list() || []).filter(n => n && n.autoValve).map(n => n.id + '@' + n.pid + ':' + n.atM);
    return { before, after, same: JSON.stringify(before) === JSON.stringify(after), genErr };
  });
  /* 阶段A4：尝试发布到地图（tlGenerateDiagramToMap / 生成施工图按钮） */
  const a4 = await page.evaluate(async () => {
    let pubErr = null, snap = null;
    try {
      if (typeof window.tlGenerateDiagramToMap === 'function') {
        const r = window.tlGenerateDiagramToMap();
        if (r && typeof r.then === 'function') await r;
      } else { pubErr = 'tlGenerateDiagramToMap not a function'; }
    } catch (e) { pubErr = e.message.slice(0, 160); }
    try {
      const ds = window.RyIrrigationDataStore;
      const pid = window.currentPlotId || null;
      const net = ds && pid != null && typeof ds.readNetworkLayoutForPlot === 'function' ? ds.readNetworkLayoutForPlot(String(pid)) : null;
      if (net && net.publishedNodes && Array.isArray(net.publishedNodes.items)) {
        snap = {
          total: net.publishedNodes.items.length,
          avItems: net.publishedNodes.items.filter(n => n && n.autoValve).map(n => ({ id: n.id, pid: n.pid, hasKey: !!n.valveKey })),
          rgNodes: (net.routeGeometry && net.routeGeometry.nodes || []).filter(n => n && n.autoValve).length
        };
      } else snap = { netFound: !!net, pub: net && net.publishedNodes ? Object.keys(net.publishedNodes) : null };
    } catch (e) { snap = { err: e.message.slice(0, 120) }; }
    return { pubErr, snap, plotId: window.currentPlotId || null };
  });
  console.log(JSON.stringify({ a1, a2, a3, a4, errors }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
