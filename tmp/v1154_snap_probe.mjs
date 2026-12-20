/* v1154 手绘主管吸附探针（v2，每用例独立重载，避免草稿串场）
   ① RyTrunkSnap 参数在页面上可得 & 真实比例尺下 14px/28px 折合多少米、旧口径 2m 折合多少 px；
   ② hover 时阀门符号上真的出现吸附高亮环（画布像素采样，不靠闭包变量）；
   ③ 点阀门符号下方 20px（≈12m，旧 2m 口径必漏）能吸住 → 收线落点 == 阀门设计位；
     点 42px（≈25m）不吸 → 落点 != 阀门设计位；
   ④ 收线后 manualMeta.anchors 只记阀门吸附（带 vi）。 */
import { chromium } from 'playwright';
const root = process.env.RY_ROOT || 'C:/Users/AHS/runye-irrigation';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const p = await ctx.newPage();
p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });

async function boot() {
  await p.goto('file:///' + root + '/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForTimeout(2600);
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

async function envNow() {
  return p.evaluate(() => {
    const st = window.ppGetState();
    const TS = window.RyTrunkSnap || null;
    const disp = window.ppGetPipeDisplayGeometry(st.mainPipes, st.branchPipes, st.valves, 20);
    const a = window.ppMapToCanvas(0, 0), b = window.ppMapToCanvas(100, 100);
    const mpp = 100 / Math.hypot(b.x - a.x, b.y - a.y);
    const cv = document.getElementById('ppCanvas');
    const r = cv.getBoundingClientRect();
    const v0 = st.valves[0], d0 = disp.valves[0];
    const cvp = window.ppMapToCanvas(d0.x, d0.y);
    return {
      snapPx: TS ? TS.SNAP_PX : null, mult: TS ? TS.COUPLER_PX_MULT : null,
      mpp: +mpp.toFixed(3),
      tolM: +((TS ? TS.SNAP_PX : 14) * mpp).toFixed(2),
      nodeTolM: +((TS ? TS.SNAP_PX * TS.COUPLER_PX_MULT : 28) * mpp).toFixed(2),
      old2mInPx: +(2 / mpp).toFixed(2),
      valveDesign: { x: +v0.x.toFixed(4), y: +v0.y.toFixed(4) },
      valveCanvas: { x: +cvp.x.toFixed(1), y: +cvp.y.toFixed(1) },
      rect: { x: r.left, y: r.top, w: r.width, h: r.height },
      attr: { w: cv.width, h: cv.height },
      counts: { valves: st.valves.length, mains: st.mainPipes.length, branches: st.branchPipes.length },
      modeActive: (() => { const b = document.getElementById('ppManualMainBtn'); return b ? b.classList.contains('active') : null; })()
    };
  });
}

/* 画布像素采样：以 (cx,cy) 为心、半径 [r0,r1] 的环上有多少「蓝色描边」像素 */
async function ringPixels(cx, cy) {
  return p.evaluate((c) => {
    const cv = document.getElementById('ppCanvas');
    const g = cv.getContext('2d');
    let blue = 0, white = 0;
    for (let side = 0; side < 360; side += 6) {
      const a = side * Math.PI / 180;
      for (const rad of [12, 13, 14, 15, 16]) {
        const d = g.getImageData(Math.round(c.x + Math.cos(a) * rad), Math.round(c.y + Math.sin(a) * rad), 1, 1).data;
        if (d[3] > 40 && d[2] > d[0] + 30 && d[2] > 90) blue++;
        if (d[3] > 40 && d[0] > 210 && d[1] > 210 && d[2] > 210) white++;
      }
    }
    return { blue, white };
  }, { x: cx, y: cy });
}

const results = {};
/* 用例 1：hover 高亮环 */
await boot();
let env = await envNow();
const k = env.rect.w / env.attr.w;
const toPage = (c) => ({ x: env.rect.x + c.x * k, y: env.rect.y + c.y * k });
const v0page = toPage(env.valveCanvas);
const ringBefore = await ringPixels(env.valveCanvas.x, env.valveCanvas.y);
await p.mouse.move(v0page.x, v0page.y + 12);
await p.waitForTimeout(350);
const ringHover = await ringPixels(env.valveCanvas.x, env.valveCanvas.y);
await p.mouse.move(v0page.x + 300, v0page.y + 260);
await p.waitForTimeout(350);
const ringAway = await ringPixels(env.valveCanvas.x, env.valveCanvas.y);
results.hoverRing = { before: ringBefore, onHover: ringHover, afterAway: ringAway };

/* 用例 2/3：落点吸附（各自重载，避免草稿串场） */
async function caseAt(offPx) {
  await boot();
  const e = await envNow();
  const kk = e.rect.w / e.attr.w;
  const pg = (c) => ({ x: e.rect.x + c.x * kk, y: e.rect.y + c.y * kk });
  const v = pg(e.valveCanvas);
  await p.mouse.move(v.x, v.y + offPx);
  await p.waitForTimeout(220);
  await p.mouse.down(); await p.mouse.up();
  await p.waitForTimeout(220);
  /* 远端空处第二点，然后双击收线 */
  const far = { x: v.x + 240, y: v.y + 220 };
  await p.mouse.move(far.x, far.y);
  await p.waitForTimeout(160);
  await p.mouse.down(); await p.mouse.up();
  await p.waitForTimeout(200);
  await p.mouse.dblclick(far.x, far.y);
  await p.waitForTimeout(700);
  const st = await p.evaluate(() => {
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
      anchors: meta ? meta.anchors : null, stale: meta ? !!meta.stale : null
    };
  });
  const eq = (a, b) => !!a && Math.abs(a.x - b.x) < 1e-3 && Math.abs(a.y - b.y) < 1e-3;
  return Object.assign(st, { offPx: offPx, equalsValveDesign: eq(st.first, e.valveDesign), distM: +(Math.abs(offPx) * e.mpp).toFixed(2) });
}

results.near20px = await caseAt(20);
results.far42px = await caseAt(42);
results.env = env;
console.log(JSON.stringify(results, null, 1));
await p.screenshot({ path: root + '/tmp/v1154_snap_probe.png' });
await ctx.close(); await B.close();
