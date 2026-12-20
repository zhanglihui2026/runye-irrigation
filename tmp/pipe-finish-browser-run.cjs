const fs = require('node:fs');
const path = require('node:path');
let probe = fs.readFileSync(path.join(__dirname, 'mountain-fixes-browser.cjs'), 'utf8');
// Isolate the production drawing DOM/CSS and engine from optional navigation/cloud plugins.
// This is a drawing integration harness, not full-page acceptance.
probe = probe.replace('res.end(bytes);', `
      if (file.endsWith(path.join('terrain','index.html'))) bytes = Buffer.from(bytes.toString('utf8').replace(/<script[^>]*src="[^"\\n]*(?:runye-nav|cloud-sync|runye-member-ui|core\\/bootstrap)\\.js[^"\\n]*"[^>]*><\\/script>/g, ''));
      res.end(bytes);`);
const begin = probe.indexOf('    const result = await evaluate(');
const end = probe.indexOf('\n  } finally', begin);
if (begin < 0 || end < 0) throw Error('probe anchors missing');
probe = probe.slice(0, begin) + `
    await evaluate(
      '(' + function () {
        const s = RyTerrainUI.state;
        s.plots = [{id:'finish-plot',name:'finish test',poly:[{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}]}];
        s.mountain.site={id:'site',boundary:{outer:[[0,0],[100,0],[100,100],[0,100]],holes:[]},features:[]};
        s.mountain.network={nodes:[],segments:[],zoneInlets:[]};
        s.mountain.zones=[]; RyTerrainUI.refresh(); return true;
      }.toString() + ')()');
    const click = async (x,y) => {
      await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',buttons:1,clickCount:1});
      await send('Input.dispatchMouseEvent',{type:'mouseReleased',x,y,button:'left',buttons:0,clickCount:1});
    };
    const center = async id => evaluate('(() => {const r=document.getElementById('+JSON.stringify(id)+').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
    for (const [kind,id] of [['trunk','mtnTrunkMode'],['main','mtnMainMode'],['branch','mtnBranchMode']]) {
      const b=await center(id); await click(b.x,b.y);
      const before=await evaluate('(() => {const b=document.getElementById("mtnDrawFinish");const r=b.getBoundingClientRect();return {visible:!document.getElementById("mtnDrawActions").hidden && r.height>0,disabled:b.disabled}})()');
      assert.equal(before.visible,true);assert.equal(before.disabled,true);
      const points=await evaluate('(() => {const s=document.querySelector("#tCanvas"); const m=s.getScreenCTM();return [[20,30],[70,30]].map(([x,y])=>{const p=new DOMPoint(x,100-y).matrixTransform(m);return {x:p.x,y:p.y}})})()');
      await click(points[0].x,points[0].y);await click(points[1].x,points[1].y);
      assert.equal(await evaluate('document.getElementById("mtnDrawFinish").disabled'),false);
      const f=await center('mtnDrawFinish');await click(f.x,f.y);
      assert.equal(await evaluate('RyTerrainUI.state.mountain.network.segments.some(s=>s.kind==='+JSON.stringify(kind)+')'),true);
      console.log('PASS '+kind+' visible finish button and real mouse save');
    }
    console.log('PIPE FINISH BROWSER PASS');
` + probe.slice(end);
const out = path.join(__dirname, 'pipe-finish-browser-generated.cjs');
fs.writeFileSync(out, probe);
require(out);
