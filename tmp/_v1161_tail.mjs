/* ── ⑤ [v1161] 应用 → 演示卡必须切换（这是用户报的那条）────────────────────
   验四件事：
     a. 点「当前图面口径」那一行「用」⇒ 回执说「口径无需改动、已重算」，不是失败；
     b. 紧接着点**另一行**「用」⇒ 仍然生效（旧实现应用一次就把 advice 清空，第二次静默失效）；
     c. 每次应用后，演示卡（#mapFlowGroupInfo）的文本必须随之变化（口径/流速/扬程）；
     d. 回滚红线仍在：50/50/50 强应用 → 整笔回滚且口径复原。 */
let probe1 = null, probe2 = null, drawer = null, applySeq = null, rollback = null;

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

await probeClick(16000);
probe1 = await readProbe();

await p.evaluate(() => {
  document.getElementById('mapOdFront').value = '160,200';
  document.getElementById('mapOdMain').value = '140,160';
  document.getElementById('mapOdBranch').value = '90,110,125,140';
});
await probeClick(22000);
probe2 = await readProbe();

/* 先把演示卡打开（选一个组），让 #mapFlowGroupInfo 有内容 —— 用户看到的就是这张卡 */
const demoOpen = await p.evaluate(() => {
  const chips = [...document.querySelectorAll('#mapDemoChips button, #mapDemoChips [data-g]')];
  if (chips.length) { chips[0].click(); return { clicked: chips.length, kind: 'chip' }; }
  try { if (window.RyMapFlowDemo && window.RyMapFlowDemo.play) { window.RyMapFlowDemo.play(0); return { clicked: 1, kind: 'play' }; } } catch (e) { }
  return { clicked: 0 };
});
await p.waitForTimeout(2500);

/* c. 连续应用两行，每次记录演示卡文本 */
applySeq = await p.evaluate(() => {
  const cardOf = () => {
    const el = document.getElementById('mapFlowGroupInfo');
    if (!el || el.hidden) return null;
    return el.textContent.replace(/\s+/g, ' ').trim().slice(0, 260);
  };
  const receipt = () => ((document.getElementById('mapOdProbeResult') || {}).textContent || '').replace(/\s+/g, ' ');
  const snap = () => ({
    trunkOd: (() => { try { const t = window.tlMapTrunkLen(); return t && t.od; } catch (e) { return 'err'; } })(),
    manualFront: window.tlManualCals && window.tlManualCals.front,
    pumpHead: (() => { try { return window.computeThreeLevel().pumpHead; } catch (e) { return 'err'; } })()
  });
  const panel = document.getElementById('mapEconDetailPanel');
  if (!panel) return { err: 'no panel' };
  const rows = [...panel.querySelectorAll('[data-od-apply]')];
  if (!rows.length) return { err: 'no rows' };
  const designBtn = panel.querySelector('tr.is-design [data-od-apply]');
  const out = { nRows: rows.length, steps: [] };

  const doApply = (btn, label) => {
    const key = btn.getAttribute('data-od-apply');
    const before = { card: cardOf(), ...snap() };
    btn.click();
    const after = { card: cardOf(), ...snap(), receipt: receipt().slice(0, 180) };
    out.steps.push({ label, key, before, after,
      cardChanged: before.card !== after.card,
      odChanged: before.trunkOd !== after.trunkOd });
  };

  /* a. 先点「当前图面口径」那一行（用户实际点的就是它） */
  if (designBtn) doApply(designBtn, 'current-row');
  else out.steps.push({ label: 'current-row', skipped: 'no is-design row' });

  /* b. 再点一行不同口径（要能连续生效） */
  const other = rows.filter(b => b !== designBtn).sort((a, b) => {
    const va = Number(a.getAttribute('data-od-apply').split('/')[0]);
    const vb = Number(b.getAttribute('data-od-apply').split('/')[0]);
    return vb - va;
  })[0];
  if (other) doApply(other, 'other-row');
  return out;
});
await p.waitForTimeout(2500);
await p.screenshot({ path: root + '/tmp/v1161_apply_demo.png' });

/* d. 回滚红线 */
rollback = await p.evaluate(() => {
  const w = window.RyMapFlowDemo.whyNot();
  if (!w || w.gate !== 'pass') return { gate: w && w.gate };
  const byG = {};
  (w.zones || []).forEach(z => { const g = z.group == null ? 0 : z.group; (byG[g] = byG[g] || []).push(z.zi); });
  const groups = Object.keys(byG).sort((x, y) => x - y).map(k => byG[k]);
  const adv = window.tlEconBalanceAdvice(groups, { orderBy: 'head' });
  if (!adv || !adv.ok) return { err: 'advice not ok', adv };
  const snap = () => ({
    trunkOd: (() => { try { const t = window.tlMapTrunkLen(); return t && t.od; } catch (e) { return 'err'; } })(),
    manualFront: window.tlManualCals && window.tlManualCals.front
  });
  const before = snap();
  const res = window.tlApplyEconCombo(adv, { front: 50, main: 50, branch: 50 });
  const after = snap();
  return { res, before, after, restored: before.trunkOd === after.trunkOd && before.manualFront === after.manualFront };
});

drawer = await p.evaluate(() => {
  const panel = document.getElementById('mapEconDetailPanel');
  const tab = document.querySelector('#onlineMapSection .ry-map-rail-tab[data-ry-rail="econ"]');
  if (panel && panel.hidden && tab) tab.click();
  if (!panel) return { noPanel: true };
  return {
    label: (tab || {}).textContent, hidden: panel.hidden, title: (panel.querySelector('.ep-title') || {}).textContent,
    heads: [...panel.querySelectorAll('.ep-tbl thead th')].map(t => t.textContent),
    nRows: panel.querySelectorAll('.ep-tbl tbody tr').length
  };
});

console.log(JSON.stringify({
  seeded, clicked, sel, valvePixels: valvePixels.length, drawn: drawn.length,
  dd: { maintCount: ddInfo.maintCount, branchCount: ddInfo.branchCount, wp: ddInfo.wp },
  trunkWrite: { write: trunkWrite.write, points: trunkWrite.points },
  whyNot: { gate: (whyNot || {}).gate, code: (whyNot || {}).code },
  probe1, probe2, demoOpen, applySeq, rollback, drawer, errs
}, null, 1));
await ctx.close(); await B.close();
