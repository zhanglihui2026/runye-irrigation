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
const pre = await p.evaluate(() => ({ mask: !!document.querySelector('.ry-ann-mask'),
  groupActive: !!(window.__runyeGroupEdit&&window.__runyeGroupEdit.active),
  coupler: !!(window.ppGetState && false) }));
await p.evaluate(() => { const b=document.getElementById('ppManualMainBtn'); if(b)b.click(); });
await p.waitForTimeout(500);
const mid = await p.evaluate(() => { const cv=document.getElementById('ppCanvas'); const r=cv.getBoundingClientRect();
  return { cursor: cv.style.cursor, active: document.getElementById('ppManualMainBtn').classList.contains('active') }; });
/* 普通空处两点 + 双击 */
const a = { x: 700, y: 400 }, b = { x: 900, y: 500 };
await p.mouse.move(a.x, a.y); await p.waitForTimeout(200); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(250);
await p.mouse.move(b.x, b.y); await p.waitForTimeout(200); await p.mouse.down(); await p.mouse.up(); await p.waitForTimeout(250);
const afterClicks = await p.evaluate(() => ({ mains: window.ppGetState().mainPipes.length }));
await p.mouse.dblclick(b.x, b.y); await p.waitForTimeout(800);
const afterDbl = await p.evaluate(() => ({ mains: window.ppGetState().mainPipes.length,
  mainsTail: (window.ppGetState().mainPipes||[]).slice(-1), meta: window.ppGetState().manualMeta }));
console.log(JSON.stringify({ pre, mid, afterClicks, afterDbl }, null, 1));
await p.screenshot({ path: root + '/tmp/v1154_click_probe.png' });
await ctx.close(); await B.close();
