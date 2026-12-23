'use strict';
/* v1215-mtn-dem：GeoTIFF DEM 解码器 + 前端接线。
   ① 解码器单元测试（合成 TIFF：未压缩/Deflate、Float32/Int16、条带/瓦片、多字节序）；
   ② 诚实话边界：LZW/BigTIFF/无地理定位/超大栅格/非 TIFF 一律明确报错；
   ③ 采样语义：双线性、nodata 不跨值插值（退最近有效）、界外拒绝；
   ④ terrain-ui 接线：importRaster 真解析、点集入 state.elevations、rtk 聚合扩展、
      DEM 采样填节点高程（不覆盖实测值）、脚本装载与 sw 预缓存、版本抬号。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const zlib = require('zlib');
const GT = require('../terrain/mountain-geotiff.js');

const R = path.join(__dirname, '..');
function read(p) { return fs.readFileSync(path.join(R, p), 'utf8'); }

/* ---------- 合成 TIFF 构造器（小端经典 TIFF） ---------- */
const TYPE = { BYTE: 1, ASCII: 2, SHORT: 3, LONG: 4, RATIONAL: 5, FLOAT: 11, DOUBLE: 12 };
function buildTiff(o) {
  const le = true, spp = 1, bytesPer = o.bits / 8;
  const rowsPerStrip = o.rowsPerStrip || o.height;
  const stripRowBytes = o.width * spp * bytesPer;
  const nStrips = o.tiled ? 0 : Math.ceil(o.height / rowsPerStrip);
  const encode = (raw) => o.compression === 8 ? zlib.deflateSync(raw) : raw;
  const strips = o.tiled ? [] : (() => {
    const out = [];
    for (let s = 0; s < nStrips; s++) {
      const start = s * stripRowBytes * rowsPerStrip;
      out.push(encode(o.pixels.slice(start, Math.min(start + stripRowBytes * rowsPerStrip, o.pixels.length))));
    }
    return out;
  })();
  const tiles = o.tiled ? (() => {
    const tw = o.tileWidth, tl = o.tileLength, across = Math.ceil(o.width / tw), down = Math.ceil(o.height / tl);
    const tileRowBytes = tw * bytesPer, out = [];
    for (let ty = 0; ty < down; ty++) for (let tx = 0; tx < across; tx++) {
      const buf = Buffer.alloc(tl * tileRowBytes); /* 边缘瓦片不足部分保持 0 填充（真 GeoTIFF 惯例） */
      for (let r = 0; r < Math.min(tl, o.height - ty * tl); r++) {
        const srcRow = ty * tl + r, colStart = tx * tw;
        const validCols = Math.min(tw, o.width - colStart);
        if (validCols <= 0) continue;
        const srcStart = srcRow * stripRowBytes + colStart * bytesPer;
        o.pixels.copy(buf, r * tileRowBytes, srcStart, srcStart + validCols * bytesPer);
      }
      out.push(encode(buf));
    }
    return out;
  })() : null;
  const chunks = strips.length ? strips : tiles;
  const offsetsTag = o.tiled ? 324 : 273, countsTag = o.tiled ? 325 : 279;
  const rowsTag = o.tiled ? 323 : 278, rowsValue = o.tiled ? o.tileLength : rowsPerStrip;

  const entries = [];
  const push = (tag, type, count, payload) => entries.push({ tag, type, count, payload });
  push(256, o.width > 65535 ? TYPE.LONG : TYPE.SHORT, 1, [o.width]);
  push(257, o.height > 65535 ? TYPE.LONG : TYPE.SHORT, 1, [o.height]);
  push(258, TYPE.SHORT, 1, [o.bits]);
  push(259, TYPE.SHORT, 1, [o.compression]);
  push(offsetsTag, TYPE.LONG, chunks.length, null);
  if (o.tiled) push(322, TYPE.SHORT, 1, [o.tileWidth]);
  push(277, TYPE.SHORT, 1, [spp]);
  push(rowsTag, o.tiled ? (o.tileLength > 65535 ? TYPE.LONG : TYPE.SHORT) : (rowsPerStrip > 65535 ? TYPE.LONG : TYPE.SHORT), 1, [rowsValue]);
  push(countsTag, TYPE.LONG, chunks.length, null);
  push(339, TYPE.SHORT, 1, [o.sampleFormat]);
  if (o.pixelScale) push(33550, TYPE.RATIONAL, 3, o.pixelScale);
  if (o.tiepoint) push(33922, TYPE.RATIONAL, 6, o.tiepoint);
  if (o.nodata != null) push(42113, TYPE.ASCII, String(o.nodata).length + 1, String(o.nodata));
  if (o.geokeys) push(34735, TYPE.SHORT, o.geokeys.length, o.geokeys);
  entries.sort((a, b) => a.tag - b.tag);

  const ifdSize = 2 + entries.length * 12 + 4;
  const valueSize = (e) => { const s = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8 }[e.type]; return s * e.count; };
  let dataCursor = 8 + ifdSize;
  for (const e of entries) { const vs = valueSize(e); e.dataOffset = vs > 4 ? dataCursor : null; if (e.dataOffset != null) dataCursor += vs + (vs % 2); }
  /* chunk 偏移在写 IFD 前先定死（chunk 区位置只依赖前面的布局） */
  const chunkOffsets = [];
  let cursor = dataCursor;
  for (const c of chunks) { chunkOffsets.push(cursor); cursor += c.length; }
  const chunkLengths = chunks.map(c => c.length);
  entries.forEach(e => { if (e.tag === offsetsTag) e.payload = chunkOffsets; if (e.tag === countsTag) e.payload = chunkLengths; });

  const buf = Buffer.alloc(cursor);
  buf.write('II', 0, 'ascii'); buf.writeUInt16LE(42, 2); buf.writeUInt32LE(8, 4);
  buf.writeUInt16LE(entries.length, 8);
  const sizeOf = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 11: 4, 12: 8 };
  /* RATIONAL 编码：按值域自适应分母（UTM 大坐标用整数分母，亚像素比例用 1e6） */
  const encRational = (v) => {
    for (const den of [1000000, 1000, 1]) {
      const num = Math.round(v * den);
      if (Math.abs(num) <= 4294967295) return [num, den];
    }
    throw new Error('rational out of range: ' + v);
  };
  const writeRationals = (e, at) => {
    for (let k = 0; k < e.count; k++) {
      const [num, den] = encRational(e.payload[k]);
      buf.writeUInt32LE(num, at + k * 8); buf.writeUInt32LE(den, at + 4 + k * 8);
    }
  };
  entries.forEach((e, i) => {
    const base = 10 + i * 12;
    buf.writeUInt16LE(e.tag, base); buf.writeUInt16LE(e.type, base + 2); buf.writeUInt32LE(e.count, base + 4);
    if (e.dataOffset != null) { buf.writeUInt32LE(e.dataOffset, base + 8); return; }
    const s = sizeOf[e.type];
    for (let k = 0; k < e.count; k++) {
      const at = base + 8 + k * s;
      if (e.type === TYPE.SHORT) buf.writeUInt16LE(e.payload[k], at);
      else if (e.type === TYPE.LONG) buf.writeUInt32LE(e.payload[k], at);
      else buf.writeUInt8(e.payload[k], at);
    }
  });
  for (const e of entries) {
    if (e.dataOffset == null) continue;
    if (e.type === TYPE.RATIONAL) writeRationals(e, e.dataOffset);
    else if (e.type === TYPE.ASCII) { buf.write(e.payload + '\0', e.dataOffset, 'ascii'); }
    else if (e.type === TYPE.LONG) { for (let k = 0; k < e.count; k++) buf.writeUInt32LE(e.payload[k], e.dataOffset + k * 4); }
    else if (e.type === TYPE.SHORT) { for (let k = 0; k < e.count; k++) buf.writeUInt16LE(e.payload[k], e.dataOffset + k * 2); }
  }
  chunks.forEach((c, i) => c.copy(buf, chunkOffsets[i]));
  return buf;
}

