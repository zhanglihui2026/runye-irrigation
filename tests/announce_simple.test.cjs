'use strict';
/* tests/announce_simple.test.cjs —— 首页公告弹窗「会员取消后」文案
 *
 * 2026-11-28 用户取消会员：正文不再出现「邀 3 位好友解锁高级会员」，
 * 改为「纯公益，无收费套路，无会员门槛」；主动作改为中性的「登录 / 云同步」。
 *
 * 这条锁只钉三件事（多钉会绑死版式）：
 *   ① 会员取消后的正文逐字在代码里（改文案的人必须是有意的）；
 *   ② 旧版的三块（副标题 / 5 条列表 / 页脚说明）不许回来；
 *   ③ 地址是可点链接、动作只剩「登录 + 复制链接」；
 *   ④ 公告脚本 ?v= 与 sw VERSION 同抬（公告内容是 CORE 改动，必须一起刷新缓存）。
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

const MAIN = '纯公益，无收费套路，无会员门槛';
const TAIL = '，欢迎反馈 BUG，浏览器即开即用，欢迎转发给农业灌溉同行。';

test('① 标题 + 会员取消后正文都在代码里（逐字）', () => {
  assert.ok(js.includes("'免费开源灌溉设计工具'"), '缺标题「免费开源灌溉设计工具」');
  assert.ok(js.includes(MAIN), '缺「纯公益，无收费套路，无会员门槛」');
  assert.ok(js.includes(TAIL), '缺后半句「欢迎反馈 BUG，浏览器即开即用，欢迎转发给农业灌溉同行」');
  assert.ok(!js.includes('邀 3 位好友注册，解锁高级会员'), '会员取消后不得再出现邀请解锁会员文案');
});

test('② 旧版三块不许回来（副标题 / 5 条列表 / 页脚说明）', () => {
  assert.ok(!/ry-ann-sub/.test(js), '旧副标题 .ry-ann-sub 又回来了');
  assert.ok(!/ry-ann-list/.test(js), '旧 5 条列表 .ry-ann-list 又回来了');
  assert.ok(!/ry-ann-note/.test(js), '旧页脚说明 .ry-ann-note 又回来了');
  assert.ok(!/免费代绘|赠送 30 天|恳请多多转发/.test(js), '旧文案句子又回来了');
});

test('③ 地址是可点链接，动作只剩登录 + 复制链接', () => {
  assert.ok(/var url = el\('a', 'ry-ann-url', SITE\)/.test(js), '地址必须用 <a> 渲染（转发场景要能直接点/右键复制）');
  assert.ok(/url\.href = SITE/.test(js), '缺 href');
  assert.ok(/url\.target = '_blank'/.test(js), '缺 target=_blank（否则点开把自己这页替换掉）');
  assert.ok(/rel = 'noopener'/.test(js), '缺 rel=noopener');
  assert.ok(!/bGo|开始使用/.test(js), '「开始使用」应已删除（× 与登录按钮已够）');
  assert.ok(/'登录 \/ 云同步'/.test(js), '主动作必须是中性的登录 / 云同步');
  assert.ok(/bCopy/.test(js) && /'复制链接'/.test(js), '缺「复制链接」');
});

test('④ 公告脚本 ?v= 与 sw VERSION 同抬（公告内容已改，必须刷新缓存）', () => {
  const m = html.match(/<script src="runye-announce\.js\?v=([0-9a-zA-Z._-]+)"><\/script>/);
  assert.ok(m, 'index.html 里没有 runye-announce.js 的 <script>');
  const ver = m[1];
  const swVersion = (sw.match(/^const VERSION = 'v([^']+)';/m) || [])[1];
  assert.ok(swVersion, 'sw.js 缺少 VERSION 主版本串');
  /* [H09·2026-12-18] 串=内容哈希；「公告内容改了必须刷新缓存」由哈希自动成立 */
  const { refSha8 } = require('./_verhash_lib.cjs');
  assert.equal(ver, refSha8(path.join(ROOT, 'runye-announce.js')), '公告 ?v= 必须等于 runye-announce.js 内容哈希（H09 内容派生）');
  assert.match(sw, /"runye-announce\.js"/, 'runye-announce.js 必须在 CORE 名单里（缓存优先级不受 ?v= 影响）');
});
