/* 复现「分区变化后自动布管未完成：当前画布与规范设计不一致：partition、network」
   假设：旧存档的规范设计（__runyeSingleCanonicalDesign）里仍留着 v1138 之前的自动主管，
   而 v1150 起运行时加载即洗掉这些无 manualMeta 注册的主管 ⇒ preimage(运行时) 与
   canonical 的 network 不一致 ⇒ 任何分区参数调整都被 fail-closed 拦住。
   本探针用「往 canonical 里塞一条无注册主管」模拟旧存档，再看改角度是否报同一弹窗。 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.message().slice(0, 160)); await d.accept(); });
  const warns = [];
  page.on('console', m => { if (m.type() === 'warning' || /preimage|L2/.test(m.text())) warns.push(m.text().slice(0, 160)); });
  page.on('pageerror', e => warns.push('PAGEERROR ' + e.message.slice(0, 160)));

  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { try { ryJumpToSection('pipePlanSection'); } catch (e) { } });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
    window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }];
    window.measuredArea = 66000; try { ppLoadPolygon(); } catch (e) { }
  });
  await page.waitForTimeout(4500);

  const base = await page.evaluate(() => {
    const st = window.ppGetState();
    const cd = window.__runyeSingleCanonicalDesign;
    return {
      hasCanonical: !!cd,
      canonicalMains: cd ? cd.plots[0].network.mainPipes.length : -1,
      canonicalIds: cd ? JSON.stringify(cd.plots[0].network.ids.main) : '',
      runtimeMains: (st.mainPipes || []).length,
      manualMetaKeys: Object.keys(st.manualMeta || {}),
      branchN: (st.branchPipes || []).length, valveN: (st.valves || []).length
    };
  });
  console.log('[base]', JSON.stringify(base));

  /* A) 干净状态改角度：不应报错 */
  dialogs.length = 0;
  await page.evaluate(() => { try { ppSetZoneAngleDeg(30); } catch (e) { } });
  await page.waitForTimeout(2500);
  console.log('[A clean angle→30] dialogs=', JSON.stringify(dialogs),
    'failure=', await page.evaluate(() => window.__runyeSingleL2CommitFailure || null));

  /* B) 往 canonical 塞一条「旧版自动主管」，模拟旧存档 */
  const inject = await page.evaluate(() => {
    const cd = window.__runyeSingleCanonicalDesign;
    if (!cd) return 'no canonical';
    const plot = cd.plots[0];
    plot.network.mainPipes.push([{ x: 10, y: -10 }, { x: 200, y: -10 }]);
    const ids = plot.network.ids || (plot.network.ids = { main: [], branch: [], subBranch: [] });
    ids.main = ids.main || [];
    while (ids.main.length < plot.network.mainPipes.length) ids.main.push('m' + (ids.main.length + 1));
    return { mains: plot.network.mainPipes.length, ids: ids.main };
  });
  console.log('[B inject legacy main]', JSON.stringify(inject));

  dialogs.length = 0; warns.length = 0;
  await page.evaluate(() => { try { ppSetZoneAngleDeg(45); } catch (e) { } });
  await page.waitForTimeout(3000);
  const after = await page.evaluate(() => ({
    failure: window.__runyeSingleL2CommitFailure || null,
    runtimeMains: (window.ppGetState().mainPipes || []).length,
    branchN: (window.ppGetState().branchPipes || []).length,
    canonicalMains: window.__runyeSingleCanonicalDesign ? window.__runyeSingleCanonicalDesign.plots[0].network.mainPipes.length : -1
  }));
  console.log('[C legacy+angle→45] dialogs=', JSON.stringify(dialogs));
  console.log('[C state]', JSON.stringify(after));
  console.log('[C warns]', JSON.stringify(warns.slice(0, 4)));
  await browser.close();
})();
