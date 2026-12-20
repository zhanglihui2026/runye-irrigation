const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.waitForTimeout(600);
  /* 阶段B：构造含 autoValve 的发布快照 + 地块，触发地图节点标记层 */
  const b1 = await page.evaluate(() => {
    try {
      const PLOT_ID = 'test-v1131';
      // 1) 地块入库
      const lib = window.RyPlotLibraryStore;
      const up = lib.update(plots => plots.concat([{
        id: PLOT_ID, name: 'v1131标记测试', source: 'manual', ts: Date.now(),
        polyLatLng: [[30.0, 120.0], [30.0, 120.01], [30.01, 120.01], [30.01, 120.0]]
      }]));
      // 2) 发布快照（含 1 个阀门节点 + 1 个普通节点）
      const SIG = 'sig-test-v1131';
      const net = {
        plotId: PLOT_ID, diagramGeometrySig: SIG, needsReplan: false, ts: Date.now(),
        publishedNodes: { version: 2, geometrySig: SIG, items: [
          { id: 'N-01', pid: 'main-0', atM: 30, lat: 30.002, lng: 120.004, displayLat: 30.002, displayLng: 120.004, autoValve: true, valveKey: 'valve-main-0' },
          { id: 'N-02', pid: 'main-0', atM: 10, lat: 30.005, lng: 120.006, displayLat: 30.005, displayLng: 120.006 }
        ] },
        routeGeometry: { version: 2, geometrySig: SIG, mains: [], branches: [], valves: [], nodes: [], fittings: [] }
      };
      localStorage.setItem('runye_network_layout_by_plot_v1:' + encodeURIComponent(PLOT_ID), JSON.stringify(net));
      // 3) 活动地块锚点
      window.RyIrrigationDataStore.writeCurrentPlotAnchor(PLOT_ID);
      return { libOk: up.ok, anchor: window.RyIrrigationDataStore.readCurrentPlotAnchor() };
    } catch (e) { return { err: e.message.slice(0, 160) }; }
  });
  // 跳地图页并触发刷新/选中
  await page.evaluate(() => { try { window.ryJumpToSection('onlineMapSection'); } catch (e) {} });
  await page.waitForTimeout(1800);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  const b2 = await page.evaluate(() => {
    try {
      let refreshed = null;
      try { refreshed = !!window.RyMapHost.refresh(); } catch (eR) { refreshed = 'err:' + eR.message.slice(0, 60); }
      const go = document.querySelector('.place-go[data-plot-id="test-v1131"]');
      if (go) go.click();
      return { refreshed, clicked: !!go };
    } catch (e) { return { err: e.message.slice(0, 120) }; }
  });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { try { window.RyMapHost.refreshSnapTargets(); } catch (e) {} });
  await page.waitForTimeout(900);
  const b3 = await page.evaluate(() => {
    const valveIcons = document.querySelectorAll('.ry-valve-node-icon').length;
    const valveMarks = document.querySelectorAll('.ry-valve-node-mark').length;
    const tips = Array.from(document.querySelectorAll('.ry-coupler-tip')).map(t => t.textContent);
    const purpleDots = document.querySelectorAll('.leaflet-interactive[stroke="#6d28d9"], path[stroke="#6d28d9"]').length;
    return { valveIcons, valveMarks, tips, purpleDots };
  });
  console.log(JSON.stringify({ b1, b2, b3, errors }, null, 1));
  await page.screenshot({ path: 'tmp/v1131_map_markers.png' });
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
