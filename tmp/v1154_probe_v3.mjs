/* v1154 探针 v3：目标阀门改选「离画布左上角最远」的一个（左上角被 #ppStatusPanel 覆盖，
   鼠标事件到不了画布）；先断言 elementFromPoint 命中画布，再验 hover 高亮环与落点吸附。 */
import { chromium } from 'playwright';
const root = process.env.RY_ROOT || 'C:/Users/AHS/runye-irrigation';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const p = await ctx.newPage();
p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
const logs = [];
p.on('console', m => { const t = m.text(); if (/drawing-design|L2|preimage|不一致|未完成|manual/i.test(t)) logs.push(m.type() + ': ' + t.slice(0, 300)); });
p.on('pageerror', e => logs.push('pageerror: ' + String(e).slice(0, 300)));

async function boot() {
  await p.goto('file:///' + root + '/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForTimeout(2600);
  /* ★前置：关掉全屏公告遮罩 .ry-ann-mask（z 11990，会拦掉画布上所有鼠标事件） */
  await p.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch(e){} 
    const x=document.querySelector('.ry-ann-x'); if(x){try{x.click();}catch(e){}}
    const b=[].slice.call(document.querySelectorAll('.ry-ann-btn')).find(n=>/开始使用|知道了|关闭/.test(n.textContent||'')); if(b){try{b.click();}catch(e){}} });
  await p.waitForTimeout(600);
  await p.evaluate(() => { const it = Array.from(document.querySelectorAll('a,button,li,span,div')); const n = it.find(x => (x.textContent || '').trim() === '分区与管路' && x.offsetParent !== null); if (n) n.click(); });
  await p.waitForTimeout(1800);
  await p.evaluate(() => {
    window.measuredPolygon = [{ x: 0, y: 0 }, { x: 526, y: 0 }, { x: 526, y: 535 }, { x: 0, y: 535 }]; window.measuredArea = 253467; window.ppLoadPolygon();
    const s = (id, v) => { const e = document.getElementById(id); if (!e) return; e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
    s('planN', 12); s('planTapeLaySide', 100); window.calcPlan(); window.ppSetZoneAngleDeg(3.3); window.ppRender();
  });
  await p.waitForTimeout(900);
  await p.evaluate(() => { const b = document.getElementById('ppGenerate'); if (b) b.click(); });
  await p.waitForTimeout(2800);
  await p.evaluate(() => { const b = document.getElementById('ppManualMainBtn'); if (b) b.click(); });
  await p.waitForTimeout(400);
}

/* 选目标阀门：显示位离画布左上角最远（避开状态面板/工具条覆盖区），返回其画布坐标 */
async function pickValve() {
  return p.evaluate(() => {
    const st = window.ppGetState();
    const disp = window.ppGetPipeDisplayGeometry(st.mainPipes, st.branchPipes, st.valves, 20);
    const cv = document.getElementById('ppCanvas');
    let best = null;
    st.valves.forEach((v, i) => {
      const d = disp.valves[i] || v;
      const c = window.ppMapToCanvas(d.x, d.y);
      const score = Math.min(c.x, 900) + Math.min(c.y, 700);   // 越大越居中/越远
      if (!best || score > best.score) best = { i: i, score: score, canvas: { x: c.x, y: c.y }, design: { x: v.x, y: v.y }, disp: { x: d.x, y: d.y } };
    });
    const r = cv.getBoundingClientRect();
    return Object.assign(best, { rect: { x: r.left, y: r.top, w: r.width, h: r.height }, attr: { w: cv.width, h: cv.height } });
  });
}
async function ringPixels(cx, cy) {
  return p.evaluate((c) => {
    const g = document.getElementById('ppCanvas').getContext('2d');
    let stroke = 0, core = 0;
    for (let a = 0; a < 360; a += 5) {
      const rad = a * Math.PI / 180;
      for (const rr of [13, 14, 15, 16]) {
        const d = g.getImageData(Math.round(c.x + Math.cos(rad) * rr), Math.round(c.y + Math.sin(rad) * rr), 1, 1).data;
        if (d[3] > 40 && d[2] > d[0] + 25 && d[2] > 150) stroke++;
      }
      for (const rr of [3, 6, 9]) {
        const d = g.getImageData(Math.round(c.x + Math.cos(rad) * rr), Math.round(c.y + Math.sin(rad) * rr), 1, 1).data;
        if (d[3] > 200 && d[0] > 225 && d[1] > 225 && d[2] > 225) core++;
      }
    }
    return { stroke, core };
  }, { x: cx, y: cy });
}

