'use strict';
/* tests/v1331_trunk_republish_debounce.test.cjs —— 总管自动重发布去抖（v1330 性能复查）。
 * 背景：顶点拖拽每次 mouseup 落定都提交保存（v1267 口径），v1330 保存即重发布意味着
 * 连续拖 N 个顶点 = N 次完整 tlAutoGenerate（秒级）→ 拖拽必卡。
 * v1331：重发布去抖 600ms（ppQueueTrunkRepublish），连续保存合并为最后一次；
 * 保存提示统一「扬程校核随图面自动刷新」，发布失败 tip 手动指引（成功静默）。
 * 防回流：去抖被拆 / 保存路径复活手动同步话术，任一即红。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const src = read('mod/plot-editor.js');
const sw = read('sw.js');
const idxHtml = read('index.html');
const terrainHtml = read('terrain/index.html');

function sliceFn(name) {
  const at = src.indexOf('function ' + name + '(');
  assert.ok(at >= 0, '源码须含函数 ' + name);
  let i = src.indexOf('{', at), depth = 0;
  for (let j = i; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (!depth) return src.slice(at, j + 1); }
  }
  assert.fail('函数体不闭合：' + name);
}

/* ---------- ① sandbox：去抖行为（600ms 内多次保存只发一次） ---------- */
test('① sandbox：600ms 内连续保存合并为一次重发布', () => {
  const q = sliceFn('ppQueueTrunkRepublish');
  const env2 = eval('(function(){' + `
    let calls = 0, __tipMsgs = [], __timers = [];
    var __trunkRepublishTimer = null;
    const window = {
      tlAutoGenerate: function(){ calls += 1; return true; },
      measuredPolygon: [{x:0,y:0},{x:1,y:0},{x:1,y:1}]
    };
    function tip(m){ __tipMsgs.push(m); }
    function setTimeout(fn, ms){ __timers.push({fn: fn, ms: ms}); return __timers.length; }
    function clearTimeout(t){ if(__timers[t-1]) __timers.splice(t-1, 1); }
    ${q}
    return {
      queue: function(){ ppQueueTrunkRepublish(); },
      pending: function(){ return __timers.length; },
      flush: function(){ const n = __timers.length; const fns = __timers.map(function(x){ return x.fn; }); __timers.length = 0; fns.forEach(function(f){ f(); }); return n; },
      calls: function(){ return calls; }
    };
  })()`);
  env2.queue(); env2.queue(); env2.queue();
  assert.equal(env2.pending(), 1, '三次排队只留一个定时器（前两次被 clearTimeout 取消）');
  const flushed = env2.flush();
  assert.equal(flushed, 1, '只执行一次重发布');
  assert.equal(env2.calls(), 1, 'tlAutoGenerate 只调一次（N 次保存合并）');
  /* 前置检查：无地块边界时静默跳过 */
  const env3 = eval('(function(){' + `
    let calls = 0;
    const window = { tlAutoGenerate: function(){ calls += 1; return true; }, measuredPolygon: [] };
    function tip(m){}
    function setTimeout(fn, ms){ return 1; }
    ${q}
    return { queue: function(){ ppQueueTrunkRepublish(); }, calls: function(){ return calls; } };
  })()`);
  env3.queue();
  assert.equal(env3.calls(), 0, '无地块边界必须静默跳过（连定时器都不排）');
});

/* ---------- ② 保存路径：排队调用 + 新提示 + 旧话术移除 ---------- */
test('② 保存路径：ppQueueTrunkRepublish 排队 + 「随图面自动刷新」提示', () => {
  const fn = sliceFn('ppCommitPlotTrunk');
  assert.match(fn, /ppQueueTrunkRepublish\(\);/, '保存成功必须排队重发布');
  assert.match(fn, /扬程校核随图面自动刷新/, '保存提示为新合并自足口径');
  assert.ok(fn.indexOf('请生成并同步管网后到在线地图演示') < 0, '旧手动同步话术必须移除');
  const q = sliceFn('ppQueueTrunkRepublish');
  assert.match(q, /},600\);/, '去抖窗口 600ms');
  assert.match(q, /!okPub&&typeof tip==='function'/, '发布失败才提示（成功静默）');
  assert.match(q, /图面自动刷新未完成，请点「生成施工图」同步后再校核扬程/, '降级指引文案');
});

/* ---------- ③ 版本契约 ---------- */
test('③ 版本契约：v1331 沿革条目在案，当前发布号不低于 v1331', () => {
  /* 沿革条目是历史记录，永久保留；VERSION/meta 随每次发布前移，
     按 v1318 口径锁「不低于本改动引入版本」而非锁死具体版本段。 */
  assert.ok(/VERSION 沿革：v1331-trunk-republish-debounce/.test(sw), 'sw.js 沿革必须含 v1331 条目');
  const ver = (/const VERSION = 'v(\d+)-/.exec(sw) || [])[1];
  assert.ok(ver && Number(ver) >= 1331, 'sw.js VERSION 不得低于 v1331，实际 v' + ver);
  const idxMeta = (/name="ry-app-version" content="v(\d+)-/.exec(idxHtml) || [])[1];
  assert.ok(idxMeta && Number(idxMeta) >= 1331, 'index.html meta 不得低于 v1331');
  const terrainMeta = (/name="ry-app-version" content="v(\d+)-/.exec(terrainHtml) || [])[1];
  assert.ok(terrainMeta && Number(terrainMeta) >= 1331, 'terrain meta 不得低于 v1331');
  require('./_verhash_lib.cjs').assertReleaseAtLeast(sw, 1241);
});
