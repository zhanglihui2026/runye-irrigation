const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1600, height: 950 } });
  await page.goto('http://127.0.0.1:8768/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(() => !!window.ppLoadPolygon, null, { timeout: 30000 });
  const r = await page.evaluate(() => ({
    winType: typeof window.tlAutoGenerate,
    bareType: (function(){ try { return typeof tlAutoGenerate; } catch(e){ return 'throw:'+e.message.slice(0,40); } })(),
    winCall: typeof window.tlAutoGenerate === 'function' ? 'callable' : 'no',
    renderType: typeof renderThreeLevel,
    keys: Object.keys(window).filter(k => /tlAuto/i.test(k))
  }));
  console.log(JSON.stringify(r, null, 1));
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
