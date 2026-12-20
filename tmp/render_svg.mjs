import { chromium } from 'playwright';
import fs from 'fs';
const root = process.env.RY_ROOT || 'C:/Users/AHS/runye-irrigation';
const tag = process.env.RY_TAG || 'after';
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
const svg = await p.evaluate(() => {
  const s = document.querySelector('#tlDiagramContent svg');
  return s ? s.outerHTML : null;
});
fs.writeFileSync('tmp/diagram_' + tag + '.svg', svg || '');
const q = await ctx.newPage();
await q.setViewportSize({ width: 1500, height: 1000 });
await q.setContent('<!doctype html><html><body style="margin:0;background:#fff">' +
  '<div id="wrap" style="width:1440px">' + (svg || '').replace(/<svg([^>]*?)>/, '<svg$1 style="width:1440px;height:auto;display:block">') + '</div></body></html>');
await q.waitForTimeout(600);
await q.screenshot({ path: 'tmp/diagram_' + tag + '.png', fullPage: true });
console.log('ok ' + tag + ' svgLen=' + (svg || '').length);
await ctx.close(); await B.close();
