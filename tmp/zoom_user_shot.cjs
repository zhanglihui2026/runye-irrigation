const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const browser = await chromium.launch({ executablePath: 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true });
  const page = await browser.newPage({ viewport: { width: 1108, height: 622 } });
  await page.goto('file:///C:/Users/AHS/.workbuddy/clipboard-images/clipboard-2026-12-05T13-19-37-112Z-9642bb1a.jpg');
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'tmp/user_shot_full.png' });
  await browser.close();
})().catch(e => { console.error('FATAL', e.message); process.exit(1); });