function floatPixels(width, height, fn) {
  const buf = Buffer.alloc(width * height * 4);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) buf.writeFloatLE(fn(i, j), (j * width + i) * 4);
  return buf;
}
function int16Pixels(width, height, fn) {
  const buf = Buffer.alloc(width * height * 2);
  for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) buf.writeInt16LE(fn(i, j), (j * width + i) * 2);
  return buf;
}

/* ---------- ① 解码器：未压缩 Float32 单条带 + 双线性采样 ---------- */
test('① 未压缩 Float32 单条带：解码 + 地理定位 + 双线性采样', async () => {
  const W = 4, H = 4, SX = 2, SY = -2; /* 像素 2m，北向上（sy 负） */
  const pixels = floatPixels(W, H, (i, j) => 100 + i + j * 10);
  const buf = buildTiff({ width: W, height: H, bits: 32, sampleFormat: 3, compression: 1, pixels,
    pixelScale: [SX, Math.abs(SY), 0], tiepoint: [0, 0, 0, 500000, 3000000, 0] });
  const r = await GT.decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.width, 4); assert.equal(r.height, 4);
  /* 像素 (0,0) 即 tiepoint 值 100 */
  assert.equal(r.values[0], 100);
  assert.equal(r.values[15], 133);
  /* extent：北向上 → minY = 3000000 - 8, maxY = 3000000 */
  assert.ok(Math.abs(r.extent.maxY - 3000000) < 1e-6, JSON.stringify(r.extent));
  assert.ok(Math.abs(r.extent.minY - (3000000 - 8)) < 1e-6);
  assert.ok(Math.abs(r.extent.minX - 500000) < 1e-6);
  /* 采样像素中心 (1,1) → z = 100+1+10 = 111 */
  const c = r.sampleAt(500000 + SX * 1.5, 3000000 + SY * 1.5);
  assert.equal(c.ok, true); assert.ok(Math.abs(c.z - 111) < 1e-6, JSON.stringify(c));
  /* 半像素位置双线性：x 在像素 0/1 之间 → z = (100+101)/2 = 100.5 */
  const half = r.sampleAt(500000 + SX * 1, 3000000 + SY * 0.5);
  assert.ok(Math.abs(half.z - 100.5) < 1e-6, JSON.stringify(half));
  /* 界外拒绝 */
  assert.equal(r.sampleAt(400000, 3000000).error, 'outside-extent');
  assert.equal(r.isGeographic, false);
});

