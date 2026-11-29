'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('v1107 水力参数签名进入发布快照，并在动画播放前复核', () => {
  const inline = read('mod/inline-09.js');
  const demo = read('mod/map-flow-demo.js');

  assert.match(inline, /function tlHydraulicInputSignature\(\)/, '缺少水力输入签名函数');
  assert.match(inline, /window\.tlHydraulicInputSignature\s*=\s*tlHydraulicInputSignature/, '签名函数未暴露到 window');
  assert.match(inline, /hydraulicSignature:\(typeof tlHydraulicInputSignature==='function'\?tlHydraulicInputSignature\(\):null\)/, '发布快照未冻结水力签名');
  assert.match(inline, /srcDist: num\('planSrcDist'/, '水源距离未纳入水力签名');
  assert.doesNotMatch(inline, /hydraulicSignature[^\n]*tlMapTrunkLen/, '地图手绘总管不应进入设计参数签名');

  assert.match(demo, /if\(!network\.hydraulicSignature\)/, '旧快照缺少水力签名时未拦截');
  assert.match(demo, /window\.tlHydraulicInputSignature\(\)/, '动画未复核当前水力参数');
  assert.match(demo, /灌溉参数已变化/, '缺少参数变化的明确提示');
});

test('v1107 总管材料统一走 frontLenUsed，且写回单一总管桶', () => {
  const inline = read('mod/inline-09.js');
  assert.match(inline, /matFrontLen=rrMat\.frontLenUsed/, '总管材料未回落到水力唯一收口');
  assert.match(inline, /pipeBuckets\.front=\[\{od:specFrontOd,len:matFrontLen\}\]/, 'frontLenUsed 未写回材料桶，pipeMaterialRows 会按空桶算成 0');
  assert.doesNotMatch(inline, /pipeBuckets\.front\.push\(srcBucket\)/, '旧的 planSrcDist 单桶写法仍存在');
  assert.doesNotMatch(inline, /if\(pipeBuckets\)pipeBuckets\.front=\[\]/, '清空总管桶会让材料量归零');
});

test('v1107 滴灌带接头与滴灌带长度同源', () => {
  const inline = read('mod/inline-09.js');
  assert.match(inline, /matTapeJointN=Math\.ceil\(\(matTapeLen\/tapePieceLen\)\*1\.05\)/, '接头未按实测总长折算');
  assert.match(inline, /data-key="tapeJoint" data-qty="\$\{matTapeJointN\}"/, '材料行未使用同源接头数量');
  assert.doesNotMatch(inline, /data-qty="\$\{Math\.ceil\(r\.totalTapes \* 1\.05\)\}"/, '旧的理论条数接头写法仍存在');
});

test('v1107 BOM 导出与页面材料表同余量、同行项', () => {
  const bom = read('core/data-service.js');
  assert.match(bom, /b\.len \|\| 0\) \* 1\.1 \* 10/, '管材未加 10% 余量');
  assert.match(bom, /area \/ spacing\) \* 1\.1/, '滴灌带未加 10% 余量');
  assert.match(bom, /type: 'tapeJoint'/, 'BOM 缺少滴灌带接头行');
  assert.match(bom, /audit\.nodeFittingBuckets/, 'BOM 缺少节点配件行');
  assert.match(bom, /audit\.nodeLinkBuckets/, 'BOM 缺少节点连线行');
});

test('v1107 节点配件与节点连线辅助函数产出可复用的材料行', () => {
  globalThis.tlIsPipeHidden = () => false;
  globalThis.RyTlAutoEdits = { effPts: () => [{ x: 0, y: 0 }, { x: 100, y: 0 }] };
  globalThis.RyTlNodes = {
    list: () => [{ pid: 'main-0', atM: 10, fittings: { valve: 1 } }],
    linkStats: () => [{ pidA: 'main-0', pidB: 'main-0', atA: 0, atB: 20, len: 15, od: 110 }]
  };
  delete require.cache[require.resolve('../runye-material-audit.js')];
  require('../runye-material-audit.js');
  const audit = globalThis.RyMaterialAudit;
  assert.equal(typeof audit.nodeFittingBuckets, 'function');
  assert.equal(typeof audit.nodeLinkBuckets, 'function');

  const r = { frontPipe: { od: 200 }, mainPipe: { od: 110 }, branchPipe: { od: 63 } };
  const d = { mainPipes: [[{ x: 0, y: 0 }, { x: 100, y: 0 }]], branchPipes: [], valves: [] };
  globalThis.tlDiagramData = d;
  const fits = audit.nodeFittingBuckets(d, r, null);
  assert.equal(fits.length, 1);
  assert.equal(fits[0].type, 'nodeFit-valve');
  assert.equal(fits[0].qty, 1);

  const links = audit.nodeLinkBuckets();
  assert.equal(links.length, 1);
  assert.equal(links[0].type, 'nodeLink-110');
  assert.equal(links[0].qty, 16.5);
});
