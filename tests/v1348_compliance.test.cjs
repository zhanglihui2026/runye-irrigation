/* v1348 均衡建议规范校核接入（2026-12-23 阶段2 §5 第 4 步「约束满足」侧）
   A：RyComplianceCheck 调用口径集成验证（fixture 直调锁形态——组流量偏差 / hv 组内相对口径 /
      flowIndex 缺 → unassessed 诚实标注，不编造）
   B：引擎接入源契约（check 调用 + advice.compliance 字段 + 组内相对口径锁 + 面板摘要）
   C：注入体检配套（tmp/_inject_v1348_gate.cjs） */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const s09 = fs.readFileSync(path.join(ROOT, 'mod/inline-09.js'), 'utf8');
const sPanel = fs.readFileSync(path.join(ROOT, 'mod/pp-trunk-panel.js'), 'utf8');
const CC = require(path.join(ROOT, 'hydraulic-calc/compliance-check.js'));

test('A① 调用口径：组流量偏差 grp-dev 用真实组流量', () => {
  const r = CC.check({ groups: { flows: [100, 90], ny4368Applicable: false } });
  const dev = r.checks.find(c => c.id === 'grp-dev');
  assert.ok(dev, 'grp-dev 校核项存在');
  assert.equal(dev.actual, 10, '偏差率 = (100-90)/100 = 10%');
  assert.equal(dev.status, 'unassessed', 'NY/T 4368 适用性未确认 → 不判定、不误报（限值 null）');
  assert.ok(/适用性/.test(dev.note), 'note 说明适用性待确认');
});

test('A② mv-hv 组内相对口径：designHead + (head − 组内 min)，flowIndex 缺 → 判定 unassessed', () => {
  /* 两「组」（同泵假设下的全项目灌水器水头相对口径）：组A [20,22]（min 20）、组B [20,26]（min 20）
     → headPressures = [20,22,20,26]。组内相对差 = 灌水器工作水头差（同源可靠）。 */
  const r = CC.check({ emitter: { designHead: 20, headPressures: [20, 22, 20, 26] } });
  const hv = r.checks.find(c => c.id === 'mv-hv');
  assert.ok(hv, 'mv-hv 校核项存在');
  assert.equal(hv.actual, 30, '水头偏差率 = (26-20)/20 = 30%');
  assert.equal(hv.status, 'unassessed', '无 flowIndex → hvLimit 无法换算 → 不判定（note 提示补流态指数）');
  const qv = r.checks.find(c => c.id === 'mv-qv');
  assert.ok(qv && qv.status === 'unassessed', '无 flowIndex → qv 无法由水头反推 → unassessed（不编造）');
});

test('A③ summary 计数与 disclaimer（模块口径不变）', () => {
  const r = CC.check({ emitter: { designHead: 20, headPressures: [20, 22, 20, 26] },
    groups: { flows: [100, 90], ny4368Applicable: false } });
  assert.equal(r.summary.unassessed, 3, 'mv-qv/mv-hv（无 flowIndex）+ grp-dev（适用性未确认）全部诚实 unassessed');
  assert.ok(r.summary.fail === 0 && r.summary.pass === 0, '缺参数场景不得产生 pass/fail');
  assert.ok(/不替代/.test(r.disclaimer), '设计辅助声明');
});

test('B① 引擎接入源契约：check 调用 + 组内相对口径 + advice.compliance', () => {
  assert.ok(s09.includes('window.RyComplianceCheck.check({'), '均衡建议必须跑规范校核');
  assert.ok(s09.includes('designHeadM + (h - gMin)'), 'headPressures 必须是组内相对口径（禁止绝对 head 混入）');
  assert.ok(s09.includes('compliance: compliance,'), 'advice 必须携带 compliance 结果');
  assert.ok(s09.includes('ny4368Applicable: false'), 'NY/T 4368 适用性不得替用户默认 true');
});

test('B② 面板摘要：fail 明示条款与建议，unassessed 归待补参数，不拦截应用', () => {
  assert.ok(sPanel.includes('complianceSummary(advice.compliance)'), '均衡结果文案必须附校核摘要');
  assert.ok(sPanel.includes('项不合格'), 'fail 必须明示');
  assert.ok(sPanel.includes('项待补参数'), 'unassessed 必须明示待补参数');
  /* 行为锁（防源码仍在而函数被空转的恒绿）：vm 切片跑真函数断言输出。
     complianceSummary 是纯逻辑（无外部依赖），可独立切片。 */
  const start = sPanel.indexOf('function complianceSummary(c) {');
  const end = sPanel.indexOf('function setupHeadCap()', start);
  assert.ok(start > 0 && end > start, 'complianceSummary 切片锚点存在');
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(sPanel.slice(start, end), sandbox);
  const fn = sandbox.complianceSummary;   /* vm 顶层函数声明挂 sandbox（不是 window） */
  assert.equal(typeof fn, 'function', 'complianceSummary 必须可从切片提取');
  const fixture = { summary: { pass: 2, warn: 1, fail: 1, unassessed: 3 },
    checks: [{ status: 'fail', item: '灌水器工作水头偏差率 hv', actual: 30, unit: '%', limit: '≤20', suggestion: '缩短毛管、增大管径' }] };
  const out = fn(fixture);
  assert.ok(out.includes('1 项不合格') && out.includes('灌水器工作水头偏差率 hv') && out.includes('缩短毛管'),
    'fail 项必须带条款项名与建议');
  assert.ok(out.includes('3 项待补参数') && out.includes('2 项通过') && out.includes('1 项预警'), '计数完整');
  assert.equal(fn(null), '', '无校核数据 → 空串（不空报）');
  assert.equal(fn({}), '', '无 summary → 空串');
});
