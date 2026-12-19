'use strict';
/* tests/version_sync.test.cjs —— 资源串卫生契约
 *
 * 为什么要有这个文件（不是风格洁癖，是已经出过线上故障）：
 *   v632 那次只把 `sw.js` 的 VERSION 抬了，忘了抬 index.html 里 `style-01.css?v=`。
 *   结果老用户浏览器按旧的 `?v=` 命中 HTTP 缓存 ⇒ 拿到旧 CSS，界面看起来"没生效"。
 *
 * [H09 · 2026-12-18] 契约改写：资源串 ?v= 改为**目标文件内容 sha1 前 8 位**
 *   （scripts/version-hash.cjs 生成）。原来的「?v= 与 VERSION 同抬」纪律退役——
 *   人工同抬的根本问题（忘抬 / 只抬一半 / 一抬 32 键全失效）由内容派生自动消灭：
 *   内容不变串不变，内容变了串必变。VERSION 只保留两件事：activate prune、导航胶囊。
 *
 * 钉三件事：
 *   ① 每个页面每条本地 .js/.css 引用的 ?v= 必须等于目标文件内容哈希（auditPageRefs）；
 *   ② 审计函数本身要被反向用例证明会红（拿合成文本喂它，不是只跑真仓库——真仓库全绿
 *      只说明"今天没坏"，不说明"坏了会响"）；
 *   ③ `CORE` 条目不许带 `?v=`：install 会按原样 addAll（带着查询串），而 fetch 侧按
 *      `key()`（抹掉查询串）去查 ⇒ 存的和查的不是同一个 key，离线必然 miss。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { refSha8, auditPageRefs, countHashRefs } = require('./_verhash_lib.cjs');

const ROOT = path.join(__dirname, '..');

test('hash refresh covers dynamic scripts and updates loader dependencies in one pass', t => {
  const os=require('node:os'),{scan,refresh}=require('../scripts/version-hash.cjs');
  const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'ry-hash-review-'));
  t.after(()=>{assert.ok(path.basename(fixture).startsWith('ry-hash-review-'));fs.rmSync(fixture,{recursive:true,force:true});});
  fs.writeFileSync(path.join(fixture,'child.js'),'export const value=2;');
  fs.writeFileSync(path.join(fixture,'loader.js'),"import {value} from './child.js?v=old';");
  fs.writeFileSync(path.join(fixture,'ai.js'),'window.ai=1;');
  fs.writeFileSync(path.join(fixture,'index.html'),'<script src="loader.js?v=old"></script><script>s.src = \'ai.js?v=old\';</script><script src="https://cdn.example.com/library.js?v=1"></script>');
  const files=['index.html','loader.js'];
  assert.equal(scan(fixture,files).points.length,3);
  refresh(fixture,files);
  assert.deepEqual(scan(fixture,files).points.filter(p=>p.oldV!==p.newV),[]);
  assert.deepEqual(refresh(fixture,files),[],'second run makes no writes');
  fs.writeFileSync(path.join(fixture,'child.js'),'export const value=3;');
  refresh(fixture,files);
  assert.deepEqual(scan(fixture,files).points.filter(p=>p.oldV!==p.newV),[],'index reflects changed loader bytes immediately');
  const before=fs.readFileSync(path.join(fixture,'loader.js'),'utf8');
  fs.writeFileSync(path.join(fixture,'index.html'),'<script src="missing.js?v=old"></script>');
  assert.throws(()=>refresh(fixture,files),/引用目标不存在/);
  assert.equal(fs.readFileSync(path.join(fixture,'loader.js'),'utf8'),before,'missing targets reject before any write');
});

test('production dynamic AI and SDK loader references are covered by the hash checker', () => {
  const {scan}=require('../scripts/version-hash.cjs');
  const result=scan();
  assert.deepEqual(result.missing,[]);
  for(const rel of ['runye-ai-plan.js','pwa/vendor/cloudbase-js-sdk-3.8.2.bundle.js']) {
    const dynamic=result.points.filter(p=>p.rel===rel && /s\.src|SDK_BUNDLE_FILE/.test(p.full));
    assert.ok(dynamic.length,rel+' dynamic reference is audited');
    assert.ok(dynamic.every(p=>p.oldV===p.newV));
  }
});

/* ---------- 审计函数（纯函数，便于反向自检） ---------- */

function readVersion(swText) {
  const m = swText.match(/^const VERSION = '([^']+)';/m);
  return m ? m[1] : null;
}

/* pages: [{ path, text }]；返回与内容哈希不符的引用清单 */
function auditVersionSync(pages) {
  const bad = [];
  for (const page of pages) {
    for (const r of auditPageRefs(page.path, page.text)) {
      if (r.got !== r.want) bad.push({ path: page.path, rel: r.rel, got: r.got, want: r.want });
    }
  }
  return bad;
}

function coreEntries(swText) {
  const m = swText.match(/const CORE = \[([\s\S]*?)\n\];/);
  if (!m) return null;
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
}

