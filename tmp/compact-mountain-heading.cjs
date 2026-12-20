const fs=require('node:fs');const p='terrain/index.html';let s=fs.readFileSync(p,'utf8');
const start=s.indexOf('  <!-- [v1203-nav-steps]'),end=s.indexOf('  <aside class="t-side">',start);
if(start<0||end<0)throw Error('heading anchors');
s=s.slice(0,start)+'  <aside class="t-side">\n    <div class="t-btnrow" aria-label="第⑤步 山地">\n      <strong>山地规划</strong>\n      <button class="t-btn ghost" type="button" id="mtnParkBtn" title="园区管理">园区</button>\n      <button class="t-btn ghost" type="button" id="mtnSettingsBtn" title="管材单价与造价设置">设置</button>\n    </div>'+s.slice(end+'  <aside class="t-side">'.length);
fs.writeFileSync(p,s);
