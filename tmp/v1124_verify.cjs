/* v1124 验证：阀门组件化（注册表/面板/样式切换/清单行名跟随） */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 150)));
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { const x = document.querySelector('.ry-ann-x'); if (x) x.click(); const b = [...document.querySelectorAll('.ry-ann-btn')].find(n => /开始使用|知道了|关闭/.test(n.textContent || '')); if (b) b.click(); });
  await page.waitForTimeout(800);
  // 兜底：移除推广弹窗遮罩（mask 可能残留拦截点击）
  await page.evaluate(() => { document.querySelectorAll('.ry-ann-mask, .ry-ann, [class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4000);

  const r1 = await page.evaluate(() => ({
    hasRegistry: !!window.RY_COMPONENTS,
    styles: window.RY_COMPONENTS && window.RY_COMPONENTS.valve.styles.map(s => s.id),
    def: window.RY_COMPONENT_STYLE && window.RY_COMPONENT_STYLE.valve,
    nameDef: window.ryValveComponentName && window.ryValveComponentName('valve'),
    svgElectric: window.ryValveSVG ? window.ryValveSVG(0, 0) : null,
    hasBtn: !!document.getElementById('ryComponentBtn')
  }));

  // 打开组件面板
  await page.click('#ryComponentBtn');
  await page.waitForTimeout(500);
  const r2 = await page.evaluate(() => {
    const p = document.getElementById('ryComponentPanel');
    return {
      panelOpen: !!p,
      rows: p ? p.querySelectorAll('[data-comp-style]').length : 0,
      svgs: p ? p.querySelectorAll('svg') : null,
      selected: p ? (p.querySelector('[data-comp-style].x') ? '?' : (p.querySelector('span') ? p.querySelectorAll('[data-comp-style]')[0].getAttribute('data-comp-style') : null)) : null
    };
  });
  await page.screenshot({ path: 'tmp/v1124_panel_electric.png', clip: { x: 1200, y: 0, width: 400, height: 500 } });

  // 点选「闸阀」样式
  await page.evaluate(() => {
    const p = document.getElementById('ryComponentPanel');
    const row = p.querySelector('[data-comp-style="gate"]');
    row.click();
  });
  await page.waitForTimeout(600);
  const r3 = await page.evaluate(() => ({
    style: window.RY_COMPONENT_STYLE.valve,
    name: window.ryValveComponentName('valve'),
    saved: JSON.parse(localStorage.getItem('runye_component_style') || '{}'),
    svgGate: window.ryValveSVG(0, 0),
    selectedRow: (document.getElementById('ryComponentPanel').querySelector('[data-comp-style="gate"]').textContent || '').includes('当前')
  }));
  await page.screenshot({ path: 'tmp/v1124_panel_gate.png', clip: { x: 1200, y: 0, width: 400, height: 500 } });

  // 画布截图（二级页阀门应为闸阀形态）
  await page.screenshot({ path: 'tmp/v1124_canvas_gate.png', clip: { x: 0, y: 60, width: 1600, height: 600 } });

  // 清单行名跟随：重渲染后查材料表 zoneValve 行名
  const r4 = await page.evaluate(() => {
    try { if (typeof window.render === 'function') window.render(); } catch (e) {}
    const tr = document.querySelector('#detailsSection tr[data-key="zoneValve"]');
    return { rowName: tr ? tr.querySelector('td').textContent : null };
  });

  // 关闭再开（✕ + 工具栏）
  const r5 = await page.evaluate(() => {
    const p = document.getElementById('ryComponentPanel');
    const cl = p.querySelector('[data-rycomp-close]');
    cl.click();
    const closed = !document.getElementById('ryComponentPanel');
    return { closed };
  });
  await page.click('#ryComponentBtn');
  await page.waitForTimeout(300);
  const r6 = await page.evaluate(() => ({ reopened: !!document.getElementById('ryComponentPanel') }));

  console.log(JSON.stringify({ r1, r2, r3, r4, r5, r6, errors }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
