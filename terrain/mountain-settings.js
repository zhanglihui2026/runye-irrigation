/* [v1213-task#34] 山地页设置入口（精简版）：管材单价（按管径覆盖层 + 角色单价）与造价假设。
   数据与主页设置弹窗共用 core/economic-settings-store.js（runye_tlEconPrices / runye_tlEconAssum），
   两边改动即时互通；主页默认价目表（TL_PIPE_PRICE_DEF，单一来源 mod/material-table.js）不在本页复制，
   覆盖层留空 = 按主页默认价。档位键集与主页 19 档一致（含 220；hc-core 的 PE_OD_SERIES 是水力 18 档、无 220，
   不能直接拿来当价目键集）。自包含：无外部 DOM 依赖，按钮缺失时静默不绑（探针/测试环境安全）。 */
(function () {
  'use strict';
  var STORE = window.RyEconomicSettingsStore;
  var PRICE_ODS = [50, 63, 75, 90, 110, 125, 140, 160, 180, 200, 220, 225, 250, 280, 315, 355, 400, 450, 500];
  var ROLE_LABEL = { pf: '总管（元/m）', pm: '主管（元/m）', pb: '支管（元/m）' };
  var ASSUM_LABEL = { price: '电价（元/度）', hours: '年运行小时（h）', years: '折旧年限（年）' };

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }

  function buildHtml() {
    var prices = STORE.readPriceOverrides();
    var assum = STORE.readAssumptions();
    var h = '';
    h += '<div class="ms-title">管材单价</div>';
    h += '<div class="ms-note">覆盖层留空 = 按主页默认价目表；与主页「⚙️ 设置」共用同一份数据，两边改动互通。</div>';
    h += '<div class="ms-grid">';
    PRICE_ODS.forEach(function (od) {
      var v = prices[od];
      h += '<label class="ms-cell">Ø' + od + '<input data-ms-price="' + od + '" type="number" min="0" step="0.1" value="' + (v > 0 ? esc(v) : '') + '" placeholder="默认"></label>';
    });
    h += '</div>';
    h += '<div class="ms-title">角色单价 <small>填了则该角色所有管段统一按此价</small></div>';
    h += '<div class="ms-grid ms-grid3">';
    Object.keys(ROLE_LABEL).forEach(function (k) {
      var v = assum[k];
      h += '<label class="ms-cell">' + esc(ROLE_LABEL[k]) + '<input data-ms-role="' + k + '" type="number" min="0" step="0.1" value="' + (v > 0 ? esc(v) : '') + '" placeholder="按管径"></label>';
    });
    h += '</div>';
    h += '<div class="ms-title">造价假设</div>';
    h += '<div class="ms-grid ms-grid3">';
    Object.keys(ASSUM_LABEL).forEach(function (k) {
      var v = assum[k];
      h += '<label class="ms-cell">' + esc(ASSUM_LABEL[k]) + '<input data-ms-assum="' + k + '" type="number" min="0" step="any" value="' + (v > 0 ? esc(v) : '') + '" placeholder="默认"></label>';
    });
    h += '</div>';
    h += '<div class="ms-btnrow"><button type="button" class="ms-btn ms-primary" data-ms-act="save">保存</button>'
      + '<button type="button" class="ms-btn" data-ms-act="reset">恢复默认</button>'
      + '<button type="button" class="ms-btn" data-ms-act="close">关闭</button></div>';
    h += '<div class="ms-note" data-ms-status role="status"></div>';
    return h;
  }

  var mask, panel;
  function ensureDom() {
    if (mask) return;
    mask = document.createElement('div');
    mask.className = 'ms-mask';
    mask.hidden = true;
    mask.innerHTML = '<div class="ms-panel" role="dialog" aria-label="山地设置">'
      + '<div class="ms-head">⚙️ 山地设置 <button type="button" class="ms-x" data-ms-act="close" aria-label="关闭">✕</button></div>'
      + '<div class="ms-body"></div></div>';
    panel = mask.querySelector('.ms-panel');
    document.body.appendChild(mask);
    mask.addEventListener('click', function (ev) {
      var t = ev.target && ev.target.closest ? ev.target.closest('[data-ms-act]') : null;
      if (!t) { if (ev.target === mask) close(); return; }
      var act = t.getAttribute('data-ms-act');
      if (act === 'close') close();
      else if (act === 'save') save();
      else if (act === 'reset') reset();
    });
  }
  function open() {
    ensureDom();
    mask.querySelector('.ms-body').innerHTML = buildHtml();
    mask.hidden = false;
  }
  function close() { if (mask) mask.hidden = true; }
  function status(msg) {
    var box = mask && mask.querySelector('[data-ms-status]');
    if (box) box.textContent = msg;
  }
  function save() {
    if (!mask) return;
    var prices = {};
    Array.prototype.forEach.call(mask.querySelectorAll('[data-ms-price]'), function (inp) {
      var v = num(inp.value);
      if (v > 0) prices[inp.getAttribute('data-ms-price')] = v;
    });
    var patch = {};
    Array.prototype.forEach.call(mask.querySelectorAll('[data-ms-role],[data-ms-assum]'), function (inp) {
      var key = inp.getAttribute('data-ms-role') || inp.getAttribute('data-ms-assum');
      patch[key] = num(inp.value);
    });
    STORE.writePriceOverrides(prices);
    STORE.patchAssumptions(patch);
    status('已保存（与主页设置互通）');
  }
  function reset() {
    if (!mask) return;
    STORE.clearPriceOverrides();
    STORE.patchAssumptions({ pf: 0, pm: 0, pb: 0, price: 0, hours: 0, years: 0 });
    mask.querySelector('.ms-body').innerHTML = buildHtml();
    status('已恢复默认（覆盖层清空，按主页默认价目表）');
  }

  window.RyMountainSettings = { open: open, close: close, buildHtml: buildHtml, PRICE_ODS: PRICE_ODS };

  function bindButton() {
    var btn = document.getElementById('mtnSettingsBtn');
    if (btn && !btn.__msBound) { btn.__msBound = true; btn.addEventListener('click', open); }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindButton);
  else bindButton();
})();
