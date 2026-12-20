/* tmp/v1142_font_audit.cjs — 量测左侧工具栏 vs 顶部导航栏的实际字号层级 */
const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1041 } });
  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  await page.evaluate(() => { try { if (typeof window.ryJumpToSection === 'function') window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
  await page.waitForTimeout(1500);
  const report = await page.evaluate(() => {
    function fs(el) {
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { fs: cs.fontSize, w: cs.fontWeight, vis: !!(el.offsetWidth || el.offsetHeight), cls: (el.className || '').toString().slice(0, 60), tag: el.tagName };
    }
    const out = {};
    out.nav = fs(document.querySelector('.fn-nav .fn-link'));
    out.navActive = fs(document.querySelector('.fn-nav .fn-link.fn-active, .fn-nav button.fn-link'));
    out.grip = fs(document.getElementById('ryCadSideGrip'));
    out.summary2 = fs(document.querySelector('#ryCadGrpPipe > summary'));
    out.summary3 = fs(document.querySelector('#ryCadGrpTl > summary'));
    out.summaryGr = fs(document.querySelector('#ryCadGrpGr > summary'));
    out.summaryDemo = fs(document.querySelector('#ryCadGrpDemo > summary'));
    /* 工具栏内滚动出的常见文字元素抽样 */
    const sels = ['.pp-plan-label', '.pp-plan-item', '.pp-plan-name', '.pp-cf-table th', '.pp-cf-table td',
      '.pp-side h3', '.pp-side h4', '.pp-side summary', '.ry-props-head', '.pp-section-label'];
    sels.forEach(s => { const el = document.querySelector('#ryCadSide ' + s); if (el) out[s] = fs(el); });
    /* 全量扫描：工具栏内所有可见元素按 computed fontSize 分组（前 60 个字符类名） */
    const buckets = {};
    document.querySelectorAll('#ryCadSide *').forEach(el => {
      if (!(el.offsetWidth || el.offsetHeight)) return;
      const t = (el.textContent || '').trim();
      if (!t) return;
      const f = getComputedStyle(el).fontSize;
      const hasTextNode = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim());
      if (!hasTextNode) return;
      const key = f;
      if (!buckets[key]) buckets[key] = [];
      if (buckets[key].length < 6) buckets[key].push(el.tagName + '.' + (el.className || '').toString().split(' ')[0] + '「' + t.slice(0, 14) + '」');
    });
    out.buckets = buckets;
    return out;
  });
  console.log(JSON.stringify(report, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
