/* 字号实测：山地左栏 vs 分区与管路左栏（computed style，含全局 13px 兜底的实际结果） */
import { chromium } from 'playwright';
const base = process.env.RY_BASE || 'http://127.0.0.1:8768';

const B = await chromium.launch({ headless: true, channel: 'msedge' });
const ctx = await B.newContext({ viewport: { width: 1500, height: 950 }, serviceWorkers: 'block' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', e => errs.push(String(e).slice(0, 160)));

await p.goto(base + '/terrain/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForTimeout(2500);

const mtn = await p.evaluate(() => {
  const q = (sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { sel, size: cs.fontSize, weight: cs.fontWeight, h: Math.round(el.getBoundingClientRect().height),
      text: (el.textContent || '').trim().slice(0, 22) };
  };
  /* 左栏所有按钮：对比「按钮字号」与「同栏正文（.t-sprow label / .t-spgroup / 摘要）」 */
  const btns = [...document.querySelectorAll('.t-side button, #terrainSection button')].slice(0, 24).map(b => {
    const cs = getComputedStyle(b);
    return { id: b.id || b.className, size: cs.fontSize, h: Math.round(b.getBoundingClientRect().height),
      text: (b.textContent || '').trim().slice(0, 18) };
  });
  return {
    probes: ['#mtnFlowApply', '#mtnGroupApply', '#mtnSizeApply', '#mtnHydraulicVerify', '#btnSendHome', '#mtnImport',
      '#mtnDesignCard .t-sprow label', '#mtnDesignCard .t-spgroup', '#mtnFlowSummary', '#mtnHydraulicSummary',
      '#mtnDesignCard summary'].map(q),
    btns,
    sizeHist: (() => {
      const m = {};
      btns.forEach(b => { m[b.size] = (m[b.size] || 0) + 1; });
      return m;
    })()
  };
});

await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_fs_mtn_before.png' });

/* 分区与管路左栏（主程序）作参照 */
await p.goto(base + '/index.html', { waitUntil: 'load', timeout: 90000 });
await p.waitForFunction(() => !!window.ryJumpToSection, null, { timeout: 40000 });
await p.waitForTimeout(1500);
await p.evaluate(() => { try { window.ryJumpToSection('pipePlanSection'); } catch (e) {} });
await p.waitForTimeout(3500);
const pipe = await p.evaluate(() => {
  const host = document.getElementById('pipePlanSection');
  if (!host) return { err: 'no section' };
  const btns = [...host.querySelectorAll('button')].filter(b => b.offsetParent !== null).slice(0, 26).map(b => {
    const cs = getComputedStyle(b);
    return { id: b.id || b.className.slice(0, 24), size: cs.fontSize, h: Math.round(b.getBoundingClientRect().height),
      text: (b.textContent || '').trim().slice(0, 18) };
  });
  const labels = [...host.querySelectorAll('label, .pp-row, .pp-kv')].filter(e => e.offsetParent !== null).slice(0, 12).map(e => {
    const cs = getComputedStyle(e);
    return { tag: e.tagName + '.' + String(e.className).slice(0, 18), size: cs.fontSize, text: (e.textContent || '').trim().slice(0, 16) };
  });
  const hist = {};
  btns.forEach(b => { hist[b.size] = (hist[b.size] || 0) + 1; });
  return { btns, labels, sizeHist: hist };
});

await p.screenshot({ path: 'C:/Users/AHS/runye-irrigation/tmp/_fs_pipe_ref.png' });

console.log(JSON.stringify({ mtn, pipe, errs }, null, 1));
await ctx.close(); await B.close();
