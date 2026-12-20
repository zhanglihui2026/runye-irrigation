import { chromium } from 'playwright';
const root = 'C:/Users/AHS/runye-irrigation';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const p = await ctx.newPage();
p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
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

const snap = () => p.evaluate(() => ({
  manualActive: (()=>{const b=document.getElementById('ppManualMainBtn');return b?b.classList.contains('active'):null;})(),
  activeBtns: [].slice.call(document.querySelectorAll('.pp-btn.active')).map(b=>b.textContent.trim()),
  mains: window.ppGetState().mainPipes.length,
  drafts: (window.ppGetState().currentLine||null)
}));
const info = await p.evaluate(() => {
  const st=window.ppGetState(); const disp=window.ppGetPipeDisplayGeometry(st.mainPipes,st.branchPipes,st.valves,20);
  const cv=document.getElementById('ppCanvas'); const r=cv.getBoundingClientRect();
  let best=null;
  st.valves.forEach((v,i)=>{ const d=disp.valves[i]||v; const c=window.ppMapToCanvas(d.x,d.y); const sc=Math.min(c.x,900)+Math.min(c.y,700); if(!best||sc>best.sc)best={i,c,sc,v,d}; });
  return {i:best.i, c:best.c, v:best.v, d:best.d, rect:{x:r.left,y:r.top,w:r.width,h:r.height}, attr:{w:cv.width,h:cv.height}};
});
const k = info.rect.w/info.attr.w;
const at = { x: info.rect.x + info.c.x*k, y: info.rect.y + info.c.y*k };
const steps = [];
steps.push(['boot', await snap()]);
await p.mouse.move(at.x, at.y+10); await p.waitForTimeout(300);
steps.push(['hover', await snap()]);
await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(300);
steps.push(['click1', await snap()]);
await p.mouse.move(at.x+300, at.y+240); await p.waitForTimeout(200);
await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(300);
steps.push(['click2', await snap()]);
await p.mouse.dblclick(at.x+300, at.y+240); await p.waitForTimeout(900);
steps.push(['dbl', await snap()]);
await p.keyboard.press('Enter'); await p.waitForTimeout(900);
steps.push(['enter', await snap()]);
console.log(JSON.stringify({ target: {i:info.i, at, v:info.v, d:info.d}, steps }, null, 1));
await p.screenshot({ path: root + '/tmp/v1154_step_probe.png' });
await ctx.close(); await B.close();
