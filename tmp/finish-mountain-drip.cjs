const fs = require('node:fs');
const file = 'terrain/terrain-ui.js';
let s = fs.readFileSync(file, 'utf8');
function section(start,end,text) { const a=s.indexOf(start),b=s.indexOf(end,a); if(a<0||b<0)throw Error(start); s=s.slice(0,a)+text+s.slice(b); }
section('  function mountainRenderZoneParams(force)', '  function mountainSyncGroupInput()', `  function mountainRenderZoneParams(force) {
    var box = $('mtnZoneParamList'); if (!box) return;
    var draft = state.mountain || {}, zones = draft.zones || [], operation = draft.operation || {};
    var sig = JSON.stringify({ zones: zones.map(function (z) { return [z.id, z.name, z.polygon]; }),
      zoneParams: operation.zoneParams, agronomy: operation.agronomy, plotId: draft.boundPlotId });
    if (!force && sig === mountainZoneParamsSig) return;
    if ($('mtnObjectZoneSlot')) $('mtnObjectZoneSlot').innerHTML = '';
    mountainZoneParamsSig = sig;
    if (!zones.length) { box.innerHTML = '<div class="t-hintbox">先划分分区，或切换到直接填写支管末端流量。</div>'; return; }
    box.innerHTML = zones.map(function (z) {
      var own = operation.zoneParams && operation.zoneParams[z.id], legacy = own && own.mode === 'sprinkler';
      /* 没有逐区覆盖时留空，明确继承上方三项，避免把旧默认值冻结成逐区参数。 */
      var p = own && !legacy ? own : {};
      var val = function (v) { return v == null || !Number.isFinite(v) ? '' : String(v); };
      var area = MountainG && MountainG.areaM2(z.polygon);
      return '<div class="t-zone-param-row" data-zp-zone="' + esc(z.id) + '">'
        + '<div class="t-zp-head"><input type="checkbox" data-zp-batch aria-label="勾选批量参数目标 ' + esc(z.name || z.id) + '">'
        + '<button type="button" data-zp-select="' + esc(z.id) + '">' + esc(z.name || z.id) + '</button>'
        + (Number.isFinite(area) ? '<span class="t-zp-area">' + (area / 666.67).toFixed(2) + ' 亩</span>' : '') + '</div>'
        + (legacy ? '<div class="t-hintbox">旧喷灌参数未参与本次滴灌计算；请确认滴灌参数后保存。</div>' : '')
        + '<details><summary>本区滴灌参数（可选覆盖）</summary><div class="t-zp-fields" data-zp-drip>'
        + '<label>滴带距(m)<input type="number" min="0" step="any" data-zp-tape value="' + val(p.tapeSpacingM) + '" placeholder="默认"></label>'
        + '<label>滴头距(m)<input type="number" min="0" step="any" data-zp-emitter value="' + val(p.emitterSpacingM) + '" placeholder="默认"></label>'
        + '<label>滴头流量(L/h)<input type="number" min="0" step="any" data-zp-flow value="' + val(p.emitterFlowLh) + '" placeholder="默认"></label>'
        + '</div></details></div>';
    }).join('');
  }
  function mountainZoneParamsFromUI() {
    var globals = {}, invalidDefault = false;
    [['mtnTapeSpacing','tapeSpacingM'],['mtnEmitterSpacing','emitterSpacingM'],['mtnEmitterFlow','emitterFlowLh']].forEach(function (pair) {
      var input = $(pair[0]), raw = input && input.value.trim();
      if (input && input.validity && input.validity.badInput || raw && (!Number.isFinite(Number(raw)) || Number(raw) <= 0)) invalidDefault = true;
      globals[pair[1]] = raw ? Number(raw) : null;
    });
    if (invalidDefault) return { ok: false, error: '滴灌默认间距与流量须为正数' };
    var out = {}, box = $('mtnZoneParamList');
    if (!box) return { ok: false, error: '分区参数表未就绪' };
    var rows = (typeof root !== 'undefined' && root.querySelectorAll ? root : box).querySelectorAll('[data-zp-zone]');
    for (var i = 0; i < rows.length; i++) {
      var row = rows[i], zoneId = row.getAttribute('data-zp-zone');
      var num = function (sel) {
        var input = row.querySelector(sel), raw = input && input.value.trim();
        if (input && input.validity && input.validity.badInput) return NaN;
        return !raw ? null : Number.isFinite(Number(raw)) && Number(raw) > 0 ? Number(raw) : NaN;
      };
      var tape = num('[data-zp-tape]'), emitter = num('[data-zp-emitter]'), flow = num('[data-zp-flow]');
      if ([tape,emitter,flow].some(Number.isNaN)) return { ok: false, error: '滴灌间距与流量须为正数，填错不能使用全局默认值', zoneId: zoneId };
      if (tape === null && emitter === null && flow === null) continue;
      if (tape === null || emitter === null || flow === null) return { ok: false, error: '滴灌分区三项参数必须填齐（或全部留空用默认值）', zoneId: zoneId };
      out[zoneId] = { mode: 'drip', tapeSpacingM: tape, emitterSpacingM: emitter, emitterFlowLh: flow };
    }
    var zones = state.mountain && state.mountain.zones || [], groups = state.mountain && state.mountain.operation && state.mountain.operation.groups || [];
    var check = MountainF && MountainF.calculate(zones, globals, groups, out);
    if (!check || !check.ok) return { ok: false, error: check && check.error || '流量模块不可用' };
    return { ok: true, agronomy: globals, zoneParams: out, flow: check };
  }
`);
s=s.replace("var ZP_LABEL = { drip: '滴灌', sprinkler: '喷灌' };", "var ZP_LABEL = { drip: '滴灌' };");
const summaryStart=s.indexOf('    var sprinklerRows =');
if(summaryStart>=0){const end=s.indexOf('\n  }',summaryStart);s=s.slice(0,summaryStart)+s.slice(end);}
s=s.replace("    var flow = MountainF && MountainF.calculate(draft.zones || [], op.agronomy, op.groups, op.zoneParams);", "    if ((draft.zones || []).some(function (z) { return op.zoneParams && op.zoneParams[z.id] && op.zoneParams[z.id].mode === 'sprinkler'; })) { box.textContent = '旧喷灌参数待重新确认：请填写滴灌参数并保存后计算'; return; }\n    var flow = MountainF && MountainF.calculate(draft.zones || [], op.agronomy, op.groups, op.zoneParams);");
s=s.replace("areaStep.disabled = !!direct; areaStep.title = direct ? '末端流量模式直接进入画管路，按端点填写流量' : '';", "areaStep.disabled = false; areaStep.title = direct ? '填写支管末端流量' : '填写滴灌参数';");
s=s.replace("['mode','tape','emitter','flow','spacing','headflow','count','layout','pressure','batch']", "['tape','emitter','flow','batch']");
s=s.replace("var attrs=['mode','tape','emitter','flow','spacing','headflow','layout','pressure']", "var attrs=['tape','emitter','flow']");
s=s.replace(/      var sprinkler=row\.querySelector\('\[data-zp-mode\]'\)\.value==='sprinkler';[^\n]*\r?\n/g,'');
s=s.replace(/      row\.querySelector\('\[data-zp-drip\]'\)\.hidden=sprinkler;row\.querySelector\('\[data-zp-sprinkler\]'\)\.hidden=!sprinkler;\r?\n/g,'');
s=s.replace('实际喷头数量和组别保留；请保存并计算分区流量','组别保留；请保存并计算分区流量');
const a=s.indexOf("    var zpList = $('mtnZoneParamList');"),b=s.indexOf("    if ($('mtnZoneParamApply'))",a);
if(a>=0&&b>a)s=s.slice(0,a)+s.slice(b);
s=s.replace("    if (mountainInspect && mountainInspect.dirty) { box.textContent", "    var pending = zonesMode ? mountainPendingInputs.flow || mountainPendingInputs.zones : $('mtnOutletFlowList') && $('mtnOutletFlowList').getAttribute('data-outlet-dirty') === 'true';\n    if (pending || mountainInspect && mountainInspect.dirty) { box.removeAttribute('data-estimate-plan'); box.textContent");
s=s.replace("'sprinkler-count-needs-review':'有分区喷头数量待复核，请先到第②步确认'", "'drip-parameters-required':'旧喷灌参数已停用，请到第②步确认滴灌参数并保存'");
s=s.replace('最大同时供水流量 ', '水泵所需流量（最大同时供水） ').replace('最大需求扬程 ', '水泵所需扬程 ');
s=s.replace('保存支管流量并初估','保存支管流量并计算');
fs.writeFileSync(file,s);
let h=fs.readFileSync('terrain/mountain-head-loss.js','utf8');
const x=h.indexOf("    if (flowMode === 'zones') {", h.indexOf('  function estimate(')), y=h.indexOf('    if (!Array.isArray(net.outletDemands)',x);
if(x<0||y<0)throw Error('zone adapter');
h=h.slice(0,x)+`    var missingPressure = 0, ungrouped = 0;
    if (flowMode === 'zones') {
      var params = draft.operation.zoneParams || {};
      if ((draft.zones || []).some(function (z) { return params[z.id] && params[z.id].mode === 'sprinkler'; }))
        return { ok: false, error: 'drip-parameters-required' };
      /* 两种需求直接复用 Flow.calculate，保留原工况 ID，避免第二次分组。 */
      if (!Array.isArray(net.zoneInlets) || !net.zoneInlets.length) return { ok: false, error: 'inlets-missing' };
      draft.operation.zoneParams = Object.assign({}, params);
      (draft.zones || []).forEach(function (z) {
        var p = Object.assign({}, params[z.id]);
        if (p.requiredInletPressureM == null) { p.requiredInletPressureM = pressure; missingPressure++; }
        draft.operation.zoneParams[z.id] = p;
      });
      assumptions.push('按分区滴灌参数估算流量；分区所需压头已单设的优先，未单设按默认值');
    }
`+h.slice(y);
h=h.replace("    if (!Array.isArray(net.outletDemands) || !net.outletDemands.length)","    if (flowMode === 'outlets' && (!Array.isArray(net.outletDemands) || !net.outletDemands.length))");
h=h.replace('    var missingPressure = 0, ungrouped = 0;\n    net.outletDemands.forEach',"    if (flowMode === 'outlets') net.outletDemands.forEach");
h=h.replace('    var outletNodes = net.outletDemands.map(function (d) {',"    var outletNodes = (flowMode === 'outlets' ? net.outletDemands : net.zoneInlets).map(function (d) {");
fs.writeFileSync('terrain/mountain-head-loss.js',h);
