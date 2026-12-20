const fs=require('node:fs');
function replaceDetails(s,id,replacement){
  const hit=s.indexOf('id="'+id+'"');if(hit<0)throw Error('missing '+id);
  const a=s.lastIndexOf('<details',hit);const re=/<\/?details\b[^>]*>/g;re.lastIndex=a;let depth=0,m;
  while((m=re.exec(s))){depth+=m[0].startsWith('</')?-1:1;if(depth===0)return s.slice(0,a)+replacement+s.slice(re.lastIndex);}
  throw Error('unclosed '+id);
}
let html=fs.readFileSync('terrain/index.html','utf8');
html=replaceDetails(html,'spCard','');
html=replaceDetails(html,'mtnZoneParamsCard',`<details class="t-card t-fold" id="mtnZoneParamsCard" data-mtn-step="2" open>
      <summary>滴灌参数 <small>按分区面积计算流量</small></summary>
      <div class="t-cardbody">
        <div class="t-sprow"><label for="mtnTapeSpacing">滴带距</label><input id="mtnTapeSpacing" type="number" min="0" step="any" placeholder="必填"><span>m</span></div>
        <div class="t-sprow"><label for="mtnEmitterSpacing">滴头距</label><input id="mtnEmitterSpacing" type="number" min="0" step="any" placeholder="必填"><span>m</span></div>
        <div class="t-sprow"><label for="mtnEmitterFlow">滴头流量</label><input id="mtnEmitterFlow" type="number" min="0" step="any" placeholder="必填"><span>L/h</span></div>
        <div class="t-hintbox">这三项默认用于所有分区；个别分区不同时，再展开本区设置。分区流量由面积自动计算。</div>
        <div id="mtnZoneParamList"></div>
        <div class="t-btnrow"><button class="t-btn ghost" id="mtnBatchAll" type="button">全选／取消</button><button class="t-btn ghost" id="mtnBatchApply" type="button">复制所选区参数到勾选区</button></div>
        <details><summary>轮灌组（可选）</summary>
          <div class="t-sprow"><label for="mtnGroupId">所选分区组别</label><input id="mtnGroupId" type="text" maxlength="24" placeholder="留空=单区"></div>
          <button class="t-btn ghost" id="mtnGroupApply" type="button">设置组别</button>
        </details>
        <button class="t-btn" id="mtnZoneParamApply" type="button">保存并计算分区流量</button>
        <div id="mtnZoneParamSummary" aria-live="polite">分区流量待计算</div><div id="mtnFlowSummary" aria-live="polite"></div>
        <button class="t-btn ghost" id="mtnGoPipes" type="button">下一步：连接管网</button>
      </div>
    </details>`);
html=replaceDetails(html,'mtnDesignCard',`<details class="t-card t-fold" id="mtnCalculationCard" data-mtn-step="4" open>
      <summary>管网计算 <small>两种流量来源，共用同一计算</small></summary>
      <div class="t-cardbody">
        <details><summary>可选：末端压力与高差</summary>
          <div class="t-sprow"><label for="mtnEstimatePressure">默认末端压头</label><input id="mtnEstimatePressure" type="number" min="0" step="any" placeholder="未填按0"><span>m</span></div>
          <div class="t-sprow"><label for="mtnEstimateRise">未测末端高差</label><input id="mtnEstimateRise" type="number" step="any" placeholder="未填按平地0"><span>m</span></div>
        </details>
        <button class="t-btn" id="mtnCalculateNetwork" type="button">计算管径、水损、流量和扬程</button>
        <div id="mtnEstimateSummary" role="status">先保存分区滴灌流量，或填写支管末端流量，再连接水源和管网进行计算。</div>
      </div>
    </details>`);
// Remove the former quick-estimate assumptions/result duplication from step 3.
html=html.replace(/        <details><summary>可选：补充压力和高差<\/summary>[\s\S]*?<\/details>\r?\n/,'');
html=html.replace(/        <div id="mtnEstimateSummary" role="status">填写支管流量[\s\S]*?<\/div>\r?\n/,'');
html=html.replace('灌溉参数</button>','滴灌参数</button>').replace('画管路</button>','连接管网</button>').replace('水力计算</button>','计算结果</button>');
html=html.replace('按分区灌溉参数','按分区滴灌参数').replace('喷灌估算（独立）','');
html=html.replace(/    <div class="t-sp-legend" id="spLegend" hidden><\/div>\r?\n/,'');
fs.writeFileSync('terrain/index.html',html);
let ui=fs.readFileSync('terrain/terrain-ui.js','utf8');
const a=ui.indexOf('  /* ---------------- 山地喷灌设计 · 参数区');
const b=ui.indexOf('  /* ---------------- 接住在线地图',a);
if(a<0||b<a)throw Error('legacy sprinkler boundary');
ui=ui.slice(0,a)+ui.slice(b);
const c=ui.indexOf('    /* 喷灌布置叠加（v289）');
const d=ui.indexOf('    /* 山地规划分区是独立草稿层',c);
if(c<0||d<c)throw Error('overlay boundary');
ui=ui.slice(0,c)+ui.slice(d);
ui=ui.replace(/    var spLg = \$\('spLegend'\);[^\n]*\n/,'').replace(/    if \(spDemoTimer\) applySpDemo\(\);[^\n]*\n/,'');
ui=ui.replace('    bindSprinkler();','    // Legacy standalone sprinkler workflow is retired from this page.');
fs.writeFileSync('terrain/terrain-ui.js',ui);
