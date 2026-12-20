/* v1153 反向验证：修好「旧存档垃圾主管」误拦之后，preimage 防线本身不能松。
   A) 手绘主管（manualMeta 有注册）几何不一致 ⇒ 仍应拦，报 network
   B) 边界被改 ⇒ 仍应拦，报 boundary
   C) 只有 partition 差异 ⇒ 放行（既有口径）
   D) stale 注册项 ⇒ 两侧都剔除，不拦 */
const { chromium } = require('playwright');
const URL = 'http://127.0.0.1:8768/index.html';
async function fresh(browser) {
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  page.__dialogs = [];
  page.on('dialog', async d => { page.__dialogs.push(d.message().slice(0, 160)); await d.accept(); });
  await page.goto(URL, { waitUntil: 'load', timeout: 60000 });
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
  return page;
}

/* 模拟用户手绘主管：写进运行时 pp 状态（ppState 是闭包私有，只能走 ppGetState/ppSetState）。
   stale=true 模拟绑定断裂（重锚失败）的手绘主管。 */
async function addManualMain(page, seg, stale) {
  return page.evaluate(({ seg, stale }) => {
    const st = window.ppGetState();
    st.mainPipes = [[{ x: seg.x1, y: seg.y1 }, { x: seg.x2, y: seg.y2 }]];
    st.pipeIds = st.pipeIds || { main: [], branch: [], subbranch: [] };
    st.pipeIds.main = ['m1'];
    st.manualMeta = { m1: { anchors: [], points: [], stale: !!stale } };
    window.ppSetState(st);
    const after = window.ppGetState();
    return { mains: after.mainPipes.length, ids: after.pipeIds.main, meta: Object.keys(after.manualMeta || {}) };
  }, { seg, stale });
}
async function seedCanonical(page, mutate) {
  return page.evaluate((mutateSrc) => {
    const model = window.RyDrawingDesignModel, adapter = window.RyDrawingDesignLegacyAdapter;
    const st = window.ppGetState();
    const imp = adapter.fromProjectSnapshot({
      currentPlotId: 'P1', measuredPolygon: window.measuredPolygon,
      measuredPolygonSource: 'legacy-project', geoBase: null, mapFramePoly: null, pipePlan: st
    }, { projectId: 'legacy-project:P1', plotId: 'P1', frameId: 'legacy-frame:P1' });
    if (!imp || !imp.ok) return { err: 'import fail' };
    const design = JSON.parse(JSON.stringify(imp.design));
    const plot = design.plots[0];
    plot.network.ids = plot.network.ids || { main: [], branch: [], subBranch: [] };
    plot.network.ids.main = plot.network.ids.main || [];
    window.__runyeSingleCanonicalDesign = design;
    if (mutateSrc) { const fn = new Function('plot', mutateSrc); fn(plot); }
    return { ok: true, mains: plot.network.mainPipes.length, ids: plot.network.ids.main };
  }, mutate);
}
const result = (page) => page.evaluate(() => ({
  failure: window.__runyeSingleL2CommitFailure || null,
  branchN: (window.ppGetState().branchPipes || []).length,
  mains: (window.ppGetState().mainPipes || []).length,
  canonMains: window.__runyeSingleCanonicalDesign ? window.__runyeSingleCanonicalDesign.plots[0].network.mainPipes.length : -1
}));

(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });

  /* A) 手绘主管注册在运行时、canonical 里同 id 但几何不同 ⇒ 必须仍拦 */
  let page = await fresh(browser);
  await addManualMain(page, { x1: 5, y1: -20, x2: 250, y2: -20 }, false);
  console.log('[A seed]', JSON.stringify(await seedCanonical(page,
    'plot.network.mainPipes=[[{x:5,y:-20},{x:250,y:-20}]];plot.network.ids.main=["m1"];')));
  page.__dialogs.length = 0;
  await page.evaluate(() => { try { ppSetZoneAngleDeg(45); } catch (e) { } });
  await page.waitForTimeout(3000);
  console.log('[A 手绘主管几何一致→放行]', JSON.stringify(await result(page)), 'dialogs=', JSON.stringify(page.__dialogs));
  await page.close();

  /* A2) canonical 的已注册主管几何 vs 运行时不同 ⇒ 拦 network */
  page = await fresh(browser);
  await addManualMain(page, { x1: 5, y1: -20, x2: 250, y2: -20 }, false);
  await seedCanonical(page, 'plot.network.mainPipes=[[{x:5,y:-60},{x:250,y:-60}]];plot.network.ids.main=["m1"];');
  page.__dialogs.length = 0;
  await page.evaluate(() => { try { ppSetZoneAngleDeg(45); } catch (e) { } });
  await page.waitForTimeout(3000);
  console.log('[A2 手绘主管几何不一致→应拦]', JSON.stringify(await result(page)), 'dialogs=', JSON.stringify(page.__dialogs));
  await page.close();

  /* B) 边界被改 ⇒ 拦 boundary */
  page = await fresh(browser);
  await seedCanonical(page, 'plot.geometry.boundary=[{x:0,y:0},{x:290,y:0},{x:290,y:-220},{x:0,y:-220}];');
  page.__dialogs.length = 0;
  await page.evaluate(() => { try { ppSetZoneAngleDeg(45); } catch (e) { } });
  await page.waitForTimeout(3000);
  console.log('[B 边界不一致→应拦]', JSON.stringify(await result(page)), 'dialogs=', JSON.stringify(page.__dialogs));
  await page.close();

  /* D) stale 注册项（绑定断裂）⇒ 两侧都剔除，放行 */
  page = await fresh(browser);
  await addManualMain(page, { x1: 5, y1: -20, x2: 250, y2: -20 }, true);
  await seedCanonical(page, 'plot.network.mainPipes=[];plot.network.ids.main=[];');
  page.__dialogs.length = 0;
  await page.evaluate(() => { try { ppSetZoneAngleDeg(45); } catch (e) { } });
  await page.waitForTimeout(3000);
  console.log('[D stale 主管→放行]', JSON.stringify(await result(page)), 'dialogs=', JSON.stringify(page.__dialogs));
  await page.close();

  await browser.close();
})();
