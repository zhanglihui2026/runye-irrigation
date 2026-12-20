/* v1158 抽屉「打不开」复现：模拟用户首次进地图页（还没点过「比选」）就点右缘标签。
   目的：分清两种可能——① 面板压根没建（标签点下去只报「面板还没准备好」）；
   ② 面板建了但被 data-ry-has-data 守卫拦下（只闪黄框，用户看不出任何变化）。 */
import { chromium } from 'playwright';
const base = process.env.RY_BASE || 'http://127.0.0.1:8768';

const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 }, serviceWorkers: 'block' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(String(e).slice(0, 200)));
p.on('dialog', async d => { try { await d.accept(); } catch (e) { } });

await p.goto(base + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 40000 });
await p.waitForTimeout(1500);
await p.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });

await p.evaluate(() => { try { window.ryJumpToSection('onlineMapSection'); } catch (e) { } });
await p.waitForTimeout(2500);
await p.evaluate(() => {
  document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
  try { window.RyMapFlowDemo.refresh(); } catch (e) { }
});
await p.waitForTimeout(1200);

const before = await p.evaluate(() => {
  const panel = document.getElementById('mapEconDetailPanel');
  const rail = document.querySelector('#onlineMapSection .ry-map-rail');
  const tabs = [...document.querySelectorAll('#onlineMapSection .ry-map-rail-tab')].map(b => ({
    key: b.getAttribute('data-ry-rail'), text: b.textContent, open: b.classList.contains('open'),
    expanded: b.getAttribute('aria-expanded'), title: b.title
  }));
  return {
    railExists: !!rail,
    tabs,
    panelExists: !!panel,
    panelHidden: panel ? panel.hidden : null,
    hasData: panel ? panel.getAttribute('data-ry-has-data') : null,
    bodyText: panel ? (panel.querySelector('.ep-body') || {}).textContent : null,
    drawerOpenState: (() => { try { return window.RyMapRightDrawer.state(); } catch (e) { return 'err'; } })()
  };
});

/* 用户动作：直接点「比选明细」标签 */
const clickResult = await p.evaluate(() => {
  const tab = document.querySelector('#onlineMapSection .ry-map-rail-tab[data-ry-rail="econ"]');
  if (!tab) return { clicked: false };
  tab.click();
  const panel = document.getElementById('mapEconDetailPanel');
  const cs = panel ? getComputedStyle(panel) : null;
  return {
    clicked: true,
    panelHidden: panel ? panel.hidden : null,
    panelDisplay: cs ? cs.display : null,
    panelRect: panel ? (() => { const r = panel.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; })() : null,
    tabOpen: tab.classList.contains('open'),
    tabHint: tab.classList.contains('is-hint'),
    tabTitle: tab.title
  };
});
await p.waitForTimeout(600);
await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/v1158_panel_open_attempt.png' });

/* 空态里的「去点『比选』」是否把视线带回左栏主按钮 */
const jump = await p.evaluate(() => {
  const b = document.getElementById('mapEconJump');
  const run = document.getElementById('mapEconRun');
  if (!b || !run) return { hasJump: !!b, hasRun: !!run };
  b.click();
  const r = run.getBoundingClientRect();
  return { hasJump: true, flashed: run.classList.contains('is-flash'),
    runRect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    inViewport: r.top >= 0 && r.bottom <= window.innerHeight };
});
await p.waitForTimeout(500);

console.log(JSON.stringify({ before, clickResult, jump, errs }, null, 1));
await ctx.close(); await B.close();