/* ---------- 真仓库 ---------- */
const swText = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

/* 生产页面：仓库根目录的 *.html（跳过 _ 开头的备份/探针页） */
const pages = fs.readdirSync(ROOT)
  .filter((f) => f.endsWith('.html') && !/^_/.test(f))
  .map((f) => ({ path: f, text: fs.readFileSync(path.join(ROOT, f), 'utf8') }));

test('发布纪律：sw.js 里存在 VERSION 常量（activate prune / 导航胶囊仍需要它）', () => {
  const v = readVersion(swText);
  assert.ok(v, 'sw.js 里应有一行 `const VERSION = \'v...\';`');
  assert.ok(/^v\d+-[a-z0-9-]+$/.test(v), 'VERSION 形如 v1203-nav-steps，实际 ' + v);
});

test('发布纪律：每个页面每条本地引用的 ?v= 都等于目标文件内容哈希', () => {
  const bad = auditVersionSync(pages);
  assert.deepEqual(bad, [],
    '资源串与文件内容不符（H09 后由 scripts/version-hash.cjs 派生，不该手写）。\n' +
    bad.slice(0, 10).map((b) => '  ' + b.path + '：' + b.rel + ' 页面写 ' + b.got + '，期望 ' + b.want).join('\n') +
    (bad.length > 10 ? '\n  …共 ' + bad.length + ' 条' : '') +
    '\n  ⇒ 运行 `node scripts/version-hash.cjs --write` 修正。');
});

test('发布纪律：至少有 100 条哈希引用（否则上一条是空断言）', () => {
  const total = pages.reduce((n, p) => n + countHashRefs(p.text), 0);
  assert.ok(total >= 100, '全站 ?v=<8位哈希> 引用仅 ' + total + ' 条 —— H09 契约疑似整体退化');
});

/* ---------- ①b 导航栏版本徽标（v1031 → H09 改数据源） ---------- */
test('导航栏版本号：徽标存在，数据源为 sw.js VERSION（fetch 解析，哈希化后样式表串不再是版本号）', () => {
  const idx = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(idx, /id="ryNavVersion"/, '顶栏「设置」右侧的版本徽标应存在');
  assert.match(idx, /fetch\('sw\.js'/, '徽标应 fetch sw.js 解析 VERSION（H09 后样式表 ?v= 是内容哈希，不能当版本号显示）');
  assert.match(idx, /data-ry-version-full/, '完整版本标识应写入属性便于核对');
  const tag = idx.match(/<span[^>]*id="ryNavVersion"[^>]*>([\s\S]*?)<\/span>/);
  assert.ok(tag, '应能解析版本徽标标签');
  assert.equal(tag[1].trim(), '', '版本号必须由 JS 填充；写死会在下次发布时变成过期版本号');
});

/* ---------- ② 反向自检：审计函数真的会红 ---------- */
test('审计自检：引用串与内容哈希不符必须被点名（合成文本，不碰真仓库）', () => {
  /* 造一个临时文件做真实哈希源（auditPageRefs 需要目标文件存在） */
  const tmp = path.join(ROOT, 'tests', '_verhash_probe_target.js');
  fs.writeFileSync(tmp, '/* probe content v1 */\n', 'utf8');
  try {
    const want = refSha8(tmp);
    const text = '<script src="tests/_verhash_probe_target.js?v=' + want + '"></script>';
    const ok = auditVersionSync([{ path: 'index.html', text }]);
    assert.deepEqual(ok, [], '一致时不许有输出');

    const badText = text.replace(want, '00000000');
    const bad = auditVersionSync([{ path: 'index.html', text: badText }]);
    assert.equal(bad.length, 1, '引用串 ≠ 内容哈希时审计必须报出来');
    assert.equal(bad[0].got, '00000000');
    assert.equal(bad[0].want, want);
  } finally {
    fs.unlinkSync(tmp);
  }
});

/* ---------- ③ CORE 名单不许带查询串 ---------- */
test('CORE 卫生：名单条目不许带 ?v=（addAll 存的 key 与 fetch 查的 key 会不一致）', () => {
  const entries = coreEntries(swText);
  assert.ok(entries && entries.length > 20, 'sw.js 的 CORE 名单没解析出来（' + (entries ? entries.length : 'null') + '）');
  const withQuery = entries.filter((e) => e.includes('?'));
  assert.deepEqual(withQuery, [],
    'CORE 里出现了带查询串的条目：' + withQuery.join(', ') + '\n' +
    '  install 按原样 addAll、fetch 按 key()（抹掉 ?v=）查 ⇒ 存查不同 key，离线必 miss。\n' +
    '  版本号请写在页面标签上，名单里写裸路径。');
});

test('CORE 卫生：名单里不许有空串或纯空白条目', () => {
  const entries = coreEntries(swText);
  assert.ok(entries, 'CORE 名单没解析出来');
  const empty = entries.filter((e) => !e.trim());
  assert.deepEqual(empty, [], 'CORE 里有空条目，addAll 会去请求当前目录');
});
