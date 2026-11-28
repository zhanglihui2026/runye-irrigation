'use strict';
/* tests/ai_member_register.test.cjs — [2026-11-28] 会员取消后的在线 AI 契约
 * 覆盖：会员注册入口退役 / 匿名 user_id 仍按 5 次限流 / 管理员访问码仍可不限次 /
 *      whoami 严格校验管理员码 / 无会员环境也能调用。
 */
const test = require('node:test'), assert = require('node:assert/strict');
const repo = require('path').join(__dirname, '..');
process.env.NODE_ENV = 'test'; process.env.AI_QUOTA_TEST_MODE = '1';
process.env.DEEPSEEK_API_KEY = 'test-placeholder';
process.env.AI_MEMBER_TOKENS = JSON.stringify({ 'reg-admin-code': 'admin:boss', 'reg-user-code': 'member-x' });
const good = { version: 1, design: { tape_spacing: .4, emitter_spacing: .3, emitter_flow: .8 } };
function body() { return { user_id: 'browser-x', polygon: [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 100 }, { x: 0, y: 100 }], area: 20000 }; }
let response = good, modelCalls = 0;
global.fetch = async () => { modelCalls++; return { ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content: JSON.stringify(response) } }] }) }; };
const handler = require(repo + '/api/ai-irrigation.js');
async function call(p, token) {
  let raw;
  await handler({ method: 'POST', headers: { authorization: token ? ('Bearer ' + token) : '' }, body: p }, { setHeader() {}, end(s) { raw = s; } });
  return JSON.parse(raw);
}
function reset() { handler.__test._reset(); response = good; modelCalls = 0; }

test('member self-register is retired; anonymous user_id still gets quota 4 after first use', async () => {
  reset();
  const r = await call({ action: 'register', user_id: 'whatever-browser-id' });
  assert.equal(r.code, 410);
  assert.match(r.msg, /会员注册入口已取消/);
  const p = await call(body(), '');
  assert.equal(p.code, 0);
  assert.equal(p.quota_left, 4);
});

test('admin code bypasses the 5-use quota entirely', async () => {
  reset();
  for (let i = 0; i < 7; i++) {
    const r = await call(body(), 'reg-admin-code');
    assert.equal(r.code, 0, 'call #' + (i + 1));
    assert.equal(r.quota_left, '不限');
  }
  assert.equal(modelCalls, 7);
});

test('anonymous browser id remains capped at 5 (6th is 429)', async () => {
  reset();
  for (let i = 0; i < 5; i++) assert.equal((await call(body(), '')).code, 0);
  assert.equal((await call(body(), '')).code, 429);
  assert.equal(modelCalls, 5);
});

test('legacy kill switch is irrelevant now; register action always stays retired', async () => {
  reset();
  process.env.AI_SELF_REGISTER = '0';
  try { assert.equal((await call({ action: 'register' })).code, 410); }
  finally { delete process.env.AI_SELF_REGISTER; }
  process.env.VERCEL = '1';
  try { assert.equal((await call({ action: 'register' })).code, 410); }
  finally { delete process.env.VERCEL; }
  assert.equal(modelCalls, 0);
});

test('anonymous call works when membership env is absent (no env fallback leak)', async () => {
  reset();
  const saved = process.env.AI_MEMBER_TOKENS;
  try {
    delete process.env.AI_MEMBER_TOKENS;
    const p = await call(body(), '');
    assert.equal(p.code, 0);
  } finally { process.env.AI_MEMBER_TOKENS = saved; }
});

test('whoami still identifies legacy admin/normal code and rejects invalid code with 401', async () => {
  reset();
  const a = await call({ action: 'whoami' }, 'reg-admin-code');
  assert.equal(a.code, 0);
  const ai = JSON.parse(a.data);
  assert.equal(ai.admin, true); assert.equal(ai.user_id, 'boss');
  const u = await call({ action: 'whoami' }, 'reg-user-code');
  assert.equal(u.code, 0); assert.equal(JSON.parse(u.data).admin, false);
  const bad = await call({ action: 'whoami' }, 'nope');
  assert.equal(bad.code, 401);
});
