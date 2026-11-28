'use strict';

const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

class Element {
  constructor(tag) {
    this.tagName = tag;
    this.children = [];
    this.attributes = Object.create(null);
    this.listeners = Object.create(null);
    this.parentNode = null;
    this.className = '';
    this.textContent = '';
    this.classes = new Set();
    this.classList = {
      toggle: (name, on) => on ? this.classes.add(name) : this.classes.delete(name),
      add: name => this.classes.add(name),
      remove: name => this.classes.delete(name)
    };
  }
  setAttribute(k, v) { this.attributes[k] = String(v); }
  removeAttribute(k) { delete this.attributes[k]; }
  getAttribute(k) { return this.attributes[k] || null; }
  addEventListener(k, fn) { this.listeners[k] = fn; }
  appendChild(el) { el.parentNode = this; this.children.push(el); return el; }
  insertBefore(el, before) {
    const i = this.children.indexOf(before);
    if (i < 0) return this.appendChild(el);
    el.parentNode = this; this.children.splice(i, 0, el); return el;
  }
  removeChild(el) {
    const i = this.children.indexOf(el);
    if (i >= 0) this.children.splice(i, 1);
    el.parentNode = null; return el;
  }
  contains(el) { return this.children.includes(el); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  querySelectorAll(selector) {
    const out = [];
    const match = el => {
      if (selector === '[data-ry-fnnav]') return el.attributes['data-ry-fnnav'] != null;
      const m = selector.match(/^\[data-ry-plugin-nav="([^"]+)"\]$/);
      return !!m && el.attributes['data-ry-plugin-nav'] === m[1];
    };
    const walk = el => el.children.forEach(child => { if (match(child)) out.push(child); walk(child); });
    walk(this);
    return out;
  }
}

const nav = new Element('nav');
nav.setAttribute('data-ry-fnnav', '1');
const document = {
  body: new Element('body'),
  createElement: tag => new Element(tag),
  querySelectorAll: selector => selector === '[data-ry-fnnav]' ? [nav] : nav.querySelectorAll(selector),
  getElementById: () => null
};
const source = fs.readFileSync(path.join(__dirname, '..', 'core', 'ui-shell.js'), 'utf8')
  .replace('export function createUiShell', 'function createUiShell') + '\nglobalThis.createUiShell = createUiShell;';
const context = { document, Node: {}, setTimeout: () => 0, console };
vm.createContext(context);
vm.runInContext(source, context);

/* [2026-11-28] 会员取消：即使插件仍传 pending/gate/onLocked，core 也不得再进入锁/等待态。 */
let state = 'pending', opened = 0, locked = 0;
const shell = context.createUiShell();
shell.registerNav({
  id: 'test-feature', label: '测试功能',
  pending: () => state === 'pending',
  gate: () => state !== 'denied',
  onClick: () => { opened++; },
  onLocked: () => { locked++; }
});
const button = nav.querySelector('[data-ry-plugin-nav="test-feature"]');
assert.ok(button);
assert.equal(button.textContent, '测试功能');
assert.equal(button.getAttribute('aria-disabled'), null);
assert.equal(button.getAttribute('data-ry-pending'), null);
button.listeners.click({ preventDefault() {} });
assert.equal(opened, 1, 'member-free navigation must run onClick immediately');
assert.equal(locked, 0, 'member-free navigation must not call onLocked');

state = 'allowed'; shell.refreshNavs();
assert.equal(button.textContent, '测试功能');
assert.equal(button.getAttribute('aria-disabled'), null);
button.listeners.click({ preventDefault() {} });
assert.equal(opened, 2, 'allowed action should run');

state = 'denied'; shell.refreshNavs();
assert.equal(button.textContent, '测试功能');
button.listeners.click({ preventDefault() {} });
assert.equal(opened, 3, 'denied state is ignored after member cancellation');
assert.equal(locked, 0, 'denied state must not call onLocked after member cancellation');

const gatedPlugins = [
  'ai-plan', 'contour-dxf', 'filter-system', 'hydraulics',
  'material-list', 'sprinkler', 'sys-view'
];
for (const id of gatedPlugins) {
  const plugin = fs.readFileSync(path.join(__dirname, '..', 'plugins', id, 'main.js'), 'utf8');
  assert.match(plugin, /pending\s*:\s*function\s*\(\)\s*\{\s*return pending\(ctx\);\s*\}/,
    `${id} navigation must keep the legacy pending wiring for future restoration`);
}

const archivedIsoPlugin = fs.readFileSync(path.join(__dirname, '..', 'feature-archive', '三维与轴测图', 'source', 'plugins', 'iso-view', 'main.js'), 'utf8');
assert.match(archivedIsoPlugin, /pending\s*:\s*function\s*\(\)\s*\{\s*return pending\(ctx\);\s*\}/,
  'archived iso-view source should remain available for later restoration');

console.log(`PASS: plugin navigation ignores pending/denied after member cancellation; ${gatedPlugins.length} legacy gate wirings kept`);
