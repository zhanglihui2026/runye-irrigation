'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const drawing = require('../terrain/mountain-drawing.js');

function fixture() {
  const zones = [];
  for (let row = 0; row < 2; row++) for (let col = 0; col < 4; col++) {
    const n = row * 4 + col + 1, x = col * 50, y = row * 50, mid = x + 25;
    const bend = col % 2 ? -4 : 5;
    const bottomBend = row === 0 ? 0 : bend, topBend = row === 0 ? bend : 0;
    zones.push({ id: `z${n}`, name: `${n}区`, polygon: { outer: [
      [x,y],[mid,y+bottomBend],[x+50,y],[x+50,y+50],[mid,y+50+topBend],[x,y+50]
    ], holes: n === 1 ? [[[5,5],[15,5],[15,15],[5,15]]] : [] },
      targetAreaM2: 2500, locked: false, valveId: `v${n}`, status: 'draft' });
  }
  const nodes = [{ id:'source', point:[-30,50], kind:'source', deviceId:'reservoir' },
    { id:'west', point:[0,50], kind:'junction' }, { id:'north', point:[0,75], kind:'junction' },
    { id:'east', point:[200,75], kind:'junction' }];
  const devices = [{ id:'reservoir', kind:'reservoir', nodeId:'source', properties:{} }];
  const segments = [
    { id:'trunk', kind:'trunk', fromNodeId:'source', toNodeId:'west', vertices:[[-30,50],[0,50]] },
    { id:'main', kind:'main', fromNodeId:'north', toNodeId:'east', vertices:[[0,75],[200,75]] }
  ];
  for (let i = 1; i <= 8; i++) {
    const p = [((i-1)%4)*50+25, i<=4?25:75];
    nodes.push({ id:`n${i}`, point:p, kind:'valve', deviceId:`v${i}` });
    devices.push({ id:`v${i}`, kind:'valve', nodeId:`n${i}`, properties:{} });
  }
  segments.push({ id:'branch', kind:'branch', fromNodeId:'north', toNodeId:'n5', vertices:[[0,75],[25,75]] });
  return {
    schema:'runye-mountain-plan', version:'0.1', projectId:'drawing-project', plotId:'drawing-plot', revision:7,
    status:'draft', frame:{ id:'frame', units:'m', sourceCrs:'EPSG:4525', localToSource:[1,0,0,1,37000000,2100000], engineeringEligible:true },
    basemap:{ kind:'calibrated-image', sourceId:'mountain-photo', crs:'EPSG:4525', calibration:{ status:'calibrated', rmsMeters:0, maxMeters:0 } },
    site:{ boundary:{ outer:[[0,0],[200,0],[200,100],[0,100]], holes:[] }, features:[
      { id:'road', kind:'road', source:'manual', locked:false, geometry:{ type:'polyline', vertices:[[0,50],[200,50]] } },
      { id:'pond', kind:'water', source:'manual', locked:false, geometry:{ type:'polygon', outer:[[5,5],[15,5],[15,15],[5,15]], holes:[] } }
    ] }, zones, devices,
    network:{ nodes, segments, zoneInlets:[{ zoneId:'z5', valveDeviceId:'v5', segmentId:'branch' }] },
    operation:{ groups:[{ id:'g1', name:'上部区域', zoneIds:['z5','z6','z7','z8'] },
      { id:'g2', name:'下部区域', zoneIds:['z1','z2','z3','z4'] }], agronomy:null, designLimits:null },
    drawing:{ annotations:[], visibleLayers:[] }
  };
}
function hydraulics() {
  const zones=fixture().zones;
  const area=ring=>Math.abs(ring.reduce((sum,p,i)=>{
    const q=ring[(i+1)%ring.length]; return sum+p[0]*q[1]-q[0]*p[1];
  },0))/2;
  return { schema:'runye-mountain-hydraulics', version:'0.1', designRevision:7,
    status:'hydraulics-verified', errors:[], zoneRows:zones.map((z,i)=>{
      const areaM2=area(z.polygon.outer)-z.polygon.holes.reduce((sum,h)=>sum+area(h),0);
      return {groupId:i<4?'g2':'g1',zoneId:z.id,areaM2,flowM3h:areaM2*0.0004};
    }), segmentRows:[
      { groupId:'g1', segmentId:'trunk', flowM3h:12, suggestedOuterDiameterMm:160, appliedOuterDiameterMm:160 },
      { groupId:'g1', segmentId:'main', flowM3h:3, suggestedOuterDiameterMm:110, appliedOuterDiameterMm:110 },
      { groupId:'g1', segmentId:'branch', flowM3h:3, suggestedOuterDiameterMm:63, appliedOuterDiameterMm:63 }
    ] };
}

