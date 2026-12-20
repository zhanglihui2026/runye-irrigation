/* ── ⑤ [v1160 主线] 管径 → 反推扬程（比选降为对照）────────────────────────
   验四件事：
     a. 档位留空 ⇒ 每层 3 档、且算完把实际档位回填到输入框（用户下次在真值上改）；
     b. 改档位再算一次 ⇒ 档位真的生效（可反复试，不是一次定生死）；
     c. 右缘明细卡变成**组合表**（一行一个口径），每行带「用」；
     d. 点「用」→ 口径写回图面 + 水泵扬程重算（这是用户要的「回写水泵」）。 */
let probe1 = null, probe2 = null, drawer = null, useRow = null, rollback = null;

const probeClick = async (waitMs) => {
  await p.evaluate(() => { const b = document.getElementById('mapOdProbeRun'); if (b) b.click(); });
  await p.waitForTimeout(waitMs);
};

const readProbe = async () => p.evaluate(() => {
  const v = (id) => { const el = document.getElementById(id); return el ? el.value : null; };
  const panel = document.getElementById('mapEconDetailPanel');
  return {
    result: ((document.getElementById('mapOdProbeResult') || {}).textContent || '').replace(/\s+/g, ' '),
    inputs: { front: v('mapOdFront'), main: v('mapOdMain'), branch: v('mapOdBranch') },
    applyDisabled: (document.getElementById('mapOdProbeApply') || {}).disabled,
    hasData: panel ? panel.getAttribute('data-ry-has-data') : null
  };
});

await probeClick(16000);           /* a. 留空先算一次 */
probe1 = await readProbe();

/* b. 用户改档位再算（真实动作：改输入框 → 点反推） */
await p.evaluate(() => {
  document.getElementById('mapOdFront').value = '160,200';
  document.getElementById('mapOdMain').value = '140,160';
  document.getElementById('mapOdBranch').value = '90,110,125,140';
});
await probeClick(22000);
probe2 = await readProbe();

/* c. 右缘明细卡：组合表 */
drawer = await p.evaluate(() => {
  const panel = document.getElementById('mapEconDetailPanel');
  const tab = document.querySelector('#onlineMapSection .ry-map-rail-tab[data-ry-rail="econ"]');
  if (panel && panel.hidden && tab) tab.click();
  const tabs = [...document.querySelectorAll('#onlineMapSection .ry-map-rail-tab')]
    .map(b => ({ key: b.getAttribute('data-ry-rail'), text: b.textContent, open: b.classList.contains('open'), empty: b.classList.contains('is-empty') }));
  if (!panel) return { noPanel: true, tabs };
  const r = panel.getBoundingClientRect();
  const heads = [...panel.querySelectorAll('.ep-tbl thead th')].map(th => th.textContent);
  const rows = [...panel.querySelectorAll('.ep-tbl tbody tr')].slice(0, 3).map(tr => ({
    cls: tr.className, cells: [...tr.querySelectorAll('td')].map(td => td.textContent),
    use: (tr.querySelector('[data-od-apply]') || {}).getAttribute ? tr.querySelector('[data-od-apply]').getAttribute('data-od-apply') : null
  }));
  return {
    tabs, hidden: panel.hidden, hasData: panel.getAttribute('data-ry-has-data'),
    rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
    title: (panel.querySelector('.ep-title') || {}).textContent,
    heads, nRows: panel.querySelectorAll('.ep-tbl tbody tr').length, rows,
    sum: (panel.querySelector('.ep-sum') || {}).textContent,
    sub: ((panel.querySelectorAll('.ep-sub') || [])[1] || panel.querySelector('.ep-sub') || {}).textContent
  };
});
await p.waitForTimeout(400);
await p.screenshot({ path: root + '/tmp/v1160_od_probe_panel.png' });

/* d. 点组合表第一行「用」→ 口径写回 + 水泵重算 */
useRow = await p.evaluate(() => {
  const panel = document.getElementById('mapEconDetailPanel');
  if (!panel) return { noPanel: true };
  const btn = panel.querySelector('[data-od-apply]');
  if (!btn) return { noBtn: true };
  const key = btn.getAttribute('data-od-apply');
  const before = {
    trunkOd: (() => { try { const t = window.tlMapTrunkLen(); return t && t.od; } catch (e) { return 'err'; } })(),
    manualFront: window.tlManualCals && window.tlManualCals.front,
    pumpHead: (() => { try { return window.computeThreeLevel().pumpHead; } catch (e) { return 'err'; } })()
  };
  btn.click();
  const after = {
    trunkOd: (() => { try { const t = window.tlMapTrunkLen(); return t && t.od; } catch (e) { return 'err'; } })(),
    manualFront: window.tlManualCals && window.tlManualCals.front,
    pumpHead: (() => { try { return window.computeThreeLevel().pumpHead; } catch (e) { return 'err'; } })()
  };
  return {
    key, before, after,
    receipt: ((document.getElementById('mapOdProbeResult') || {}).textContent || '').replace(/\s+/g, ' ').slice(0, 200)
  };
});
await p.waitForTimeout(2500);

/* 回滚红线：重新算一次 advice，再拿 50/50/50 强行应用 ⇒ 必须整笔回滚 */
rollback = await p.evaluate(() => {
  const w = window.RyMapFlowDemo.whyNot();
  if (!w || w.gate !== 'pass') return { gate: w && w.gate };
  const byG = {};
  (w.zones || []).forEach(z => { const g = z.group == null ? 0 : z.group; (byG[g] = byG[g] || []).push(z.zi); });
  const groups = Object.keys(byG).sort((x, y) => x - y).map(k => byG[k]);
  const adv = window.tlEconBalanceAdvice(groups, { orderBy: 'head', tiers: { branch: [90, 110, 125, 140] } });
  if (!adv || !adv.ok) return { err: 'advice not ok', adv };
  const snap = () => ({
    trunkOd: (() => { try { const t = window.tlMapTrunkLen(); return t && t.od; } catch (e) { return 'err'; } })(),
    manualFront: window.tlManualCals && window.tlManualCals.front
  });
  const before = snap();
  const res = window.tlApplyEconCombo(adv, { front: 50, main: 50, branch: 50 });
  const after = snap();
  return { res, before, after, restored: before.trunkOd === after.trunkOd && before.manualFront === after.manualFront,
    rows: (adv.rows || []).length, orderBy: adv.orderBy, systemHead: adv.systemHead, tierLists: adv.tierLists };
});

/* 左栏反推块截图 */
await p.evaluate(() => {
  const box = document.getElementById('mapOdProbeResult');
  if (box) { try { box.scrollIntoView({ block: 'center' }); } catch (e) { } }
});
await p.waitForTimeout(400);
await p.screenshot({ path: root + '/tmp/v1160_od_probe_bar.png' });

console.log(JSON.stringify({
  seeded, clicked, sel, valvePixels: valvePixels.length, drawn: drawn.length,
  dd: { maintCount: ddInfo.maintCount, branchCount: ddInfo.branchCount, polyN: ddInfo.polyN, mains: (ddInfo.mains || []).length, wp: ddInfo.wp },
  trunkWrite: { write: trunkWrite.write, err: trunkWrite.writeErr || trunkWrite.err, points: trunkWrite.points },
  whyNot, diag, detail, probe1, probe2, drawer, useRow, rollback, errs
}, null, 1));
await ctx.close(); await B.close();
