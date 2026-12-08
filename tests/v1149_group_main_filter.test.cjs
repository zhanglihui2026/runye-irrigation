#!/usr/bin/env node
/* v1149-group-main-filter：组态合并视图主管防线（用户实测「重排回执仍报主管 4/支管 16」——
   组态 ppCollectGroupAllPipes 无条件收 slot.mainPipes，v1138 前旧自动主管与 canonical
   投影回潮的「无主」主管（drawing-design-group-adapter 双向建模 mainPipes 但不建模
   manualMeta）全部进入合并视图显示/统计/发布。防线：只收带手绘注册（manualMeta[pipeId]
   且非 stale）的条目；slot.manualMeta 缺失 ⇒ 该块主管整块不收。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
function read(p){ return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function strip(src){ return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, ''); }

const pe = read('mod/plot-editor.js');

test('① ppCollectGroupAllPipes 主管收集带手绘注册过滤（v1149 防线）', () => {
  assert.ok(pe.includes('[v1149 主管防线（用户实测「重排回执仍报主管 4」）'),
    '防线注释锚点缺失');
  const fn = pe.slice(pe.indexOf('function ppCollectGroupAllPipes'),
    pe.indexOf('function ppCollectGroupAllPipes') + 1800);
  assert.ok(/sMeta=.*manualMeta/.test(fn), '未读取 slot.manualMeta');
  assert.ok(/pipeIds\.main\[mi\]/.test(fn), '未按 pipeIds.main 索引取注册键');
  assert.ok(/if\(mm&&!mm\.stale\)out\.main\.push/.test(fn),
    '主管推送未做 mm&&!mm.stale 过滤');
  /* 支管/滴灌带收集保持无条件（只防线主管） */
  assert.ok(/\(s\.branchPipes\|\|\[\]\)\.forEach/.test(fn) && /\(s\.subBranchPipes\|\|\[\]\)\.forEach/.test(fn),
    '支管/滴灌带收集被误改');
});

test('② 过滤逻辑行为模拟（四类 slot 形态）', () => {
  /* 与实现同构的最小模拟：收集规则=「manualMeta[pipeId] 存在且非 stale 才收」 */
  function collect(slots){
    const out={main:[],branch:[]};
    slots.forEach(s=>{
      const sMeta=(s.manualMeta&&typeof s.manualMeta==='object'&&!Array.isArray(s.manualMeta))?s.manualMeta:null;
      const sMains=(s.mainPipes||[]);
      for(let mi=0;mi<sMains.length;mi++){
        const l=sMains[mi];if(!l||l.length<2)continue;
        const pid=(s.pipeIds&&Array.isArray(s.pipeIds.main))?String(s.pipeIds.main[mi]||''):'';
        const mm=(sMeta&&pid)?sMeta[pid]:null;
        if(mm&&!mm.stale)out.main.push(l);
      }
      (s.branchPipes||[]).forEach(l=>out.branch.push(l));
    });
    return out;
  }
  const line=[[{x:0,y:0},{x:100,y:0}]];   /* mainPipes=折线数组的数组；line 本身=一条折线 */
  const r=collect([
    /* A. 旧存档：自动主管无 meta ⇒ 不收 */
    {mainPipes:line,pipeIds:{main:['m1']},manualMeta:null,branchPipes:line},
    /* B. canonical 投影回潮：有管线 meta 丢 ⇒ 不收 */
    {mainPipes:line,pipeIds:{main:['m1']},manualMeta:{},branchPipes:[]},
    /* C. 真手绘：注册完整 ⇒ 收 */
    {mainPipes:line,pipeIds:{main:['m1']},manualMeta:{m1:{anchors:[null,null],points:[],stale:false}},branchPipes:[]},
    /* D. stale 断链手绘 ⇒ 不收 */
    {mainPipes:line,pipeIds:{main:['m1']},manualMeta:{m1:{stale:true}},branchPipes:[]},
  ]);
  assert.equal(r.main.length, 1, '应只收 1 条真手绘主管，实际 ' + r.main.length);
  assert.equal(r.branch.length, 1, '支管不受防线影响');
});

test('③ 消费点完整性：组态重排与整组切换都走同一防线', () => {
  /* 组态重排：ppAutoGeneratePipes 组态分支 mg=ppCollectGroupAllPipes() */
  const i=pe.indexOf('var mg = ppCollectGroupAllPipes();');
  assert.ok(i>0, '组态重排的 collect 调用丢失');
  /* 逐块→整组：merged=ppCollectGroupAllPipes() */
  assert.match(pe, /var merged=ppCollectGroupAllPipes\(\);/, '整组切换的 collect 调用丢失');
});
