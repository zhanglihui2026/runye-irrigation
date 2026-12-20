'use strict';
/* 基线对比：同一探针对「HEAD worktree」与「当前工作区」各跑一遍。
   输出：0° 时管线/阀门的坐标指纹（必须逐位相同）+ 8° 时的不合格线数（应变 0）。 */
import { chromium } from 'playwright';
const BROWSER = await chromium.launch({ headless: true, channel: 'msedge' });

async function run(root, angle, W, H, mu, side) {
  const ctx = await BROWSER.newContext({ viewport: { width: 1600, height: 1000 } });
  const p = await ctx.newPage();
  p.on('dialog', async d => { try { await d.dismiss(); } catch (e) { } });
  await p.goto('file:///' + root.replace(/\\/g, '/') + '/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForTimeout(2600);
  await p.evaluate(() => {
    const items = Array.from(document.querySelectorAll('a,button,li,span,div'));
    const nav = items.find(n => (n.textContent || '').trim() === '分区与管路' && n.offsetParent !== null);
    if (nav) nav.click();
  });
  await p.waitForTimeout(1800);
  await p.evaluate(({ W, H, mu, side, angle }) => {
    window.measuredPolygon = [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }];
    window.measuredArea = W * H;
    window.ppLoadPolygon();
    const setVal = (id, v) => { const el = document.getElementById(id); if (!el) return; el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); };
    const mode = document.getElementById('planZoneMode'); if (mode) { mode.value = 'manual'; mode.dispatchEvent(new Event('change', { bubbles: true })); }
    setVal('planZoneMuManual', mu); setVal('planTapeLaySide', side);
    window.calcPlan();
    window.ppSetZoneAngleDeg(angle);
    window.ppRender();
  }, { W, H, mu, side, angle });
  await p.waitForTimeout(800);
  await p.evaluate(() => { const btn = document.getElementById('ppGenerate'); if (btn) btn.click(); });
  await p.waitForTimeout(2400);
  const o = await p.evaluate(() => {
    const dd = window.tlDiagramData || {}, cuts = window.RunyeBridge.getZoneCuts(), f = cuts && cuts.frame;
    const fmt = n => Math.round(n * 1000) / 1000;
    const one = L => Array.isArray(L) ? L.map(q => fmt(q.x) + ',' + fmt(q.y)).join(' ') : (L && typeof L === 'object' ? fmt(L.x) + ',' + fmt(L.y) : '?');
    const lines = a => (a || []).map(L => Array.isArray(L) && Array.isArray(L[0]) ? L.map(one).join('>') : one(L)).join(' | ');
    const sig = [lines(dd.mainPipes), lines(dd.branchPipes), lines(dd.valves), lines(dd.subBranchPipes)].join(' ## ');
    let bad = 0, checked = 0;
    if (f) {
      const ring = f.poly;
      function distToRing(q) {
        let best = Infinity;
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          const a = ring[j], b2 = ring[i], dx = b2.x - a.x, dy = b2.y - a.y, L2 = dx * dx + dy * dy;
          let t = L2 < 1e-12 ? 0 : ((q.x - a.x) * dx + (q.y - a.y) * dy) / L2;
          t = Math.max(0, Math.min(1, t));
          best = Math.min(best, Math.hypot(q.x - (a.x + dx * t), q.y - (a.y + dy * t)));
        }
        return best;
      }
      const cells = cuts.cols * cuts.rows;
      for (let zi = 0; zi < cells; zi++) {
        const c = zi % cuts.cols, r = Math.floor(zi / cuts.cols);
        const x0 = cuts.xPos[c], x1 = cuts.xPos[c + 1], y0 = cuts.yPos[r], y1 = cuts.yPos[r + 1];
        [['b', (dd.branchPipes || [])[zi]], ['m', (dd.mainPipes || [])[zi]]].forEach(([k, L]) => {
          if (!L || L.length < 2) return;
          checked++;
          const a = L[0], z = L[L.length - 1], ga = f.toGrid(a), gz = f.toGrid(z);
          const vertical = Math.abs(ga.x - gz.x) < Math.abs(ga.y - gz.y);
          const eg = vertical ? [{ x: ga.x, y: y0 }, { x: ga.x, y: y1 }] : [{ x: x0, y: ga.y }, { x: x1, y: ga.y }];
          const ex = eg.map(f.toWorld);
          const latOk = vertical ? (ga.x >= x0 - 0.01 && ga.x <= x1 + 0.01) : (ga.y >= y0 - 0.01 && ga.y <= y1 + 0.01);
          const okA = Math.min(Math.hypot(a.x - ex[0].x, a.y - ex[0].y), Math.hypot(a.x - ex[1].x, a.y - ex[1].y)) < 0.8 || distToRing(ga) < 0.8;
          const okZ = Math.min(Math.hypot(z.x - ex[1].x, z.y - ex[1].y), Math.hypot(z.x - ex[0].x, z.y - ex[0].y)) < 0.8 || distToRing(gz) < 0.8;
          if (!latOk || !okA || !okZ) bad++;
        });
      }
    }
    let h = 0; for (let i = 0; i < sig.length; i++) { h = (h * 31 + sig.charCodeAt(i)) | 0; }
    return { nM: (dd.mainPipes || []).length, nB: (dd.branchPipes || []).length, hash: h, sigLen: sig.length, checked, bad, cols: cuts && cuts.cols, rows: cuts && cuts.rows };
  });
  await ctx.close();
  return o;
}

const BASE = 'C:/Users/AHS/_ry_base';
const CURR = 'C:/Users/AHS/runye-irrigation';
for (const angle of [0, 8]) {
  const a = await run(BASE, angle, 384, 502, 17, 100);
  const b = await run(CURR, angle, 384, 502, 17, 100);
  console.log('\n===== angle=' + angle + ' =====');
  console.log('HEAD    : ' + JSON.stringify(a));
  console.log('工作区  : ' + JSON.stringify(b));
  console.log('指纹相同: ' + (a.hash === b.hash ? '是 ✓' : '否 ✗'));
  console.log('不合格  : ' + a.bad + ' → ' + b.bad);
}
await BROWSER.close();
