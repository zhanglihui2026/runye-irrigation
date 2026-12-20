import { chromium } from 'playwright';

const b = await chromium.launch({ headless: true, channel: 'msedge' });
const p = await b.newPage({ viewport: { width: 1600, height: 1000 } });
const errs = [];
p.on('pageerror', e => errs.push(e.message));
await p.goto('file:///C:/Users/AHS/runye-irrigation/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(1600);
await p.evaluate(() => {
  const st = window.RyTerrainUI.state;
  st.plots = [{ id: 'p', poly: [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 100 }, { x: 0, y: 100 }] }];
  document.getElementById('mtnInitSite').click();
});
await p.waitForTimeout(250);

const snap = () => p.evaluate(() => ({
  sel: window.RyTerrainUI.state.mountain.selectedZoneId,
  n: window.RyTerrainUI.state.mountain.zones.length,
  names: window.RyTerrainUI.state.mountain.zones.map(z => z.name),
  status: (document.getElementById('mtnStatus') || {}).textContent,
  cutPts: document.querySelectorAll('.t-mountain-cut-pt').length
}));
const zoneBox = id => p.evaluate(zoneId => {
  const e = document.querySelector('[data-mtn-zone="' + zoneId + '"]');
  const r = e.getBoundingClientRect();
  return { id: zoneId, x: r.x, y: r.y, w: r.width, h: r.height };
}, id);
const clickPts = async pts => {
  for (const [x, y] of pts) {
    await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(90);
  }
};

// 初始单分区
const init = await p.evaluate(() => ({
  ids: window.RyTerrainUI.state.mountain.zones.map(z => z.id),
  box: (() => { const r = document.querySelector('.t-mountain-zone').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()
}));
const firstId = init.ids[0];

// 第一刀：先点目标（不落点），再水平切
await p.evaluate(() => document.getElementById('mtnSplitMode').click());
await p.waitForTimeout(120);
await p.mouse.click(init.box.x + init.box.w * 0.5, init.box.y + init.box.h * 0.5);
await p.waitForTimeout(120);
console.log('选第一刀目标后:', JSON.stringify(await snap()));
const y1 = init.box.y + init.box.h * 0.5;
await clickPts([[init.box.x - 25, y1], [init.box.x + init.box.w * 0.4, y1], [init.box.x + init.box.w * 0.7, y1], [init.box.x + init.box.w + 25, y1]]);
await p.keyboard.press('Enter'); await p.waitForTimeout(350);
const s1 = await snap();
console.log('第一刀后:', JSON.stringify(s1));

// 找留下来的区
const allIds = await p.evaluate(() => window.RyTerrainUI.state.mountain.zones.map(z => z.id));
const keepId = allIds.find(id => id !== s1.sel);
const keep = await zoneBox(keepId);
console.log('留下来的区:', JSON.stringify(keep));

// 第二刀：进 split → 点留下来的区（只选目标不落点）→ 从相邻分区外侧起笔竖切
await p.evaluate(() => document.getElementById('mtnSplitMode').click()); // 退出
await p.waitForTimeout(120);
await p.evaluate(() => document.getElementById('mtnSplitMode').click()); // 进入
await p.waitForTimeout(120);
await p.mouse.click(keep.x + keep.w * 0.5, keep.y + keep.h * 0.5);
await p.waitForTimeout(120);
const afterPick = await snap();
console.log('选留下来的区后:', JSON.stringify(afterPick), 'selIsKeep=', afterPick.sel === keepId, 'cutPts=', afterPick.cutPts);

const x2 = keep.x + keep.w * 0.5;
const ytop = keep.y - 15, ybot = keep.y + keep.h + 15;
await clickPts([[x2, ytop], [x2, keep.y + keep.h * 0.35], [x2, keep.y + keep.h * 0.7], [x2, ybot]]);
await p.keyboard.press('Enter'); await p.waitForTimeout(350);
const s2 = await snap();
console.log('第二刀后:', JSON.stringify(s2));
console.log('pageerrors=', JSON.stringify(errs));
await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_v1172_resplit.png' });
await b.close();
