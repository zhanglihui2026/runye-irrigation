#!/usr/bin/env node
/* v1150-main-sanitize：存档/块应用入口洗旧自动主管（用户「一直没改对」收口）。
   v1138 退役自动主管只落到「生成不产+消费过滤」，存档加载（ppSetState）/块应用
   （ppApplySlot）/组态 canonical 投影仍把旧自动主管原样载入 ppState——画面蓝线、
   重排回执「主管 4」、材料水力残留的入口。修复=入口统一洗（无 manualMeta 注册即丢），
   加「清空主管」维护按钮（#ppClearAllMains → window.ppClearAllMainsNow）。 */
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs'), path = require('path');
const ROOT = path.resolve(__dirname, '..');
function read(p){ return fs.readFileSync(path.join(ROOT, p), 'utf8'); }

const pe = read('mod/plot-editor.js');
const html = read('index.html');

test('① ppSanitizeLegacyMains 定义与幂等守卫', () => {
  assert.ok(pe.includes('[v1150 存档入口洗主管（用户「一直没改对」收口）'), '注释锚点缺失');
  const i = pe.indexOf('function ppSanitizeLegacyMains');
  assert.ok(i > 0, '函数未定义');
  const body = pe.slice(i, i + 1400);
  assert.ok(/if\(keep\.length===mains\.length\)return 0;/.test(body), '幂等守卫缺失（全合规必须 return 0）');
  assert.ok(/if\(!mm\)continue;/.test(body), '无注册条目未丢弃');
  assert.ok(/ppState\.hiddenPipes\.main=\{\};/.test(body), '主管遮蔽键未清空');
  assert.ok(/ppMainPipeIdAt\(k\)/.test(body), 'meta 未按新 id 重挂');
});

test('② 两处入口都接洗（存档载入 + 块应用）', () => {
  assert.ok(pe.includes('[v1150] 存档入口洗旧自动主管'), 'ppSetState 接入锚点缺失');
  assert.ok(pe.includes('[v1150] 块/存档应用入口洗旧自动主管'), 'ppApplySlot 接入锚点缺失');
  /* 顺序：洗必须晚于 ppEnsurePipeIds/ppNormalizeHiddenPipes（依赖 pipeIds 对齐） */
  const setStateIdx = pe.indexOf('ppNormalizeHiddenPipes();');
  const sanIdx = pe.indexOf('try{ ppSanitizeLegacyMains(); }catch(eSan0)');
  assert.ok(setStateIdx > 0 && sanIdx > setStateIdx, '洗调用必须晚于 ppNormalizeHiddenPipes');
});

test('③ 「清空主管」维护按钮：HTML + 绑定判空 + 暴露入口', () => {
  assert.ok(html.includes('id="ppClearAllMains"'), 'index.html 缺 #ppClearAllMains 按钮');
  assert.match(pe, /var btnClear=document\.getElementById\('ppClearAllMains'\);\s*\n\s*if\(!btnClear\)return;/, '绑定缺判空（v804 同款坑）');
  assert.ok(pe.includes('window.ppClearAllMainsNow=function()'), '清空入口未暴露');
  assert.ok(/ppPushHistory\(\);/.test(pe.slice(pe.indexOf("getElementById('ppClearAllMains')"), pe.indexOf("getElementById('ppClearAllMains')") + 700)),
    '清空按钮未接撤销（ppPushHistory）');
});

test('④ 行为模拟：清洗规则四场景', () => {
  function sanitize(state){
    const mains=state.mainPipes||[];
    if(!mains.length)return {n:0,state};
    const meta=state.manualMeta||{}, ids=(state.pipeIds&&state.pipeIds.main)||[];
    const keep=[],keepMeta=[];
    for(let i=0;i<mains.length;i++){
      const l=mains[i];if(!l||!l.length)continue;
      const id=String(ids[i]||''),mm=id?meta[id]:null;
      if(!mm)continue;
      keep.push(l);keepMeta.push(mm);
    }
    if(keep.length===mains.length)return {n:0,state};
    const nCleared=mains.length-keep.length;
    const next=Object.assign({},state,{mainPipes:keep});
    const pids=state.pipeIds||{main:[],branch:[],subbranch:[]};
    let nid=1;
    next.pipeIds={main:keep.map(()=>'m'+(nid++)),branch:pids.branch||[],subbranch:pids.subbranch||[]};
    next.manualMeta={};
    keep.forEach((l,k)=>{ if(keepMeta[k])next.manualMeta[next.pipeIds.main[k]]=keepMeta[k]; });
    next.hiddenPipes=Object.assign({},state.hiddenPipes,{main:{}});
    next.couplerNodes=(state.couplerNodes||[]).filter(nd=>!/^m[1-9][0-9]*$/.test(String((nd&&nd.pipeKey)||'')));
    return {n:nCleared,state:next};
  }
  const L=[[{x:0,y:0},{x:1,y:1}]];
  /* 场景1：3 旧 + 1 手绘（m2 注册）⇒ 清 3 留 1，meta 重挂 m1，m* 节点清、b* 节点留 */
  let r=sanitize({mainPipes:[L,L,L,L],pipeIds:{main:['m1','m2','m3','m4'],branch:[],subbranch:[]},
    manualMeta:{m2:{stale:false}},hiddenPipes:{main:{m1:true},branch:{},subbranch:{}},
    couplerNodes:[{pipeKey:'m1',s:5},{pipeKey:'b1',s:3}]});
  assert.equal(r.n,3,'应清 3 条');
  assert.equal(r.state.mainPipes.length,1,'应留 1 条');
  assert.deepEqual(Object.keys(r.state.manualMeta),['m1'],'meta 应按新 id 重挂');
  assert.deepEqual(r.state.hiddenPipes.main,{},'主管遮蔽键应清空');
  assert.equal(r.state.couplerNodes.length,1,'只清主管节点');
  /* 场景2：全手绘 ⇒ 幂等 0 */
  assert.equal(sanitize({mainPipes:[L],pipeIds:{main:['m1'],branch:[],subbranch:[]},manualMeta:{m1:{}},hiddenPipes:{main:{}},couplerNodes:[]}).n,0);
  /* 场景3：空 ⇒ 0 */
  assert.equal(sanitize({mainPipes:[],pipeIds:{main:[]},manualMeta:{}}).n,0);
  /* 场景4：pipeIds 缺失（旧存档无 pipeIds）⇒ 全部视为无注册，清净 */
  assert.equal(sanitize({mainPipes:[L,L],pipeIds:null,manualMeta:{},hiddenPipes:{},couplerNodes:[]}).n,2);
});