/* ---------- ② Deflate + Int16 多条带 + nodata ---------- */
test('② Deflate Int16 多条带 + nodata 跳过与最近有效回退', async () => {
  const W = 6, H = 6, NODATA = -9999;
  const pixels = int16Pixels(W, H, (i, j) => ((j === 3 || j === 4) && i >= 3) ? NODATA : 50 + j);
  const buf = buildTiff({ width: W, height: H, bits: 16, sampleFormat: 2, compression: 8, rowsPerStrip: 2, pixels,
    pixelScale: [1, 1, 0], tiepoint: [0, 0, 0, 0, 600, 0], nodata: NODATA });
  const r = await GT.decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.values[3 * W + 4], NODATA, 'nodata 像素按原值保留');
  assert.equal(r.nodata, NODATA);
  /* 纯 nodata 邻域（四角皆 nodata）拒绝 */
  assert.equal(r.sampleAt(4.5, 600 - 3.5).error, 'nodata');
  /* nodata 邻域：退最近有效像素（不跨 nodata 插值），取首个有效角 */
  const near = r.sampleAt(2.9, 600 - 3.1);
  assert.equal(near.ok, true, JSON.stringify(near));
  assert.equal(near.nearest, true);
  assert.ok(Math.abs(near.z - 52) < 1e-9, JSON.stringify(near));
  /* 恰好对准格点 → 原像素值 */
  assert.ok(Math.abs(r.sampleAt(0.5, 600 - 0.5).z - 50) < 1e-9);
});

/* ---------- ③ 瓦片布局 + GeoKey 经纬度标记 ---------- */
test('③ 瓦片布局解码 + GTModelTypeGeoKey=2 标记 isGeographic', async () => {
  const W = 5, H = 5, TW = 2, TL = 2;
  const pixels = floatPixels(W, H, (i, j) => j * 100 + i);
  const buf = buildTiff({ width: W, height: H, bits: 32, sampleFormat: 3, compression: 1, pixels, tiled: true,
    tileWidth: TW, tileLength: TL, pixelScale: [1, 1, 0], tiepoint: [0, 0, 0, 100, 100, 0],
    geokeys: [1, 1, 0, 3, 2049, 0, 1, 2] });
  const r = await GT.decode(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.values[2 * W + 3], 203, '瓦片 (tx=1,ty=1) 内像素 (3,2) 正确');
  assert.equal(r.sampleAt(100.5, 100 - 2.5).z, 200);
  assert.equal(r.isGeographic, true, 'GTModelTypeGeoKey=2 → 经纬度标记');
});

