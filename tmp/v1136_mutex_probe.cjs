const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.type() + ':' + (d.message() || '').slice(0, 40)); await d.accept(); });
  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });

  const modeOf = () => page.evaluate(() => {
    const b = document.querySelector('#ppToolbar [data-mode].active');
    return b ? b.getAttribute('data-mode') : '(none)';
  });
  const fitPressed = () => page.evaluate(() => {
    const b = document.getElementById('tlWsFitNode');
    return b ? b.getAttribute('aria-pressed') : 'no-btn';
  });

  const valvePixels = await page.evaluate(() => {
    const cv = document.getElementById('ppCanvas');
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    const pts = [];
    for (let y = 0; y < cv.height; y++) for (let x = 0; x < cv.width; x++) {
      const i = (y * cv.width + x) * 4;
      if (d[i] > 180 && d[i + 1] < 130 && d[i + 2] < 130) pts.push([x, y]);
    }
    const clusters = [];
    pts.forEach(p => {
      let hit = null;
      for (const c of clusters) if (Math.hypot(c.cx - p[0], c.cy - p[1]) < 14) { hit = c; break; }
      if (hit) { hit.n++; hit.cx = (hit.cx * (hit.n - 1) + p[0]) / hit.n; hit.cy = (hit.cy * (hit.n - 1) + p[1]) / hit.n; }
      else clusters.push({ cx: p[0], cy: p[1], n: 1 });
    });
    return clusters.filter(c => c.n >= 6).map(c => ({ x: Math.round(c.cx), y: Math.round(c.cy) }));
  });
  const cvBox = await page.locator('#ppCanvas').boundingBox();
  const v1 = valvePixels[1], v3 = valvePixels[3];

  /* A: 手绘画线中 → 点「节点」按钮 → 手绘自动停止（mode 回 main）+ fitMode=node 生效 */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(300);
  await page.mouse.click(cvBox.x + v1.x, cvBox.y + v1.y);
  await page.waitForTimeout(200);
  const a0 = { modeDuring: await modeOf() };
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('tlWsFitNode').click(); });
  await page.waitForTimeout(300);
  const a = { modeAfter: await modeOf(), fitNode: await fitPressed() };
  console.log('[A] 画线中点节点按钮 →', JSON.stringify({ ...a0, ...a }));

  /* B: 节点工具态点手绘主管线中部 → 节点应插上（RyTlNodes 新节点出现在手绘主管上） */
  const nodesBefore = await page.evaluate(() => (window.RyTlNodes ? window.RyTlNodes.list() : []).length);
  await page.mouse.click(cvBox.x + (v1.x + v3.x) / 2 + 3, cvBox.y + (v1.y + v3.y) / 2);
  await page.waitForTimeout(500);
  const b = await page.evaluate((nb) => {
    const list = (window.RyTlNodes ? window.RyTlNodes.list() : []);
    const newNodes = list.slice(nb).map(n => ({ id: n.id, pid: n.pid, atM: Math.round((n.atM || 0) * 10) / 10, fittings: Object.keys(n.fittings || {}) }));
    return { added: list.length - nb, newNodes, ddMains: window.tlDiagramData ? window.tlDiagramData.mainPipes.length : -1 };
  }, nodesBefore);
  console.log('[B] 节点工具点手绘主管线 →', JSON.stringify(b));

  /* C: 节点工具态点「手绘主管」按钮 → fitMode 自动退出、mode=manualMain */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(300);
  const c = { mode: await modeOf(), fitNode: await fitPressed() };
  console.log('[C] 工具态点手绘主管按钮 →', JSON.stringify(c));
  /* Esc 退出手绘模式草稿/模式 */
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  /* D: 再点节点按钮 → Esc（tl-workspace 退出 fitMode） */
  await page.evaluate(() => { document.getElementById('tlWsFitNode').click(); });
  await page.waitForTimeout(200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const d = { fitNode: await fitPressed(), mode: await modeOf() };
  console.log('[D] 节点工具态 Esc →', JSON.stringify(d));

  console.log(JSON.stringify({ dialogs, errors }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