const out = {};
await boot();
const tv = await pickValve();
const k = tv.rect.w / tv.attr.w;
const page = { x: tv.rect.x + tv.canvas.x * k, y: tv.rect.y + tv.canvas.y * k };
out.target = { idx: tv.i, canvas: tv.canvas, page: { x: Math.round(page.x), y: Math.round(page.y) }, design: tv.design };
out.hitEl = await p.evaluate((pt) => {
  const e = document.elementFromPoint(pt.x, pt.y);
  return e ? (e.tagName + '#' + (e.id || '') + '.' + String(e.getAttribute('class') || '').split(' ')[0]) : null;
}, page);

const before = await ringPixels(tv.canvas.x, tv.canvas.y);
await p.mouse.move(page.x, page.y + 10);        // 10px ≈ 6m，落在 16.7m 阀门容差内
await p.waitForTimeout(400);
const onHover = await ringPixels(tv.canvas.x, tv.canvas.y);
await p.mouse.move(page.x + 340, page.y + 260);
await p.waitForTimeout(400);
const away = await ringPixels(tv.canvas.x, tv.canvas.y);
out.hoverRing = { before, onHover, away };

/* 落点：hover 位置点一下 → 远端第二点 → 双击收线 → 读 mainPipes/manualMeta */
await p.mouse.move(page.x, page.y + 10);
await p.waitForTimeout(200);
await p.mouse.down(); await p.mouse.up();
await p.waitForTimeout(250);
const far = { x: page.x + 300, y: page.y + 240 };
await p.mouse.move(far.x, far.y);
await p.waitForTimeout(200);
await p.mouse.down(); await p.mouse.up();
await p.waitForTimeout(250);
await p.mouse.dblclick(far.x, far.y);
await p.waitForTimeout(800);
out.commit = await p.evaluate((vd) => {
  const s = window.ppGetState();
  const lines = s.mainPipes || [];
  if (!lines.length) return { added: false, mains: 0 };
  const idx = lines.length - 1;
  const pid = s.pipeIds && s.pipeIds.main ? s.pipeIds.main[idx] : null;
  const meta = pid && s.manualMeta ? s.manualMeta[pid] : null;
  const p0 = lines[idx][0];
  return {
    added: true, mains: lines.length, pid: pid, pts: lines[idx].length,
    first: { x: +p0.x.toFixed(4), y: +p0.y.toFixed(4) },
    equalsValveDesign: Math.abs(p0.x - vd.x) < 1e-3 && Math.abs(p0.y - vd.y) < 1e-3,
    anchors: meta ? meta.anchors : null, stale: meta ? !!meta.stale : null
  };
}, tv.design);

out.scale = await p.evaluate(() => {
  const a = window.ppMapToCanvas(0, 0), b = window.ppMapToCanvas(100, 100);
  const mpp = 100 / Math.hypot(b.x - a.x, b.y - a.y);
  const TS = window.RyTrunkSnap || {};
  return { mpp: +mpp.toFixed(3), snapPx: TS.SNAP_PX, mult: TS.COUPLER_PX_MULT,
    tolM: +(TS.SNAP_PX * mpp).toFixed(2), nodeTolM: +(TS.SNAP_PX * TS.COUPLER_PX_MULT * mpp).toFixed(2),
    old2mInPx: +(2 / mpp).toFixed(2) };
});
out.logs = logs.slice(-12);
out.fail = await p.evaluate(() => window.__runyeSingleL2CommitFailure || null);
console.log(JSON.stringify(out, null, 1));
await p.screenshot({ path: root + '/tmp/v1154_probe_v3.png' });
await ctx.close(); await B.close();
