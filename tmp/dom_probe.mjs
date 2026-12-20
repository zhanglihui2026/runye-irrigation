import { chromium } from 'playwright';
const root = process.env.RY_ROOT || 'C:/Users/AHS/runye-irrigation';
const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1600, height: 1000 } });
const p = await ctx.newPage();
p.on('dialog', async d => { try { await d.dismiss(); } catch (e) {} });
await p.goto('file:///' + root + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(2600);
await p.evaluate(() => { const it = Array.from(document.querySelectorAll('a,button,li,span,div')); const n = it.find(x => (x.textContent||'').trim()==='分区与管路' && x.offsetParent!==null); if (n) n.click(); });
await p.waitForTimeout(1800);
await p.evaluate(() => {
  window.measuredPolygon=[{x:0,y:0},{x:526,y:0},{x:526,y:535},{x:0,y:535}]; window.measuredArea=253467; window.ppLoadPolygon();
  const s=(id,v)=>{const e=document.getElementById(id);if(!e)return;e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));};
  s('planN',12); s('planTapeLaySide',100); window.calcPlan(); window.ppSetZoneAngleDeg(3.3); window.ppRender();
});
await p.waitForTimeout(900);
await p.evaluate(() => { const b=document.getElementById('ppGenerate'); if(b)b.click(); });
await p.waitForTimeout(2600);
const o = await p.evaluate(() => {
  const pt = { x: 763, y: 228 };
  const els = document.elementsFromPoint(pt.x, pt.y).map(e => e.tagName + (e.id ? '#' + e.id : '') + (e.getAttribute && e.getAttribute('class') ? '.' + String(e.getAttribute('class')).split(' ')[0] : ''));
  const svg = document.querySelector('#tlDiagramContent svg');
  const r = svg ? svg.getBoundingClientRect() : null;
  const host = document.getElementById('tlDiagramContent');
  const hr = host ? host.getBoundingClientRect() : null;
  const cs = host ? getComputedStyle(host) : null;
  return {
    atPoint: els,
    svgRect: r ? [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)] : null,
    hostRect: hr ? [Math.round(hr.x), Math.round(hr.y), Math.round(hr.width), Math.round(hr.height)] : null,
    hostDisplay: cs ? cs.display : null, hostVisibility: cs ? cs.visibility : null, hostZ: cs ? cs.zIndex : null,
    teeCount: document.querySelectorAll('#tlDiagramContent rect[data-junction-tee]').length,
    nodeCount: document.querySelectorAll('#tlDiagramContent circle[data-tlnode]').length,
    valveCount: document.querySelectorAll('#tlDiagramContent circle[fill="#ef4444"]').length
  };
});
console.log(JSON.stringify(o, null, 1));
await ctx.close(); await B.close();
