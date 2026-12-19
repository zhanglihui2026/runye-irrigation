/* ============================================================
   tests/doc_sync.test.cjs —— [H08] doc-sync 生成器契约（任务书 §2.5 S1）
   ------------------------------------------------------------
   ① 幂等：同一输入连跑两次 splice，第二次结果与第一次逐字节一致；
   ② 块外不变：splice 前后，标记块之外的内容逐字节相等；
   ③ 缺标记报错不写：缺 BEGIN/END/顺序错时 splice 必须 throw（main 里转 exit 2），
      绝不静默产出部分替换。
   ============================================================ */
const test = require('node:test');
const assert = require('node:assert');
const { splice, syncDocuments } = require('../scripts/doc-sync.cjs');

const BEGIN = '<!-- AUTO-SNAPSHOT:BEGIN -->';
const END = '<!-- AUTO-SNAPSHOT:END -->';

function sampleDoc() {
  return [
    '# 接手须知',
    '',
    '## 0. 一句话现状',
    '叙述内容（人维护，生成器不得动）。',
    '',
    BEGIN,
    '旧快照内容（应被整体替换）',
    END,
    '',
    '## 9. 历史流水账',
    '更多叙述……'
  ].join('\n');
}

test('① 幂等：splice 两次结果逐字节一致', () => {
  const doc = sampleDoc();
  const once = splice(doc, BEGIN, END, '\n新快照 v1\n');
  const twice = splice(once, BEGIN, END, '\n新快照 v1\n');
  assert.equal(twice, once, '同一内容写两次必须产出相同文档');
  /* 换一份新快照再写回，也只应影响块内 */
  const updated = splice(once, BEGIN, END, '\n新快照 v2\n');
  assert.ok(updated.includes('新快照 v2') && !updated.includes('新快照 v1'));
});

test('② 块外不变：标记块之外的叙述逐字节保留', () => {
  const doc = sampleDoc();
  const before = doc.split(BEGIN)[0];
  const after = doc.split(END)[1];
  const out = splice(doc, BEGIN, END, '\n全新生成的表\n');
  assert.equal(out.split(BEGIN)[0], before, 'BEGIN 之前的叙述一字不动');
  assert.equal(out.split(END)[1], after, 'END 之后的叙述一字不动');
  assert.ok(out.includes('## 0. 一句话现状') && out.includes('## 9. 历史流水账'));
  assert.ok(!out.includes('旧快照内容'), '块内旧内容被整体替换');
});

test('③ 缺标记报错不写：throw 而非静默产出', () => {
  assert.throws(() => splice('没有标记的文档', BEGIN, END, 'x'), /缺少标记块/);
  assert.throws(() => splice('只有 END\n' + END, BEGIN, END, 'x'), /缺少标记块/);
  assert.throws(() => splice('BEGIN 在 END 之后 ' + END + ' ... ' + BEGIN, BEGIN, END, 'x'), /缺少标记块/);
});

test('multiple documents are preflighted before any write', () => {
  const writes = [], targets = ['one.md','two.md'].map(file=>({file,begin:BEGIN,end:END,body:'\nnew\n'}));
  const io={readFileSync:p=>p.endsWith('one.md')?sampleDoc():'missing markers',writeFileSync:(...args)=>writes.push(args)};
  assert.throws(()=>syncDocuments(targets,'--write',io),/缺少标记块/);
  assert.equal(writes.length,0);
  io.readFileSync=()=>sampleDoc();
  assert.equal(syncDocuments(targets,'--check',io),2);assert.equal(writes.length,0);
  assert.equal(syncDocuments(targets,'--write',io),2);assert.equal(writes.length,2);
});

test('style budget excludes vendor assets, not first-party PWA styles', t => {
  const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
  const {scan}=require('../scripts/css-budget.cjs');
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'ry-budget-review-'));
  t.after(()=>{assert.ok(path.basename(root).startsWith('ry-budget-review-'));fs.rmSync(root,{recursive:true,force:true});});
  fs.mkdirSync(path.join(root,'pwa/vendor'),{recursive:true});
  fs.writeFileSync(path.join(root,'pwa/pwa.css'),'.install{color:red!important}');
  fs.writeFileSync(path.join(root,'pwa/vendor/library.css'),'.vendor{color:red!important}');
  assert.deepEqual(scan(root),{'pwa/pwa.css':1});
});

/* [2026-12-19 G01] 日期行归一化：快照日期跨天不构成漂移（--write 仍写真实日期）；
   HEAD 行同性质（既有口径）。两行都变化但其余逐字节一致 ⇒ --check 不脏。 */
test('G01 snapshot date rollover is not drift', () => {
  /* 真实 body 契约（renderHandoff/renderStruct）：首尾都带 '\n'——BEGIN 后必须换行
     （否则首行失去行首锚，归一化失效），END 前必须换行（否则尾行与 END 粘连）。 */
  const body = [
    '| HEAD | `abc1234`（快照时点） |',
    '| 快照日期 | 2026-12-18 |',
    '| 导航项 | 9 |',
  ].join('\n');
  const next = [
    '| HEAD | `def5678`（新提交） |',
    '| 快照日期 | 2026-12-19 |',
    '| 导航项 | 9 |',
  ].join('\n');
  const wrap = s => '\n' + s + '\n';
  const doc = '# t\n\n' + BEGIN + wrap(body) + END + '\n';
  const targets = [{ file: 'one.md', begin: BEGIN, end: END, body: wrap(next) }];
  const io = { readFileSync: () => doc, writeFileSync: () => { throw Error('must not write'); } };
  assert.equal(syncDocuments(targets, '--check', io), 0, 'HEAD/日期两行变化不算漂移');
  const drifted = next.replace('| 导航项 | 9 |', '| 导航项 | 10 |');
  const targets2 = [{ file: 'one.md', begin: BEGIN, end: END, body: wrap(drifted) }];
  assert.equal(syncDocuments(targets2, '--check', io), 1, '内容真变化仍是漂移');
});
