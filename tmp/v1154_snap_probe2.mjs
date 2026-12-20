/* v1154 落点吸附实测（已验证可落线的 harness）：
   在目标阀门显示位下方 offPx 处点第一点 → 远端第二点 → 双击收线 → 读 mainPipes[0] 与 anchors。 */
import { chromium } from 'playwright';
const root = 'C:/Users/AHS/runye-irrigation';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const p = await ctx.newPage();
p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });

async function boot() {
  await p.goto('file:///' + root + '/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForTimeout(2600);
  await p.evaluate(() => { try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch(e){}
    const x=document.querySelector('.ry-ann-x'); if(x){try{x.click();}catch(e){}} });
  await p.waitForTimeout(500);
  await p.evaluate(() => { const it = Array.from(document.querySelectorAll('a,button,li,span,div')); const n = it.find(x => (x.textContent||'').trim()==='分区与管路' && x.offsetParent!==null); if(n)n.click(); });
  await p.waitForTimeout(1500);
  await p.evaluate(() => {
    window.measuredPolygon=[{x:0,y:0},{x:526,y:0},{x:526,y:535},{x:0,y:535}]; window.measuredArea=253467; window.ppLoadPolygon();
    const s=(id,v)=>{const e=document.getElementById(id);if(!e)return;e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));};
    s('planN',12); s('planTapeLaySide',100); window.calcPlan(); window.ppSetZoneAngleDeg(3.3); window.ppRender();
  });
  await p.waitForTimeout(900);
  await p.evaluate(() => { const b=document.getElementById('ppGenerate'); if(b)b.click(); });
  await p.waitForTimeout(2800);
  await p.evaluate(() => { const b=document.getElementById('ppManualMainBtn'); if(b)b.click(); });
  await p.waitForTimeout(400);
}
async function target() {
  return p.evaluate(() => {
    const st=window.ppGetState(); const disp=window.ppGetPipeDisplayGeometry(st.mainPipes,st.branchPipes,st.valves,20);
    const cv=document.getElementById('ppCanvas'); const r=cv.getBoundingClientRect();
    let best=null;
    st.valves.forEach((v,i)=>{ const d=disp.valves[i]||v; const c=window.ppMapToCanvas(d.x,d.y);
      const sc=-Math.hypot(c.x-430,c.y-380); if(!best||sc>best.sc)best={i,c,sc,v,d}; });
    const a=window.ppMapToCanvas(0,0), b2=window.ppMapToCanvas(100,100);
    const mpp=100/Math.hypot(b2.x-a.x,b2.y-a.y);
    const TS=window.RyTrunkSnap||{};
    return { idx:best.i, canvas:best.c, design:{x:+best.v.x.toFixed(4),y:+best.v.y.toFixed(4)},
      rect:{x:r.left,y:r.top,w:r.width,h:r.height}, attr:{w:cv.width,h:cv.height},
      mpp:+mpp.toFixed(3), snapPx:TS.SNAP_PX, mult:TS.COUPLER_PX_MULT,
      tolM:+(TS.SNAP_PX*mpp).toFixed(2), nodeTolM:+(TS.SNAP_PX*TS.COUPLER_PX_MULT*mpp).toFixed(2), old2mInPx:+(2/mpp).toFixed(2) };
  });
}
async function caseAt(off) {
  await boot();
  const t = await target();
  const k = t.rect.w/t.attr.w;
  const at = { x: t.rect.x + t.canvas.x*k, y: t.rect.y + t.canvas.y*k + off };
  await p.mouse.move(at.x, at.y); await p.waitForTimeout(220);
  await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(220);
  const far = { x: at.x + 240, y: Math.min(at.y + 180, t.rect.y + t.rect.h - 60) };
  await p.mouse.move(far.x, far.y); await p.waitForTimeout(160);
  await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(220);
  await p.mouse.dblclick(far.x, far.y); await p.waitForTimeout(900);
  const r = await p.evaluate((vd) => {
    const s = window.ppGetState(); const lines = s.mainPipes||[];
    if(!lines.length) return { added:false };
    const idx = lines.length-1; const pid = s.pipeIds&&s.pipeIds.main?s.pipeIds.main[idx]:null;
    const meta = pid&&s.manualMeta?s.manualMeta[pid]:null; const p0 = lines[idx][0];
    return { added:true, pid, pts: lines[idx].length, first:{x:+p0.x.toFixed(4),y:+p0.y.toFixed(4)},
      equalsValve: Math.abs(p0.x-vd.x)<1e-3 && Math.abs(p0.y-vd.y)<1e-3,
      anchors: meta?meta.anchors:null, stale: meta?!!meta.stale:null };
  }, t.design);
  return Object.assign(r, { off, distM: +(Math.abs(off)*t.mpp).toFixed(2), tolM: t.tolM, nodeTolM: t.nodeTolM,
    mpp: t.mpp, snapPx: t.snapPx, mult: t.mult, old2mInPx: t.old2mInPx, valveIdx: t.idx, design: t.design });
}
const near = await caseAt(10);   // ≈6m：新口径吸（28px=16.7m），旧 2m 口径必漏
const far  = await caseAt(40);   // ≈24m：超出 16.7m，不吸
console.log(JSON.stringify({ near, far }, null, 1));
await p.screenshot({ path: root + '/tmp/v1154_snap_probe2.png' });
await ctx.close(); await B.close();
