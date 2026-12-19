/* GeoTIFF DEM 解码器（零依赖）：解析 TIFF 头/IFD → 读取高程波段 → 地理定位 → 双线性采样。
   支持范围（诚实话原则——不支持的格式明确报错并给导出建议，绝不假装解析过）：
   · 字节序 II/MM，经典 TIFF（BigTIFF 报 unsupported-bigtiff）
   · 压缩：1 未压缩 / 8 / 32946 AdobeDeflate（经 DecompressionStream，浏览器与 Node 18+ 均可用）
     其余（LZW/JPEG/PackBits/LERC…）报 unsupported-compression-N
   · 位深 8/16/32/64 × uint/int/float（SampleFormat 1/2/3）；预测器仅支持 1（无预测）
   · 条带（Strip）与瓦片（Tile）布局，PlanarConfiguration=1（单波段 DEM 常态）
   · 地理定位：ModelPixelScale+ModelTiepoint 或 ModelTransformation；缺任一报 no-georeference
   · 像素总量超 MAX_PIXELS 报 raster-too-large（内存上限，建议裁剪/降分辨率导出）
   输出：{ ok, width, height, values:Float32Array(行主序,左上原点), pixelScale, origin,
          extent, nodata, isGeographic, sampleAt(x,y) 双线性采样 } */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RyGeoTiff = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var MAX_PIXELS = 16000000; /* 4000×4000；Float32 波段 ≈ 64MB 上限 */
  var TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8 };
  var T = { WIDTH: 256, HEIGHT: 257, BITS: 258, COMPRESSION: 259, PREDICTOR: 317, STRIP_OFFSETS: 273,
    SPP: 277, ROWS_PER_STRIP: 278, STRIP_BYTES: 279, TILE_WIDTH: 322, TILE_LENGTH: 323,
    TILE_OFFSETS: 324, TILE_BYTES: 325, PLANAR: 284, SAMPLE_FORMAT: 339,
    PIXEL_SCALE: 33550, TIEPOINT: 33922, TRANSFORM: 34264, GEOKEYS: 34735, NODATA: 42113 };

  function fail(error, detail) { return { ok: false, error: error, detail: detail || null }; }

  function inflate(u8) {
    if (typeof DecompressionStream !== 'function') throw new Error('decompress-unavailable');
    var stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('deflate'));
    return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }

  /* IFD 读取：返回 tag → { type, count, values(小数组内联) | offset } */
  function readIFD(view, little, ifdOffset) {
    var n = view.getUint16(ifdOffset, little);
    var entries = Object.create(null);
    for (var i = 0; i < n; i++) {
      var base = ifdOffset + 2 + i * 12;
      var tag = view.getUint16(base, little);
      var type = view.getUint16(base + 2, little);
      var count = view.getUint32(base + 4, little);
      var size = TYPE_SIZE[type] || 1;
      var total = size * count;
      var valueOffset = total <= 4 ? base + 8 : view.getUint32(base + 8, little);
      entries[tag] = { type: type, count: count, offset: valueOffset, inline: total <= 4 };
    }
    return entries;
  }

  function readNumbers(view, little, entry) {
    var out = [];
    var size = TYPE_SIZE[entry.type] || 1;
    for (var i = 0; i < entry.count; i++) {
      var o = entry.offset + i * size;
      switch (entry.type) {
        case 1: case 6: case 7: out.push(view.getInt8(o)); break;
        case 3: out.push(view.getUint16(o, little)); break;
        case 8: out.push(view.getInt16(o, little)); break;
        case 4: out.push(view.getUint32(o, little)); break;
        case 9: out.push(view.getInt32(o, little)); break;
        case 11: out.push(view.getFloat32(o, little)); break;
        case 12: out.push(view.getFloat64(o, little)); break;
        case 5: out.push(view.getUint32(o, little) / Math.max(1, view.getUint32(o + 4, little))); break;
        case 10: out.push(view.getInt32(o, little) / Math.max(1, view.getInt32(o + 4, little))); break;
        default: out.push(0);
      }
    }
    return out;
  }

  function readAscii(view, entry) {
    var out = '';
    for (var i = 0; i < entry.count && i < 256; i++) {
      var c = view.getUint8(entry.offset + i);
      if (c === 0) break;
      out += String.fromCharCode(c);
    }
    return out;
  }

  function readScalar(entries, tag, little, view) {
    var e = entries[tag];
    if (!e || !e.count) return null;
    return readNumbers(view, little, e)[0];
  }

  function pixelValue(view, little, entries, pixelBase, bits, format) {
    switch (bits) {
      case 8: return format === 2 ? view.getInt8(pixelBase) : view.getUint8(pixelBase);
      case 16: return format === 2 ? view.getInt16(pixelBase, little) : view.getUint16(pixelBase, little);
      case 32: return format === 3 ? view.getFloat32(pixelBase, little) : format === 2 ? view.getInt32(pixelBase, little) : view.getUint32(pixelBase, little);
      case 64: return format === 3 ? view.getFloat64(pixelBase, little) : NaN;
      default: return NaN;
    }
  }

  /* 解码单个条带/瓦片 → 原始像素字节（未压缩直接切片，Deflate 异步解压） */
  function decodeChunk(view, u8, offset, byteCount, compression) {
    if (compression === 1) return Promise.resolve(new Uint8Array(u8.buffer, u8.byteOffset + offset, byteCount));
    if (compression === 8 || compression === 32946) return inflate(new Uint8Array(u8.buffer, u8.byteOffset + offset, byteCount));
    return Promise.reject(new Error('unsupported-compression-' + compression));
  }

  function decode(buffer) {
    try {
      var u8 = new Uint8Array(buffer);
      if (u8.length < 8) return Promise.resolve(fail('file-too-small'));
      var magic = String.fromCharCode(u8[0], u8[1]);
      if (magic !== 'II' && magic !== 'MM') return Promise.resolve(fail('not-tiff'));
      var little = magic === 'II';
      var view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
      if (view.getUint16(2, little) === 43) return Promise.resolve(fail('unsupported-bigtiff'));
      if (view.getUint16(2, little) !== 42) return Promise.resolve(fail('not-tiff'));

      var entries = readIFD(view, little, view.getUint32(4, little));
      var width = readScalar(entries, T.WIDTH, little, view);
      var height = readScalar(entries, T.HEIGHT, little, view);
      var bits = readScalar(entries, T.BITS, little, view);
      var compression = readScalar(entries, T.COMPRESSION, little, view);
      var spp = readScalar(entries, T.SPP, little, view) || 1;
      var planar = readScalar(entries, T.PLANAR, little, view) || 1;
      var predictor = readScalar(entries, T.PREDICTOR, little, view) || 1;
      var sampleFormat = readScalar(entries, T.SAMPLE_FORMAT, little, view) || 1;

      if (!width || !height || !bits) return Promise.resolve(fail('missing-image-tags'));
      if (width * height > MAX_PIXELS) return Promise.resolve(fail('raster-too-large', width + 'x' + height));
      if (compression !== 1 && compression !== 8 && compression !== 32946)
        return Promise.resolve(fail('unsupported-compression-' + compression, '请从无人机软件导出未压缩或 Deflate(DEFLATE) 的 GeoTIFF DEM'));
      if (predictor !== 1) return Promise.resolve(fail('unsupported-predictor-' + predictor));
      if ([8, 16, 32, 64].indexOf(bits) < 0) return Promise.resolve(fail('unsupported-bits-' + bits));
      if ([1, 2, 3].indexOf(sampleFormat) < 0) return Promise.resolve(fail('unsupported-sample-format-' + sampleFormat));
      if (spp < 1 || planar !== 1) return Promise.resolve(fail('unsupported-planar-' + planar));
      if (!entries[T.PIXEL_SCALE] && !entries[T.TIEPOINT] && !entries[T.TRANSFORM])
        return Promise.resolve(fail('no-georeference', '文件缺少地理定位标签（ModelPixelScale/ModelTiepoint/ModelTransformation）'));

      /* 地理定位 */
      var sx = 0, sy = 0, ax = 0, ay = 0, ai = 0, aj = 0, geoOk = false;
      if (entries[T.PIXEL_SCALE] && entries[T.TIEPOINT]) {
        var scale = readNumbers(view, little, entries[T.PIXEL_SCALE]);
        var tie = readNumbers(view, little, entries[T.TIEPOINT]);
        if (scale.length >= 2 && tie.length >= 6) {
          sx = scale[0]; sy = scale[1]; ai = tie[0]; aj = tie[1]; ax = tie[3]; ay = tie[4];
          geoOk = sx > 0 && sy !== 0;
        }
      }
      if (!geoOk && entries[T.TRANSFORM]) {
        var tr = readNumbers(view, little, entries[T.TRANSFORM]);
        if (tr.length >= 6 && tr[0] !== 0) { /* 仿射：x=a·i+b·j+c；y=d·i+e·j+f（逐像素换算，b=e=0 主场景） */
          sx = tr[0]; sy = tr[4]; ai = 0; aj = 0; ax = tr[2]; ay = tr[5];
          geoOk = sx !== 0 && sy !== 0;
        }
      }
      if (!geoOk) return Promise.resolve(fail('no-georeference', '定位标签不完整或比例无效'));

      /* GeoKey：GTModelTypeGeoKey=2 为经纬度（度），与米制地块坐标不匹配 → 只标记，由 UI 决定可用性 */
      var isGeographic = false;
      if (entries[T.GEOKEYS]) {
        var keys = readNumbers(view, little, entries[T.GEOKEYS]);
        /* GeoKey 目录：[头4字][KeyID, TIFFTagLocation, Count, Value_Offset]…；
           TIFFTagLocation=0 时值直接存 Value_Offset 字 */
        for (var k = 4; k + 3 < keys.length; k += 4) {
          if (keys[k] === 2049 && keys[k + 1] === 0 && keys[k + 3] === 2) isGeographic = true;
        }
      }
      var nodata = null;
      if (entries[T.NODATA]) {
        var parsed = parseFloat(readAscii(view, entries[T.NODATA]));
        if (isFinite(parsed)) nodata = parsed;
      }

      /* 像素读取（波段 0） */
      var values = new Float32Array(width * height);
      var bitsBytes = bits / 8;
      var rowBytes = width * spp * bitsBytes;
      var chunkPromises = [];

      function putChunk(chunk, chunkIndex, rowsPerChunk, layout, tilesAcross, tileWidth, chunkRowBytes) {
        /* 像素值从本 chunk 的相对偏移读（chunk 可能是解压后的独立缓冲，不是文件视图） */
        var chunkView = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
        var rowBase = layout === 'tiled' ? Math.floor(chunkIndex / tilesAcross) * rowsPerChunk : chunkIndex * rowsPerChunk;
        var colBase = layout === 'tiled' ? (chunkIndex % tilesAcross) * tileWidth : 0;
        for (var r = 0; r < rowsPerChunk; r++) {
          var row = rowBase + r;
          if (row >= height) break;
          var colMax = layout === 'tiled' ? Math.min(tileWidth, width - colBase) : width;
          for (var c = 0; c < colMax; c++) {
            var v = pixelValue(chunkView, little, entries, r * chunkRowBytes + c * spp * bitsBytes, bits, sampleFormat);
            values[row * width + colBase + c] = v;
          }
        }
      }

      if (entries[T.TILE_OFFSETS] && entries[T.TILE_BYTES] && entries[T.TILE_WIDTH]) {
        var tileWidth = readScalar(entries, T.TILE_WIDTH, little, view);
        var tileLength = readScalar(entries, T.TILE_LENGTH, little, view) || tileWidth;
        if (!tileWidth || !tileLength) return Promise.resolve(fail('missing-image-tags'));
        var across = Math.ceil(width / tileWidth), down = Math.ceil(height / tileLength);
        var tileRowBytes = tileWidth * spp * bitsBytes;
        var offsets = readNumbers(view, little, entries[T.TILE_OFFSETS]);
        var counts = readNumbers(view, little, entries[T.TILE_BYTES]);
        for (var t = 0; t < offsets.length && t < counts.length; t++) {
          (function (idx) {
            chunkPromises.push(decodeChunk(view, u8, offsets[idx], counts[idx], compression)
              .then(function (chunk) { putChunk(chunk, idx, tileLength, 'tiled', across, tileWidth, tileRowBytes); }));
          })(t);
        }
      } else if (entries[T.STRIP_OFFSETS] && entries[T.STRIP_BYTES]) {
        var rowsPerStrip = readScalar(entries, T.ROWS_PER_STRIP, little, view) || height;
        var sOffsets = readNumbers(view, little, entries[T.STRIP_OFFSETS]);
        var sCounts = readNumbers(view, little, entries[T.STRIP_BYTES]);
        for (var s = 0; s < sOffsets.length && s < sCounts.length; s++) {
          (function (idx) {
            chunkPromises.push(decodeChunk(view, u8, sOffsets[idx], sCounts[idx], compression)
              .then(function (chunk) { putChunk(chunk, idx, rowsPerStrip, 'strips', 0, width, rowBytes); }));
          })(s);
        }
      } else return Promise.resolve(fail('missing-image-tags', '缺少条带/瓦片偏移标签'));

      return Promise.all(chunkPromises).then(function () {
        /* 北向约定（GDAL 口径）：ScaleY 存正值，行号向下递减 y —— y = ay − (j − aj)·|sy|。
           x = ax + (i − ai)·sx。世界范围取四角（像素边缘）。 */
        var absY = Math.abs(sy);
        function yAt(j) { return ay - (j - aj) * absY; }
        function xAt(i) { return ax + (i - ai) * sx; }
        var y0 = yAt(0), yH = yAt(height), x0 = xAt(0), xW = xAt(width);
        var minX = Math.min(x0, xW), maxX = Math.max(x0, xW);
        var minY = Math.min(y0, yH), maxY = Math.max(y0, yH);
        function sampleAt(wx, wy) {
          /* GIS 惯例：像素值代表格网中心点的高程。世界坐标 → 连续像素坐标后减 0.5
             落到中心格点阵上做双线性；恰好对准格点时返回原像素值。 */
          var fi = ai + (wx - ax) / sx - 0.5;
          var fj = aj + (ay - wy) / absY - 0.5;
          if (fi < -0.5 || fj < -0.5 || fi > width - 0.5 || fj > height - 0.5) return { ok: false, error: 'outside-extent' };
          var i0 = Math.max(0, Math.floor(fi)), j0 = Math.max(0, Math.floor(fj));
          var i1 = Math.min(i0 + 1, width - 1), j1 = Math.min(j0 + 1, height - 1);
          var v00 = values[j0 * width + i0], v10 = values[j0 * width + i1];
          var v01 = values[j1 * width + i0], v11 = values[j1 * width + i1];
          var fx = Math.max(0, Math.min(1, fi - i0)), fy = Math.max(0, Math.min(1, fj - j0));
          function bad(v) { return !isFinite(v) || (nodata !== null && v === nodata); }
          var corners = [v00, v10, v01, v11], badCount = 0;
          for (var ci = 0; ci < 4; ci++) if (bad(corners[ci])) badCount++;
          if (badCount === 4) return { ok: false, error: 'nodata' };
          if (badCount) { /* 邻域含 nodata：退化为最近有效像素（不跨 nodata 插值造假值） */
            var best = null;
            for (var bi = 0; bi < 4; bi++) if (!bad(corners[bi])) { best = corners[bi]; break; }
            return { ok: true, z: best, nearest: true };
          }
          return { ok: true, z: v00 * (1 - fx) * (1 - fy) + v10 * fx * (1 - fy) + v01 * (1 - fx) * fy + v11 * fx * fy };
        }
        return { ok: true, width: width, height: height, bits: bits, sampleFormat: sampleFormat,
          values: values, pixelScale: [sx, -absY], origin: { x: ax, y: ay, i: ai, j: aj },
          extent: { minX: minX, maxX: maxX, minY: minY, maxY: maxY },
          nodata: nodata, isGeographic: isGeographic, sampleAt: sampleAt };
      }, function (err) {
        return fail(String(err && err.message || err).indexOf('unsupported-compression') === 0 ? err.message : 'decode-failed',
          err && err.message || null);
      });
    } catch (e) {
      return Promise.resolve(fail('decode-failed', e && e.message || String(e)));
    }
  }

  return Object.freeze({ decode: decode, MAX_PIXELS: MAX_PIXELS });
});