test('A4/A3/A1 layouts contain the eight-zone drawing and preserve the plan', () => {
  const plan=fixture(), before=JSON.stringify(plan);
  for (const paper of ['A4','A3','A1']) {
    const out=drawing.build(plan, null, {paper});
    assert.equal(out.ok,true,JSON.stringify(out.errors));
    assert.equal(out.page.paper,paper);
    if (paper === 'A4') assert.deepEqual([out.page.widthMm,out.page.heightMm],[297,210]);
    assert.equal(out.layers.find(x=>x.id==='ZONE').entities.length,8);
    assert.ok(out.layers.find(x=>x.id==='ZONE').entities.every(e=>e.points.length===6));
    assert.equal(out.layers.find(x=>x.id==='ZONE').entities[0].holes.length,1);
    assert.equal(out.layers.find(x=>x.id==='ROAD').entities.length,1);
    assert.equal(out.layers.find(x=>x.id==='WATER').entities.length,1);
    assert.equal(out.layers.find(x=>x.id==='PIPE_TRUNK').entities.length,1);
    assert.equal(out.layers.find(x=>x.id==='DEVICE').entities.length,9);
    assert.equal(out.labels.filter(x=>x.targetId.startsWith('z')).length,8);
    assert.match(drawing.renderSvg(out),/<svg/);
    assert.match(drawing.printHtml(out),new RegExp(`size:${out.page.widthMm}mm ${out.page.heightMm}mm`));
  }
  assert.equal(JSON.stringify(plan),before);
});

test('annotations and layer toggles change presentation without deleting entities', () => {
  const plan=fixture();
  plan.drawing.annotations=[{id:'ann-z1',targetId:'z1',offsetMeters:[3,4],angleDeg:12,visible:true}];
  plan.drawing.visibleLayers=['SITE','ZONE'];
  const out=drawing.build(plan);
  assert.equal(out.ok,true);
  assert.equal(out.labels.find(x=>x.targetId==='z1').angleDeg,12);
  assert.equal(out.layers.find(x=>x.id==='ROAD').visible,false);
  assert.equal(out.layers.find(x=>x.id==='ROAD').entities.length,1);
  assert.match(drawing.renderSvg(out),/id="layer-ROAD"[^>]*display="none"/);
  assert.match(drawing.renderSvg(out),/id="drawing-labels" display="none"/);
  assert.doesNotMatch(drawing.dxf(out,plan),/\n0\nTEXT\n/);
});

test('unverified or stale hydraulics never supplies a suggested diameter', () => {
  const plan=fixture();
  for (const hyd of [null,{...hydraulics(),designRevision:6}]) {
    const out=drawing.build(plan,hyd);
    assert.equal(out.status,'schematic-unverified');
    assert.match(out.labels.find(x=>x.targetId==='trunk').text,/未校核/);
    assert.doesNotMatch(out.labels.find(x=>x.targetId==='trunk').text,/160/);
    assert.doesNotMatch(out.labels.find(x=>x.targetId==='z1').text,/ Q/);
  }
  const verified=drawing.build(plan,hydraulics());
  assert.equal(verified.status,'engineering-network');
  assert.match(verified.labels.find(x=>x.targetId==='trunk').text,/160/);
  assert.match(verified.labels.find(x=>x.targetId==='trunk').text,/Q12 建Φ160/);
  assert.match(verified.labels.find(x=>x.targetId==='z1').text,/ Q1\.01/);
  assert.ok(verified.labels.some(x=>x.targetId==='branch'));
});

test('DXF uses source XY metres and independent model layers', () => {
  const plan=fixture(), out=drawing.build(plan);
  const dxf=drawing.dxf(out,plan);
  assert.match(dxf,/\$INSUNITS\n70\n6/);
  assert.match(dxf,/LWPOLYLINE/);
  assert.match(dxf,/\n8\nROAD\n/);
  assert.match(dxf,/\n8\nPIPE_TRUNK\n/);
  assert.match(dxf,/\n10\n37000000\n20\n2100000\n/);
  assert.match(dxf,/\\U\+533A/);
  assert.equal(drawing.dxf(out,{...plan,revision:8}),null);
});

test('basemap needs an explicit matching reference; DXF records non-embedding', () => {
  const plan=fixture();
  assert.ok(drawing.build(plan).warnings.some(x=>x.code==='basemap-asset-missing'));
  const out=drawing.build(plan,null,{basemapAsset:{sourceId:'mountain-photo',href:'./orthophoto.png',boundsLocalM:[0,0,200,100]}});
  assert.equal(out.assetManifest[0].dxf,'not-embedded');
  assert.match(drawing.renderSvg(out),/<image /);
  assert.doesNotMatch(drawing.dxf(out,plan),/orthophoto\.png/);
});

test('scale that would crop the site and inverted raster bounds fail closed', () => {
  const plan=fixture();
  const cropped=drawing.build(plan,null,{scaleDenominator:200});
  assert.equal(cropped.ok,false);
  assert.equal(cropped.errors[0].code,'scale-too-small');
  const inverted=drawing.build(plan,null,{basemapAsset:{sourceId:'mountain-photo',href:'./photo.png',boundsLocalM:[200,100,0,0]}});
  assert.equal(inverted.layers.find(x=>x.id==='BASEMAP').entities.length,0);
  assert.ok(inverted.warnings.some(x=>x.code==='basemap-asset-missing'));
});
