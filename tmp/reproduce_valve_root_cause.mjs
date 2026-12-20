import fs from 'node:fs';
import { createRequire } from 'node:module';
const ROOT = 'C:/Users/AHS/runye-irrigation';
const OUT = ROOT + '/tmp/valve-root-cause-investigation';
const BASE = 'http://127.0.0.1:53117';
const PLOT_ID = 'p1789223172694428';
fs.mkdirSync(OUT, { recursive: true });
const req = createRequire(ROOT + '/package.json');
const { chromium } = req('playwright');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const context = await browser.newContext({ serviceWorkers: 'block', viewport: { width: 1600, height: 1000 } });
const seed = JSON.parse(fs.readFileSync('C:/Users/AHS/WorkBuddy/2026-11-10-19-01-54/_evidence_dump_file.json','utf8')).ls;
await context.addInitScript(`localStorage.setItem('runye_plot_library', ${JSON.stringify(seed.runye_plot_library)}); localStorage.setItem('runyePlotData', ${JSON.stringify(seed.runyePlotData)});`);
const page = context.pages()[0] || await context.newPage();
const alerts=[];
page.on('dialog',async d=>{alerts.push(d.message().slice(0,300));await d.dismiss().catch(()=>{});});
page.on('pageerror', e => console.log('PAGEERROR', String(e).slice(0, 200)));
await page.route(BASE + '/**', async route => {
  const url = new URL(route.request().url());
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === '/' || pathname === '') pathname = '/index.html';
  const local = ROOT + pathname;
  if (!fs.existsSync(local) || !fs.statSync(local).isFile()) {
    await route.fulfill({ status: 404, body: 'not found ' + pathname });
    return;
  }
  let body = fs.readFileSync(local, 'utf8');
  if (pathname === '/mod/inline-09.js') {
    const horizontal = 'if(tlMOk && window.atPointInPolygon&&window.atPointInPolygon({x:brX,y:tlEdgeZ?tlMainEndY:centerY},tlGridPlotPoly)){';
    const vertical = 'if(tlMOk2 && window.atPointInPolygon&&window.atPointInPolygon({x:tlEdgeZ?tlMainEndX:centerX,y:brY},tlGridPlotPoly)){';
    if (!body.includes(horizontal) || !body.includes(vertical)) throw new Error('Valve condition source anchors changed');
    body = body.replace(horizontal, 'var __pH={x:brX,y:tlEdgeZ?tlMainEndY:centerY}; var __insideH=!!window.atPointInPolygon&&window.atPointInPolygon(__pH,tlGridPlotPoly); window.__valveTrace.push({zone:zr2*cols+zc3,axis:"H",outer:tlEdgeZ,branchClipped:!!tlSegB,mainClipped:!!tlSegM,mainIdx:tlMainIdx,candidate:__pH,branch:tlSegB,main:tlSegM,polygonPass:__insideH}); if(tlMOk && __insideH){');
    body = body.replace(vertical, 'var __pV={x:tlEdgeZ?tlMainEndX:centerX,y:brY}; var __insideV=!!window.atPointInPolygon&&window.atPointInPolygon(__pV,tlGridPlotPoly); window.__valveTrace.push({zone:zr2*cols+zc3,axis:"V",outer:tlEdgeZ,branchClipped:!!tlSegB2,mainClipped:!!tlSegM2,mainIdx:tlMainIdx2,candidate:__pV,branch:tlSegB2,main:tlSegM2,unclippedMainEnd:{x:tlMainEndX,y:mainY},polygonPass:__insideV}); if(tlMOk2 && __insideV){');
  }
  await route.fulfill({ status: 200, contentType: pathname.endsWith('.js') ? 'text/javascript' : undefined, body });
});
await page.goto(BASE + '/index.html', { waitUntil: 'load', timeout: 90000 });
await page.waitForTimeout(2500);
await page.evaluate(() => { document.querySelector('.ry-ann-x')?.click(); });
await page.evaluate(() => {
  const section = document.getElementById('onlineMapSection');
  if (section && !section.classList.contains('ry-active') && window.ryShowSection) window.ryShowSection(section);
  window.dispatchEvent(new Event('runye-plots-updated'));
});
await page.waitForTimeout(700);
await page.evaluate(id => document.querySelector('.place-go[data-plot-id="' + id + '"]')?.click(), PLOT_ID);
await page.waitForTimeout(1200);
const prepared = await page.evaluate(id => {
  const lib = window.RyPlotLibraryStore.read();
  const plot = lib.ok && lib.plots.find(p => p.id === id);
  if (!plot?.poly || plot.poly.length < 3) return { error: 'plot unavailable', lib: lib.ok, count: lib.plots?.length };
  window.measuredPolygon = plot.poly.map(p => ({ x: p.x, y: -p.y }));
  window.__runyeMapFramePoly = plot.poly.map(p => ({ x: p.x, y: p.y }));
  const xs = plot.poly.map(p => p.x), ys = plot.poly.map(p => p.y);
  const gw = Math.max(...xs) - Math.min(...xs), gh = Math.max(...ys) - Math.min(...ys);
  const params = { gw:+gw.toFixed(2), gh:+gh.toFixed(2), zoneMu:+((gw/12)*gh/666.67).toFixed(5), tapeLength:+(gh/2).toFixed(4) };
  window.__valveTrace = [];
  window.ppLoadPolygon();
  window.ppSetZoneAngleDeg(25);
  const mode = document.getElementById('planZoneMode');
  if (mode.value !== 'manual') { mode.value='manual'; mode.dispatchEvent(new Event('change',{bubbles:true})); }
  for (const [id2,value] of [['planZoneMuManual',params.zoneMu],['planTapeLaySide',params.tapeLength]]) {
    const el=document.getElementById(id2); el.value=String(value);
    el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true}));
  }
  return { params, polygonVertices:plot.poly.length, polygon:plot.poly.map(p=>({x:p.x,y:p.y})) };
}, PLOT_ID);
if (prepared.error) throw new Error(JSON.stringify(prepared));
const preGen = await page.evaluate(id => {
  const lib=window.RyPlotLibraryStore.read(); const plot=lib.ok&&lib.plots.find(p=>p.id===id);
  let areas=null,cuts=null; try{areas=window.readOnlineMapZoneAreas?.();}catch(e){areas='ERR '+String(e)}
  try{cuts=window.RunyeBridge?.getZoneCuts?.();}catch(e){cuts='ERR '+String(e)}
  return {currentPlotId:window.currentPlotId,plotFound:!!plot,plotPartitions:plot?.partitions?.length||0,areas:areas&&{count:areas.length,first:areas.slice(0,3)},cuts:cuts&&{rows:cuts.rows,cols:cuts.cols},zoneMode:document.getElementById('planZoneMode')?.value};
}, PLOT_ID);
const installAreaFixture = await page.evaluate(() => {
  const demo=window.RyMapFlowDemo;
  if(!demo||typeof demo.zoneAreasOf!=='function')return {ok:false,reason:'zoneAreasOf unavailable'};
  try{demo.zoneAreasOf=()=>Array(12).fill(14.76093*666.67);return {ok:true,fixture:'12 equal positive map-area slots; geometry unchanged'};}
  catch(e){return {ok:false,reason:String(e)};}
});
const genCall = await page.evaluate(() => {
  try { return { exists:typeof window.tlAutoGenerate, value:window.tlAutoGenerate({ scroll:false, stay:true }) }; }
  catch(e) { return { exists:typeof window.tlAutoGenerate, error:String(e).slice(0,500) }; }
});
await page.waitForTimeout(2500);
const result = await page.evaluate(() => ({
  trace:window.__valveTrace,
  plan:{zoneMu:document.getElementById('planZoneMuManual')?.value,zoneMode:document.getElementById('planZoneMode')?.value,angle:window.ppGetZoneAngleDeg?.()},
  section:document.getElementById('pipePlanSection')?.className,
  valves:(window.tlDiagramData?.valves||[]).length,
  mains:(window.tlDiagramData?.mainPipes||[]).length,
  branches:(window.tlDiagramData?.branchPipes||[]).length,
  partitions:(window.tlDiagramData?.zones||window.tlDiagramData?.partitions||[]).length,
  world:window.tlDiagramData?.world,
}));
const report = { source:'local repo; isolated browser; source-instrumented valve predicates', plotId:PLOT_ID, prepared, preGen, installAreaFixture, genCall, alerts, result };
fs.writeFileSync(OUT + '/result.json', JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
await context.close();
await browser.close();