/* ---------- ④ 诚实话边界：不支持的格式明确报错 ---------- */
test('④ 边界报错：LZW / BigTIFF / 无地理定位 / 超大栅格 / 非 TIFF', async () => {
  const base = { width: 2, height: 2, bits: 32, sampleFormat: 3, compression: 1,
    pixels: floatPixels(2, 2, () => 1), pixelScale: [1, 1, 0], tiepoint: [0, 0, 0, 0, 0, 0] };
  const bytes = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  const lzw = await GT.decode(bytes(buildTiff({ ...base, compression: 5 })));
  assert.equal(lzw.ok, false); assert.equal(lzw.error, 'unsupported-compression-5');
  const big = await GT.decode(bytes(buildTiff({ ...base, compression: 7 })));
  assert.equal(big.error, 'unsupported-compression-7', 'JPEG 同样明报');
  const noref = await GT.decode(bytes(buildTiff({ width: 2, height: 2, bits: 32, sampleFormat: 3, compression: 1, pixels: base.pixels })));
  assert.equal(noref.ok, false); assert.equal(noref.error, 'no-georeference');
  const huge = await GT.decode(bytes(buildTiff({ width: 5000, height: 5000, bits: 32, sampleFormat: 3, compression: 1,
    pixels: Buffer.alloc(4), pixelScale: base.pixelScale, tiepoint: base.tiepoint })));
  assert.equal(huge.error, 'raster-too-large');
  assert.equal((await GT.decode(Buffer.from([0, 1, 2, 3, 4, 5, 6, 7]).buffer)).error, 'not-tiff');
  const bigtiff = Buffer.alloc(16); bigtiff.write('II', 0, 'ascii'); bigtiff.writeUInt16LE(43, 2); bigtiff.writeUInt32LE(16, 4);
  assert.equal((await GT.decode(bigtiff.buffer)).error, 'unsupported-bigtiff');
});

/* ---------- ⑤ terrain-ui 接线：真解析入点集 + DEM 采样填节点高程 ---------- */
test('⑤ terrain-ui 接线：importRaster 真解析、点集聚合扩展、DEM 采样不覆盖实测', () => {
  const ui = read('terrain/terrain-ui.js');
  assert.match(ui, /RyGeoTiff\.decode\(/, 'importRaster 走 GeoTIFF 真解码');
  assert.match(ui, /function usableElevPoints\(/, '统一高程点聚合 helper（rtk_xyz + DEM dtm_raster）');
  assert.ok(ui.match(/usableElevPoints\(/g).length >= 4, 'drawCanvas / surface / DEM 采样至少三处复用聚合');
  assert.match(ui, /hydraulic_usable = /, 'DTM 解析成功后标记可用于水力');
  assert.match(ui, /isGeographic/, '经纬度栅格不进水力（米制坐标不匹配）');
  assert.match(ui, /function mountainDemSampleFill\(\)/, 'DEM 一键采样填节点高程函数在位');
  assert.match(ui, /elevationSource: 'dem-sample'/, '采样值标 dem-sample 来源');
  assert.match(ui, /typeof n\.elevationM === 'number'[^}]*skip|跳过已填/, '已有实测高程的节点不覆盖') ;
  assert.match(ui, /mtnDemSampleBtn/, '工具轨 DEM 采样按钮接线在位');
  /* [v1332-terrain-merge] 断言宿主移交 index.html（解码器由主页以 terrain/ 前缀 + 内容哈希装载） */
  const html = read('index.html');
  assert.match(html, /id="mtnDemSampleBtn"/, '工具轨按钮在位');
  assert.match(html, /<script src="terrain\/mountain-geotiff\.js\?v=/, '解码器脚本装载');
  const sw = read('sw.js');
  assert.ok(sw.includes('"terrain/mountain-geotiff.js"'), '解码器进 sw CORE 预缓存');
  assert.ok(sw.includes('v1215-mtn-dem'), 'sw VERSION 抬号 v1215-mtn-dem');
});
