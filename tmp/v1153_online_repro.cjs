/* 复现 v2：直接用真实 model+adapter 造一份 canonical（含一条「旧版自动主管」），
   挂到 window.__runyeSingleCanonicalDesign，再改分区角度 ⇒ 看是否复现
   「当前画布与规范设计不一致：partition、network」。 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.message().slice(0, 200)); await d.accept(); });
  const warns = [];
  page.on('console', m => { if (/preimage|L2 preprint|drawing-design/.test(m.text())) warns.push(m.text().slice(0, 200)); });
  await page.goto('https://zhanglihui2026.github.io/runye-irrigation/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { try { ryJumpToSection('pipePlanSection'); } catch (e) { } });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
    window.currentPlotId = 'P1';
    window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }];
    window.measuredArea = 66000; try { ppLoadPolygon(); } catch (e) { }
  });
  await page.waitForTimeout(4500);

  /* 造 canonical：用当前运行时状态走一遍 adapter（与 singlePlotCanonical 同口径） */
  const seed = await page.evaluate(() => {
    const model = window.RyDrawingDesignModel, adapter = window.RyDrawingDesignLegacyAdapter;
    if (!model || !adapter) return { err: 'model/adapter 缺失' };
    const st = window.ppGetState();
    const imp = adapter.fromProjectSnapshot({
      currentPlotId: 'P1', measuredPolygon: window.measuredPolygon,
      measuredPolygonSource: window.measuredPolygonSource || 'legacy-project',
      geoBase: window.__runyeGeoBase || null, mapFramePoly: window.__runyeMapFramePoly || null,
      pipePlan: st
    }, { projectId: 'legacy-project:P1', plotId: 'P1', frameId: 'legacy-frame:P1' });
    if (!imp || !imp.ok) return { err: 'import fail: ' + JSON.stringify(imp && imp.error) };
    const design = imp.design;
    const v = model.validate(design);
    /* 模拟旧存档：canonical 里多一条 v1138 时代的自动主管（运行时已无注册） */
    const plot = design.plots[0];
    plot.network.mainPipes.push([{ x: 10, y: -10 }, { x: 200, y: -10 }]);
    const ids = plot.network.ids || (plot.network.ids = { main: [], branch: [], subBranch: [] });
    ids.main = ids.main || [];
    while (ids.main.length < plot.network.mainPipes.length) ids.main.push('m' + (ids.main.length + 1));
    window.__runyeSingleCanonicalDesign = JSON.parse(JSON.stringify(design));
    return { valid: v.ok, errs: v.ok ? null : v.errors, mains: plot.network.mainPipes.length, runtimeMains: (st.mainPipes || []).length };
  });
  console.log('[seed]', JSON.stringify(seed));

  dialogs.length = 0; warns.length = 0;
  await page.evaluate(() => { try { ppSetZoneAngleDeg(45); } catch (e) { } });
  await page.waitForTimeout(3500);
  const res = await page.evaluate(() => ({
    failure: window.__runyeSingleL2CommitFailure || null,
    runtimeMains: (window.ppGetState().mainPipes || []).length,
    branchN: (window.ppGetState().branchPipes || []).length,
    canonicalMains: window.__runyeSingleCanonicalDesign ? window.__runyeSingleCanonicalDesign.plots[0].network.mainPipes.length : -1,
    angle: window.__ppZoneAngleDeg !== undefined ? window.__ppZoneAngleDeg : null
  }));
  console.log('[angle→45] dialogs=', JSON.stringify(dialogs));
  console.log('[state]', JSON.stringify(res));
  console.log('[warns]', JSON.stringify(warns.slice(0, 5)));
  await browser.close();
})();
