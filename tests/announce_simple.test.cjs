'use strict';
/* tests/announce_simple.test.cjs —— 公告弹窗已取消（v1219-guide-nav 防回流锁）
 *
 * 2026-12-19 用户指令：「这个弹窗取消吧，一堆弹窗，用起来太麻烦了」——
 * runye-announce.js「免费开源灌溉设计工具」公告卡不再在首页弹出。
 *
 * 本锁钉三件事：
 *   ① index.html 不得引用 runye-announce.js（防回流）；
 *   ② sw.js CORE 不得再含 runye-announce.js（离线壳不再预缓存未用模块）；
 *   ③ 模块文件本身保留在仓库（恢复 = 页面加回标签 + CORE 加回条目，文件内容不动）。
 * 历史口径（2026-11-28 会员取消后文案）仍钉在模块文件里：正文「纯公益，无收费套路，
 * 无会员门槛」、动作只剩「登录 + 复制链接」——恢复时文案不得回退。
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const raw = fs.readFileSync(path.join(ROOT, 'runye-announce.js'), 'utf8');
const js = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

test('① index.html 不得引用 runye-announce.js（弹窗已取消，防回流）', () => {
  const live = html.replace(/<!--[\s\S]*?-->/g, '');
  assert.ok(!/<script\s+src="runye-announce\.js/.test(live),
    '公告弹窗已按用户指令取消（2026-12-19），不得回流 index.html');
  /* 回滚注释标签保留（恢复入口） */
  assert.ok(/runye-announce\.js\?v=/.test(html), '回滚注释标签必须保留（恢复入口）');
});

test('② sw.js CORE 不再含 runye-announce.js', () => {
  assert.ok(!/"runye-announce\.js"/.test(sw), 'CORE 已摘 runye-announce.js，不得回流');
});

test('③ 模块文件保留且文案口径不回退（恢复时直接加回标签即可）', () => {
  assert.ok(fs.existsSync(path.join(ROOT, 'runye-announce.js')), '模块文件必须保留');
  assert.ok(js.includes("'免费开源灌溉设计工具'"), '标题不得丢');
  assert.ok(js.includes('纯公益，无收费套路，无会员门槛'), '会员取消后的正文口径不得回退');
  assert.ok(js.includes('，欢迎反馈 BUG，浏览器即开即用'), '后半句正文不得丢');
  assert.ok(!js.includes('邀 3 位好友注册，解锁高级会员'), '邀请解锁会员文案不得回来');
  assert.ok(!/ry-ann-sub/.test(js) && !/ry-ann-list/.test(js) && !/ry-ann-note/.test(js),
    '旧版三块（副标题/5 条列表/页脚说明）不得回来');
  assert.ok(/'登录 \/ 云同步'/.test(js), '主动作必须是中性的登录 / 云同步');
  assert.ok(/bCopy/.test(js) && /'复制链接'/.test(js), '「复制链接」动作保留');
});
