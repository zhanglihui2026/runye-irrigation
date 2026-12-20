const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  const out = await page.evaluate(() => {
    const cv = document.createElement('canvas');
    cv.width = 60; cv.height = 60;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#eef2f7'; ctx.fillRect(0, 0, 60, 60);
    // 按 grRenderFittings 新顺序：方块（9×9 #0C447C 白边）→ 阀门（同中心）
    const cx = 30, cy = 30;
    ctx.fillStyle = '#0C447C';
    ctx.fillRect(cx - 4.5, cy - 4.5, 9, 9);
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff';
    ctx.strokeRect(cx - 4.5, cy - 4.5, 9, 9);
    window.ryValveCanvas(ctx, cx, cy);
    const d = ctx.getImageData(0, 0, 60, 60).data;
    // 采样方块四角与中心：不应再有 #0C447C 深蓝
    const pts = [[cx, cy], [cx - 4, cy - 4], [cx + 4, cy - 4], [cx - 4, cy + 4], [cx + 4, cy + 4]];
    let darkLeft = 0;
    const colors = pts.map(([x, y]) => {
      const i = (y * 60 + x) * 4;
      const isDark = d[i] === 12 && d[i + 1] === 68 && d[i + 2] === 124;
      if (isDark) darkLeft++;
      return [d[i], d[i + 1], d[i + 2]];
    });
    return { darkLeft, colors };
  });
  console.log(JSON.stringify(out));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
