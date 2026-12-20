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

  const manualView = () => page.evaluate(() => {
    const s = window.ppGetState();
    const meta = s.manualMeta || {};
    const out = [];
    (s.mainPipes || []).forEach((l, i) => {
      const id = s.pipeIds.main[i] != null ? String(s.pipeIds.main[i]) : null;
      const mm = id ? meta[id] : null;
      if (mm) out.push({
        id, stale: !!mm.stale, pts: l.length,
        pointsN: (mm.points || []).length,
        zoneAngleDeg: mm.zoneAngleDeg,
        /* 已吸附顶点是否贴回阀门新位置 */
        snapErr: (mm.points || []).map(a => {
          const v = (s.valves || [])[a.vi];
          const p = l[a.pi];
          return (!v || !p) ? null : Math.hypot(v.x - p.x, v.y - p.y);
        }).filter(x => x != null)
      });
    });
    return {
      total: (s.mainPipes || []).length, manualN: out.length, items: out,
      zoneAngleDeg: s.zoneAngleDeg,
      branchN: (s.branchPipes || []).length, valveN: (s.valves || []).length
    };
  });

  /* ===== [A] 分区生成：不再输出自动主管；旧按钮已移除 ===== */
  const a = await page.evaluate(() => ({
    mainN: (window.ppGetState().mainPipes || []).length,
    branchN: (window.ppGetState().branchPipes || []).length,
    valveN: (window.ppGetState().valves || []).length,
    autoMainBtn: !!document.getElementById('ppAutoMainBtn'),
    mainDirBtn: !!document.getElementById('ppMainDirBtn'),
    ddMains: window.tlDiagramData ? window.tlDiagramData.mainPipes.length : -1
  }));
  console.log('[A] 分区生成 →', JSON.stringify(a));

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
  const v1 = valvePixels[1], v3 = valvePixels[valvePixels.length - 2] || valvePixels[valvePixels.length - 1];

  /* ===== [B] 手绘主管：吸附两个阀门 + 收线（Enter）→ 注册 points/zoneAngleDeg，刷新三级 ===== */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(300);
  await page.mouse.click(cvBox.x + v1.x, cvBox.y + v1.y);
  await page.waitForTimeout(250);
  await page.mouse.click(cvBox.x + (v1.x + v3.x) / 2, cvBox.y + (v1.y + v3.y) / 2);
  await page.waitForTimeout(250);
  await page.mouse.click(cvBox.x + v3.x, cvBox.y + v3.y);
  await page.waitForTimeout(250);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(800);
  const b = await manualView();
  b.tlMains = await page.evaluate(() => window.tlDiagramData ? window.tlDiagramData.mainPipes.length : -1);
  b.mainLen = await page.evaluate(() => { try { const s = window.ppGetMaterialStats(); return Math.round(s.mainLen * 10) / 10; } catch (e) { return -1; } });
  console.log('[B] 手绘收线 →', JSON.stringify(b));

  /* ===== [C] 互斥保持 + 节点插到手绘主管 ===== */
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('ppManualMainBtn').click(); });
  await page.waitForTimeout(250);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); document.getElementById('tlWsFitNode').click(); });
  await page.waitForTimeout(300);
  const cMutex = await page.evaluate(() => {
    const b = document.querySelector('#ppToolbar [data-mode].active');
    return {
      mode: b ? b.getAttribute('data-mode') : '(none)',
      fitNode: document.getElementById('tlWsFitNode').getAttribute('aria-pressed')
    };
  });
  const nodesBefore = await page.evaluate(() => (window.RyTlNodes ? window.RyTlNodes.list() : []).length);
  await page.mouse.click(cvBox.x + (v1.x + v3.x) / 2 + 3, cvBox.y + (v1.y + v3.y) / 2);
  await page.waitForTimeout(500);
  const cNodes = await page.evaluate((nb) => {
    const list = (window.RyTlNodes ? window.RyTlNodes.list() : []);
    return { added: list.length - nb, newNodes: list.slice(nb).map(n => ({ id: n.id, pid: n.pid, atM: Math.round((n.atM || 0) * 10) / 10 })) };
  }, nodesBefore);
  console.log('[C] 互斥+节点 →', JSON.stringify({ mutex: cMutex, nodes: cNodes }));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  /* ===== [D] 分区角度旋转 → 手绘主管旋转重锚，吸附点贴回阀门 ===== */
  await page.evaluate(() => { try { window.ppSetZoneAngleDeg(30); } catch (e) {} });
  await page.waitForTimeout(4500);
  await page.evaluate(() => { document.querySelectorAll('[class*="ry-ann"]').forEach(n => n.remove()); });
  const d = await manualView();
  d.maxSnapErr = d.items.length ? Math.max(...d.items.flatMap(it => it.snapErr || [0])) : -1;
  d.angleSync = d.items.length ? d.items.every(it => Math.abs(Number(it.zoneAngleDeg) - Number(d.zoneAngleDeg)) < 0.01) : false;
  console.log('[D] 旋转 30° 重锚 →', JSON.stringify(d));

  /* ===== [E] 旧存档遗留自动主管不进有效集（材料不统计） ===== */
  const e = await page.evaluate(() => {
    const st = window.RunyeBridge && window.RunyeBridge.state;
    if (!st) return { skip: 'no-bridge' };
    const before = (() => { try { return Math.round(window.ppGetMaterialStats().mainLen * 10) / 10; } catch (e) { return -1; } })();
    /* 注入一根无注册表的「旧存档自动主管」（300m 长折线） */
    st.mainPipes.push([{ x: 10, y: 10 }, { x: 310, y: 10 }]);
    st.pipeIds.main.push('legacy-auto-x');
    const after = (() => { try { return Math.round(window.ppGetMaterialStats().mainLen * 10) / 10; } catch (e) { return -1; } })();
    st.mainPipes.pop(); st.pipeIds.main.pop();   /* 还原 */
    return { before, after, excluded: Math.abs(after - before) < 0.01 };
  });
  console.log('[E] 旧存档自动主管排除 →', JSON.stringify(e));

  console.log('dialogs:', JSON.stringify(dialogs), 'errors:', JSON.stringify(errors));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
