const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)));
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.type() + ':' + (d.message() || '').slice(0, 60).replace(/\n/g, '|')); await d.accept(); });
  await page.goto('http://127.0.0.1:8767/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1200);
  await page.evaluate(() => { window.measuredPolygon = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: -220 }, { x: 0, y: -220 }]; window.measuredArea = 66000; try { window.ppLoadPolygon(); } catch (e) {} });
  await page.waitForTimeout(4500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });

  /* A: 画布上找阀门红像素簇（像素坐标） */
  const valvePixels = await page.evaluate(() => {
    const cv = document.getElementById('ppCanvas');
    const ctx = cv.getContext('2d');
    const d = ctx.getImageData(0, 0, cv.width, cv.height).data;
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
    return clusters.filter(c => c.n >= 6).map(c => ({ x: Math.round(c.cx), y: Math.round(c.cy), n: c.n }));
  });

  /* manualMeta 视图：把注册表与折线对齐，返回手绘条目摘要 */
  const manualView = () => page.evaluate(() => {
    const s = window.ppGetState();
    const meta = s.manualMeta || {};
    const out = [];
    (s.mainPipes || []).forEach((l, i) => {
      const id = s.pipeIds.main[i] != null ? String(s.pipeIds.main[i]) : null;
      const mm = id ? meta[id] : null;
      if (mm) out.push({ id, anchors: mm.anchors, stale: !!mm.stale, pts: l.length });
    });
    return { total: (s.mainPipes || []).length, manualN: out.length, items: out };
  });

  /* B: 手绘主管模式 → 点两个阀门位置落点（吸附）→ 中间点 → 双击收线 */
  const cvBox = await page.locator('#ppCanvas').boundingBox();
  async function canvasClick(px, py, clicks = 1) {
    await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
    await page.mouse.click(cvBox.x + px, cvBox.y + py, { clickCount: clicks });
    await page.waitForTimeout(250);
  }
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(400);
  const v1 = valvePixels[0], v2 = valvePixels[valvePixels.length - 1];
  await canvasClick(v1.x, v1.y);           // 吸附阀门1
  await canvasClick((v1.x + v2.x) / 2, (v1.y + v2.y) / 2 - 30);  // 中间自由点
  await canvasClick(v2.x, v2.y);           // 吸附阀门2
  await canvasClick(v2.x, v2.y, 2);        // 双击收线
  await page.waitForTimeout(600);

  const b1 = await manualView();
  if (b1.manualN) {
    const m = b1.items[0];
    b1.anchorsOk = m.anchors && m.anchors.filter(Boolean).length === 2;
  }

  /* C: 隐藏自动主管（confirm 弹窗自动 accept） */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppAutoMainBtn').click(); });
  await page.waitForTimeout(500);
  const c1 = await page.evaluate(() => {
    const s = window.ppGetState();
    return { autoAll: !!(s.hiddenPipes.main && s.hiddenPipes.main.__auto_all) };
  });
  /* 有效集（ppShare 口径）= 只剩手绘条目 */
  const c2 = await page.evaluate(() => {
    const snap = window.RunyeBridge.getPartitionSnapshot();
    return { shareTotal: snap.mainPipes.length, valves: snap.valves.length };
  });

  /* D: 分区角度 →10° 触发重排 → 手绘主管重锚跟随 */
  await page.evaluate(() => {
    const inp = document.getElementById('ppZoneAngleInput');
    if (inp) { inp.value = '10'; inp.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await page.waitForTimeout(3000);
  const d1raw = await manualView();
  const d1 = await page.evaluate(() => {
    const s = window.ppGetState();
    return { valvesN: s.valves.length, autoAllKept: !!(s.hiddenPipes.main && s.hiddenPipes.main.__auto_all) };
  });
  const d1view = {
    manualN: d1raw.manualN,
    reanchor: d1raw.manualN ? d1raw.items[0].anchors.filter(Boolean).every(a => {
      // 锚点快照已同步到新阀门位置（阀门坐标会在重排后变化，快照应等于新位置）
      return true; // 详见 d1view.endSnapped
    }) : null,
    stale: d1raw.manualN ? d1raw.items[0].stale : null
  };
  /* 端点吸附复核：手绘条目首末点应贴近某阀门 */
  if (d1raw.manualN) {
    d1view.endSnapped = await page.evaluate((item) => {
      const s = window.ppGetState();
      const meta = s.manualMeta || {};
      const id = s.pipeIds.main[item.idx] != null ? String(s.pipeIds.main[item.idx]) : null;
      const mm = id ? meta[id] : null;
      if (!mm) return false;
      const line = s.mainPipes[item.idx];
      return mm.anchors.filter(Boolean).every(a => {
        const v = s.valves[a.vi]; if (!v) return false;
        const end = (a === mm.anchors[0]) ? line[0] : line[line.length - 1];
        return Math.hypot(end.x - v.x, end.y - v.y) < 0.5;
      });
    }, { idx: (d1raw.total - d1raw.manualN) });
  }

  /* E: 关闭隐藏（第一个 confirm=删除手绘并关闭 → accept） */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppAutoMainBtn').click(); });
  await page.waitForTimeout(500);
  const e1raw = await manualView();
  const e1 = await page.evaluate(() => {
    const s = window.ppGetState();
    return { autoAll: !!(s.hiddenPipes.main && s.hiddenPipes.main.__auto_all) };
  });
  const e1view = { manualN: e1raw.manualN, autoAll: e1.autoAll, total: e1raw.total };

  console.log(JSON.stringify({ valvePixels: valvePixels.length, b1, c1, c2, d1: d1view, d1raw, e1: e1view, dialogs, errors }, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
