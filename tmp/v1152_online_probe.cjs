/* v1152 探针：配件 ▾ 下拉菜单（整合三通/弯头/阀门/节点）
   验证：①工具栏在生成施工图后可见、配件主按钮存在
        ②点主按钮 → 菜单在按钮正下方展开（top≈btn.bottom+4），无裁切、在视口内
        ③点「阀门」菜单项 → RyTlWs.fitMode()==='valve'、菜单项 aria-pressed=true、
          主按钮文案「配件·阀门 ▾」并 active、菜单自动收起
        ④再点主按钮开 → 点外部收起；开 → Esc 收起
        ⑤四项 id 全在（三通/弯头/阀门/节点），点「节点」切 fitMode='node'
   截图：tmp/v1152_online_closed.png / _open.png / _valve.png */
const { chromium } = require('playwright');
const OUT = 'C:/Users/AHS/WorkBuddy/2026-11-29-20-42-12/tmp/';
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  await page.goto('https://zhanglihui2026.github.io/runye-irrigation/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) { } });
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
    window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }];
    window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) { }
  });
  await page.waitForTimeout(4000);
  await page.evaluate(() => {
    document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove());
    try { if (typeof tlAutoGenerate === 'function') tlAutoGenerate({ scroll: false }); } catch (e) { }
  });
  await page.waitForTimeout(2500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });

  /* ① 工具栏 / 按钮存在性 */
  const base = await page.evaluate(() => {
    const bar = document.getElementById('tlWsToolbar');
    const btn = document.getElementById('tlWsFitMenuBtn');
    const list = document.getElementById('tlWsFitMenuList');
    const r = btn ? btn.getBoundingClientRect() : null;
    return {
      tlDiagramData: !!window.tlDiagramData,
      RyTlWs: !!window.RyTlWs, fitModeFn: !!(window.RyTlWs && window.RyTlWs.fitMode),
      barDisplay: bar ? getComputedStyle(bar).display : 'no-bar',
      btnBox: r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null,
      btnText: btn ? btn.textContent.trim() : null,
      menuHidden: list ? list.hidden : 'no-list',
      items: ['tlWsFitTee', 'tlWsFitElbow', 'tlWsFitValve', 'tlWsFitNode'].map(id => {
        const e = document.getElementById(id);
        return id + ':' + (e ? (e.className.includes('tl-ws-fitmenu-item') ? 'menu-item' : 'other') : 'MISSING');
      })
    };
  });
  console.log('[1] 基础 →', JSON.stringify(base, null, 0));
  await page.screenshot({ path: OUT + 'v1152_online_closed.png', clip: { x: 0, y: 0, width: 1600, height: 240 } });

  /* ② 展开 */
  await page.click('#tlWsFitMenuBtn');
  await page.waitForTimeout(350);
  const open = await page.evaluate(() => {
    const btn = document.getElementById('tlWsFitMenuBtn');
    const list = document.getElementById('tlWsFitMenuList');
    const rb = btn.getBoundingClientRect(), rl = list.getBoundingClientRect();
    const cs = getComputedStyle(list);
    return {
      hidden: list.hidden, ariaExpanded: btn.getAttribute('aria-expanded'),
      btnBottom: Math.round(rb.bottom), menuTop: Math.round(rl.top),
      gap: Math.round(rl.top - rb.bottom),
      leftAligned: Math.abs(rl.left - rb.left) < 2,
      w: Math.round(rl.width), h: Math.round(rl.height),
      pos: cs.position, zIndex: cs.zIndex, display: cs.display,
      inViewport: rl.top >= 0 && rl.left >= 0 && rl.right <= innerWidth && rl.bottom <= innerHeight,
      itemBoxes: Array.from(list.querySelectorAll('button')).map(b => {
        const r = b.getBoundingClientRect();
        return b.textContent.trim() + '@' + Math.round(r.left) + ',' + Math.round(r.top) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height);
      })
    };
  });
  console.log('[2] 展开 →', JSON.stringify(open, null, 0));
  await page.screenshot({ path: OUT + 'v1152_online_open.png', clip: { x: 0, y: 0, width: 1600, height: 400 } });

  /* ③ 点「阀门」 */
  await page.click('#tlWsFitValve');
  await page.waitForTimeout(400);
  const pickedValve = await page.evaluate(() => {
    const list = document.getElementById('tlWsFitMenuList');
    const vb = document.getElementById('tlWsFitValve');
    const mb = document.getElementById('tlWsFitMenuBtn');
    return {
      fitMode: window.RyTlWs && window.RyTlWs.fitMode ? window.RyTlWs.fitMode() : 'n/a',
      menuHiddenAfterPick: list.hidden,
      valveAriaPressed: vb.getAttribute('aria-pressed'),
      valveActiveClass: vb.classList.contains('active'),
      mainBtnText: mb.textContent.trim(), mainBtnActive: mb.classList.contains('active'),
      hint: (document.getElementById('tlWsHint') || {}).textContent || ''
    };
  });
  console.log('[3] 选阀门 →', JSON.stringify(pickedValve, null, 0));
  await page.screenshot({ path: OUT + 'v1152_online_valve.png', clip: { x: 0, y: 0, width: 1600, height: 300 } });

  /* ④ 外部点击收起 / Esc 收起 */
  await page.click('#tlWsFitMenuBtn'); await page.waitForTimeout(250);
  await page.mouse.click(900, 700); await page.waitForTimeout(250);
  const outside = await page.evaluate(() => ({ hidden: document.getElementById('tlWsFitMenuList').hidden }));
  await page.click('#tlWsFitMenuBtn'); await page.waitForTimeout(250);
  const beforeEsc = await page.evaluate(() => ({ hidden: document.getElementById('tlWsFitMenuList').hidden }));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  const afterEsc = await page.evaluate(() => ({
    hidden: document.getElementById('tlWsFitMenuList').hidden,
    fitMode: window.RyTlWs && window.RyTlWs.fitMode ? window.RyTlWs.fitMode() : 'n/a'
  }));
  console.log('[4] 收起 →', JSON.stringify({ outside, beforeEsc, afterEsc }, null, 0));

  /* ⑤ 节点项 + 再点同名项退出 */
  await page.click('#tlWsFitMenuBtn'); await page.waitForTimeout(200);
  await page.click('#tlWsFitNode'); await page.waitForTimeout(350);
  const node = await page.evaluate(() => ({
    fitMode: window.RyTlWs.fitMode(),
    mainBtnText: document.getElementById('tlWsFitMenuBtn').textContent.trim(),
    nodeAria: document.getElementById('tlWsFitNode').getAttribute('aria-pressed'),
    valveAria: document.getElementById('tlWsFitValve').getAttribute('aria-pressed')
  }));
  /* 再点同名菜单项 = 退出（setFitMode 同款 toggle 语义） */
  await page.click('#tlWsFitMenuBtn'); await page.waitForTimeout(200);
  await page.click('#tlWsFitNode'); await page.waitForTimeout(350);
  const toggledOff = await page.evaluate(() => ({
    fitMode: window.RyTlWs.fitMode(), mainBtnText: document.getElementById('tlWsFitMenuBtn').textContent.trim(),
    mainBtnActive: document.getElementById('tlWsFitMenuBtn').classList.contains('active')
  }));
  console.log('[5] 节点 + 二次点击退出 →', JSON.stringify({ node, toggledOff }, null, 0));

  console.log('[ERR]', errors.length ? errors.join(' | ') : 'none');
  await browser.close();
})();
