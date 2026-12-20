/* v1165 探针：主管编辑按钮图标 = mainedit（折线+顶点圆），与手绘主管 main 区分 */
import { chromium } from 'playwright';
const base = 'http://127.0.0.1:8768';

const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1500, height: 950 }, serviceWorkers: 'block' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(String(e).slice(0, 160)));

await p.goto(base + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForFunction(() => !!window.ryJumpToSection, null, { timeout: 40000 });
await p.waitForTimeout(1500);
await p.evaluate(() => { try { window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
await p.waitForTimeout(3500);

const out = await p.evaluate(() => {
  const get = (id) => {
    const b = document.getElementById(id);
    if (!b) return null;
    const svg = b.querySelector(':scope > .ry-ico');
    return {
      id,
      visible: b.offsetParent !== null,
      text: (b.textContent || '').trim(),
      dataIcon: b.getAttribute('data-ry-icon'),
      hasSvg: !!svg,
      svgHead: svg ? svg.innerHTML.slice(0, 90) : ''
    };
  };
  const edit = get('ppMainEditBtn');
  const draw = get('ppManualMainBtn');
  /* 图标按钮实际渲染尺寸（18×18 in 32×32） */
  const r = edit ? edit && document.getElementById('ppMainEditBtn').querySelector('.ry-ico') : null;
  const rect = r ? r.getBoundingClientRect() : null;
  return {
    edit, draw,
    distinct: !!(edit && draw && edit.svgHead && edit.svgHead !== draw.svgHead),
    icoRect: rect ? { w: Math.round(rect.width), h: Math.round(rect.height) } : null
  };
});

await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_v1165_toolbar.png',
  clip: await (async () => {
    const b = await p.locator('#ppMainEditBtn').boundingBox();
    return b ? { x: Math.max(0, b.x - 260), y: Math.max(0, b.y - 12), width: 640, height: 56 } : null;
  })() }).catch(() => {});

console.log(JSON.stringify(out, null, 1));
console.log('pageerrors:', errs.length, errs.join(' | '));
await B.close();
