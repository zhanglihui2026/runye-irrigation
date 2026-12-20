/* v1110 顶栏「更多常驻展开」视觉核对 + 高清顶栏特写（本地/线上通用）。
   用法：node tmp/v1110_topbar.cjs [url] [out.png]
   默认打开本地 index.html?full=1&rymock=L2#onlineMapSection。 */
const { chromium } = require('playwright');
const path = require('path');

const ARG_URL = process.argv[2] || null;
const ARG_OUT = process.argv[3] || path.join(__dirname, 'v1110_topbar_expanded.png');

(async () => {
  const browser = await chromium.launch({
    channel: 'msedge',
    executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    headless: true,
    args: ['--allow-file-access-from-files', '--no-first-run', '--no-default-browser-check'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.route('**/*', (r) =>
    /app\.tcloudbase\.com\/entitle/.test(r.request().url()) ? r.abort() : r.continue());

  const local = 'file:///' + path.resolve(__dirname, '..', 'index.html').replace(/\\/g, '/')
    + '?full=1&rymock=L2#onlineMapSection';
  const url = ARG_URL || local;
  await page.goto(url, { waitUntil: 'load', timeout: 90000 });

  /* 等权益就绪 + 插件导航全部挂载收敛。线上静态资源比 file:// 慢，
     只等 .fn-link 数量会截到半加载态（面板缺等高线解析、智能规划未归位）。
     收敛条件：顶栏 >=15 项、插件项 >=8、常驻面板 >=4 项且含「等高线解析」、无 pending。 */
  const converged = () => {
    const ls = [...document.querySelectorAll('.fn-nav .fn-link')];
    const panel = document.querySelector('.fn-nav .fn-more-panel');
    const plugs = document.querySelectorAll('[data-ry-plugin-nav]').length;
    const panelItems = panel ? [...panel.querySelectorAll('.fn-link')] : [];
    const panelOk = panelItems.length >= 4 &&
      panelItems.some((a) => a.textContent.indexOf('等高线解析') >= 0);
    return ls.length >= 15 && plugs >= 8 && panelOk &&
      !ls.some((a) => a.classList.contains('fn-pending'));
  };
  await page.waitForFunction(converged, { timeout: 40000 }).catch(() => {});
  await page.evaluate(() => {
    try { if (window.RyAnnounce && window.RyAnnounce.close) window.RyAnnounce.close(); } catch (e) {}
    const x = document.querySelector('.ry-ann-x'); if (x) x.click();
    const b = [...document.querySelectorAll('.ry-ann-btn')]
      .find((n) => /开始使用|知道了|关闭/.test(n.textContent || ''));
    if (b) b.click();
  });
  /* 公告关闭会触发权益/插件重挂载，再等一次收敛 + 稳定间隔才取快照 */
  await page.waitForFunction(converged, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1800);

  const info = await page.evaluate(() => {
    const panel = document.querySelector('.fn-nav .fn-more-panel');
    const nav = document.querySelector('.fn-nav');
    return {
      url: location.href,
      versionBadge: (document.getElementById('ryNavVersion') || {}).textContent || '',
      hasMoreFoldBtn: !!document.querySelector('.fn-nav .fn-more-btn'),
      morePanelHidden: panel ? panel.hidden : null,
      morePanelPosition: panel ? getComputedStyle(panel).position : null,
      morePanelItems: panel ? [...panel.querySelectorAll('.fn-link')].map((a) => a.textContent.trim()) : [],
      navHeight: nav ? +nav.getBoundingClientRect().height.toFixed(1) : null,
      topbarItems: [...document.querySelectorAll('.fn-nav .fn-link')].map((a) => a.textContent.trim()),
    };
  });
  console.log(JSON.stringify({ ...info, pageErrors: errs }, null, 2));
  await page.screenshot({ path: ARG_OUT, clip: { x: 0, y: 0, width: 1440, height: 46 } });
  console.log('screenshot -> ' + ARG_OUT);
  await browser.close();
})().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; });
