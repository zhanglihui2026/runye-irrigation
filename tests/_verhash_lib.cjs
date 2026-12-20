/* ============================================================
   tests/_verhash_lib.cjs —— [H09] 版本哈希契约的共享审计工具
   ------------------------------------------------------------
   H09 后页面资源串 ?v= 改为「目标文件内容 sha1 前 8 位」，
   sw.js 的 VERSION 只承担发布标识（activate prune / 导航胶囊），
   不再与资源串绑定。本模块给各测试文件提供统一的审计函数：
     · refSha8(absPath)  → 文件内容哈希前 8 位
     · auditPageRefs(pagePath, text) → 与哈希不符的引用清单
     · countHashRefs(text) → 形如 8 位十六进制哈希的引用计数
   反向自检由各测试用合成文本完成（坏了必须会响）。
   ============================================================ */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');

function refSha8(absPath) {
  return crypto.createHash('sha1').update(fs.readFileSync(absPath)).digest('hex').slice(0, 8);
}

/* 解析一条页面文本里的本地 js/css 引用（含 ?v=），返回
   { rel, abs, got, want, full }；got=页面现值，want=内容哈希期望 */
function auditPageRefs(pagePath, text) {
  const absPage = path.join(ROOT, pagePath);
  const base = path.dirname(absPage);
  const out = [];
  const re = /((?:src|href)=")([^"]+?\.(?:js|css))(\?v=[^"]*)(")/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const rel = m[2];
    const absRef = path.resolve(base, rel.split('?')[0]);
    if (!fs.existsSync(absRef) || path.isAbsolute(rel)) continue;
    out.push({ rel, abs: absRef, got: m[3].slice(3), want: refSha8(absRef), full: m[0] });
  }
  return out;
}

function countHashRefs(text) {
  return (text.match(/\?v=[0-9a-f]{8}(?=["'<>\\s)]|$)/g) || []).length;
}

function assertReleaseAtLeast(source, minimum) {
  const assert = require('node:assert/strict');
  const match = /const VERSION = 'v(\d+)-[a-z0-9-]+';/.exec(source);
  assert(match, 'Service Worker 必须声明有效发布版本');
  assert(Number(match[1]) >= minimum, `发布版本不得低于 v${minimum}`);
}

module.exports = { refSha8, auditPageRefs, countHashRefs, assertReleaseAtLeast, ROOT };
