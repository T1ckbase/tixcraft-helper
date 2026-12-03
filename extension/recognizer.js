// @ts-check

/**
 * Minimal Pure-JS Exact Deductive Recognizer (White-on-Blue, 120x100)
 * Zero external dependencies. Works in both Browser (ES Module) and Node.js.
 *
 * Solves I = G_0 U G_1 U G_2 U G_3 directly via 4 sound mathematical constraints:
 *   1. Strict subset inclusion : (G_i & ~nonZeroMask) === 0
 *   2. Exact spatial chain     : x_0 = 10, x_i in { prevX + dx - 1, prevX + dx }
 *   3. Exact scale coupling    : fs_i bounded by shared $scale (random_int(26, 32))
 *   4. Exact core cover        : 100% of coreMask covered (prefix + final)
 */

/**
 * @typedef {{
 *   fsMin: number,
 *   fsMax: number,
 *   numSizes: number,
 *   angMin: number,
 *   angMax: number,
 *   numAngles: number,
 *   numChars: number,
 *   baselineY: number,
 *   startX: number,
 *   totalGlyphs: number,
 *   left: Int8Array,
 *   top: Int8Array,
 *   w: Uint8Array,
 *   h: Uint8Array,
 *   dx: Int8Array,
 *   rowWords: Uint8Array,
 *   wordOffset: Uint32Array,
 *   bits: Uint32Array,
 *   maxLeftMidByFs: Uint8Array,
 *   maxLeftAnyByFs: Uint8Array
 * }} TemplateBank
 */

/**
 * @typedef {{
 *   nonZeroMask: Uint32Array,
 *   binMask: Uint32Array,
 *   coreMask: Uint32Array,
 *   xMaxCore: number
 * }} TargetMasks
 */

/**
 * @typedef {{
 *   ch: number,
 *   char: string,
 *   x: number,
 *   fs: number,
 *   ang: number,
 *   gIdx: number
 * }} MatchedChar
 */

/**
 * @typedef {{
 *   text: string,
 *   solverStage: "exact" | "relaxed",
 *   candidateCount: number,
 *   step0Survivors: number,
 *   nodesVisited: number,
 *   elapsedMs: number,
 *   error: number,
 *   accuracyPct: number,
 *   chars: MatchedChar[],
 *   canvasMask: Uint32Array,
 *   target: TargetMasks,
 *   topCandidates: Array<{ text: string, error: number }>
 * }} RecognizeResult
 */

/**
 * @typedef {{
 *   ch: number,
 *   fs: number,
 *   ang: number,
 *   g: number,
 *   nextX: number,
 *   rightEdge: number
 * }} GlyphSurvivor
 */

/**
 * @typedef {{
 *   text: string,
 *   err: number,
 *   chars: MatchedChar[],
 *   canvasMask: Uint32Array
 * }} ExactSolution
 */

export const IMG_W = 120;
export const IMG_H = 100;
const ROW_WORDS = 4; // 4 * 32 = 128 >= 120
const COL_MASK_3 = 0x00ffffff; // Valid bits 0..23 in word 3 (cols 96..119)
const CHARS = 'abcdefghijklmnopqrstuvwxyz';

/**
 * @param {number} v
 * @returns {number}
 */
function popcnt32(v) {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

// Column-prefix bitmasks: COL_PREFIX[colEnd * 4 + d] has bits set for cols < colEnd
const COL_PREFIX = new Uint32Array((IMG_W + 1) * ROW_WORDS);
for (let cEnd = 0; cEnd <= IMG_W; cEnd++) {
  const base = cEnd * ROW_WORDS;
  for (let d = 0; d < ROW_WORDS; d++) {
    const s = d << 5;
    let m = cEnd <= s ? 0 : cEnd >= s + 32 ? 0xffffffff : ((1 << (cEnd - s)) - 1) >>> 0;
    if (d === 3) m &= COL_MASK_3;
    COL_PREFIX[base + d] = m >>> 0;
  }
}

/**
 * Parse uncompressed templates.bin ArrayBuffer into typed-array tables.
 * @param {ArrayBuffer} buffer
 * @returns {TemplateBank}
 */
export function parseTemplates(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'TPL1') {
    throw new Error('Invalid template file magic');
  }

  const fsMin = view.getUint8(4);
  const fsMax = view.getUint8(5);
  const angMin = view.getInt8(6);
  const angMax = view.getInt8(7);
  const numChars = view.getUint8(8);
  const baselineY = view.getUint8(9);
  const startX = view.getUint8(10);
  const totalGlyphs = view.getUint32(12, true);
  const numSizes = fsMax - fsMin + 1;
  const numAngles = angMax - angMin + 1;

  let off = 16 + numChars * 2; // skip header + charAdv30/charH30
  const left = new Int8Array(totalGlyphs);
  const top = new Int8Array(totalGlyphs);
  const w = new Uint8Array(totalGlyphs);
  const h = new Uint8Array(totalGlyphs);
  const dx = new Int8Array(totalGlyphs);
  const rowWords = new Uint8Array(totalGlyphs);
  const wordOffset = new Uint32Array(totalGlyphs);

  let totalWords = 0;
  for (let i = 0; i < totalGlyphs; i++) {
    left[i] = view.getInt8(off);
    top[i] = view.getInt8(off + 1);
    const gw = bytes[off + 2];
    const gh = bytes[off + 3];
    dx[i] = view.getInt8(off + 4);
    off += 5;

    w[i] = gw;
    h[i] = gh;
    const nw = (gw + 31) >>> 5;
    rowWords[i] = nw;
    wordOffset[i] = totalWords;
    totalWords += gh * nw;
  }

  const bits = new Uint32Array(totalWords);
  for (let i = 0; i < totalGlyphs; i++) {
    const gh = h[i];
    const nw = rowWords[i];
    const rowBytes = (w[i] + 7) >>> 3;
    let dst = wordOffset[i];
    for (let r = 0; r < gh; r++) {
      for (let wi = 0; wi < nw; wi++) {
        const b0 = wi * 4;
        let word = 0;
        if (b0 < rowBytes) word |= bytes[off + b0];
        if (b0 + 1 < rowBytes) word |= bytes[off + b0 + 1] << 8;
        if (b0 + 2 < rowBytes) word |= bytes[off + b0 + 2] << 16;
        if (b0 + 3 < rowBytes) word |= bytes[off + b0 + 3] << 24;
        bits[dst++] = word >>> 0;
      }
      off += rowBytes;
    }
  }

  // Exact maximum leftward overhang per fontSize (for sound prefix-cover pruning)
  const maxLeftMidByFs = new Uint8Array(fsMax + 1);
  const maxLeftAnyByFs = new Uint8Array(fsMax + 1);
  for (let ch = 0; ch < numChars; ch++) {
    for (let fs = fsMin; fs <= fsMax; fs++) {
      const gBase = (ch * numSizes + (fs - fsMin)) * numAngles;
      for (let ai = 0; ai < numAngles; ai++) {
        const g = gBase + ai;
        if (-left[g] > maxLeftAnyByFs[fs]) maxLeftAnyByFs[fs] = -left[g];
        const gh = h[g];
        const nw = rowWords[g];
        const r0 = baselineY - top[g];
        const c0 = left[g];
        let gOff = wordOffset[g];
        for (let r = 0; r < gh; r++) {
          if (r0 + r <= baselineY) {
            for (let k = 0; k < nw; k++) {
              const word = bits[gOff + k];
              if (word !== 0) {
                const col = c0 + (k << 5) + (31 - Math.clz32(word & -word));
                if (-col > maxLeftMidByFs[fs]) maxLeftMidByFs[fs] = -col;
                break;
              }
            }
          }
          gOff += nw;
        }
      }
    }
  }
  for (let fs = fsMin + 1; fs <= fsMax; fs++) {
    if (maxLeftMidByFs[fs] < maxLeftMidByFs[fs - 1]) maxLeftMidByFs[fs] = maxLeftMidByFs[fs - 1];
    if (maxLeftAnyByFs[fs] < maxLeftAnyByFs[fs - 1]) maxLeftAnyByFs[fs] = maxLeftAnyByFs[fs - 1];
  }

  return {
    fsMin,
    fsMax,
    numSizes,
    angMin,
    angMax,
    numAngles,
    numChars,
    baselineY,
    startX,
    totalGlyphs,
    left,
    top,
    w,
    h,
    dx,
    rowWords,
    wordOffset,
    bits,
    maxLeftMidByFs,
    maxLeftAnyByFs,
  };
}

/**
 * Extract 3 binary bitmasks from a blue-background / white-text 120x100 RGBA image
 * using the Red channel (spans 2..255 between #026CDF blue background and #FFFFFF white text).
 * @param {Uint8ClampedArray | Uint8Array} rgba
 * @param {number} [width=IMG_W]
 * @param {number} [height=IMG_H]
 * @param {number} [threshold=128]
 * @returns {TargetMasks}
 */
export function preprocessTarget(rgba, width = IMG_W, height = IMG_H, threshold = 128) {
  if (width !== IMG_W || height !== IMG_H) {
    throw new Error(`Expected ${IMG_W}x${IMG_H} image, got ${width}x${height}`);
  }
  const bgR = rgba[0];
  const nonZeroMask = new Uint32Array(height * ROW_WORDS);
  const binMask = new Uint32Array(height * ROW_WORDS);
  const coreMask = new Uint32Array(height * ROW_WORDS);
  let xMaxCore = 0;

  for (let r = 0; r < height; r++) {
    let nz0 = 0,
      nz1 = 0,
      nz2 = 0,
      nz3 = 0;
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0;
    let c0 = 0,
      c1 = 0,
      c2 = 0,
      c3 = 0;
    const rowIdx = r * width;

    for (let c = 0; c < width; c++) {
      const val = rgba[(rowIdx + c) << 2] - bgR;
      if (val >= 1) {
        const bit = 1 << (c & 31);
        const wIdx = c >>> 5;
        if (wIdx === 0) nz0 |= bit;
        else if (wIdx === 1) nz1 |= bit;
        else if (wIdx === 2) nz2 |= bit;
        else nz3 |= bit;

        if (val >= threshold) {
          if (wIdx === 0) b0 |= bit;
          else if (wIdx === 1) b1 |= bit;
          else if (wIdx === 2) b2 |= bit;
          else b3 |= bit;
        }
        if (val >= 230) {
          if (c > xMaxCore) xMaxCore = c;
          if (wIdx === 0) c0 |= bit;
          else if (wIdx === 1) c1 |= bit;
          else if (wIdx === 2) c2 |= bit;
          else c3 |= bit;
        }
      }
    }
    const base = r * ROW_WORDS;
    nonZeroMask[base] = nz0 >>> 0;
    nonZeroMask[base + 1] = nz1 >>> 0;
    nonZeroMask[base + 2] = nz2 >>> 0;
    nonZeroMask[base + 3] = (nz3 & COL_MASK_3) >>> 0;
    binMask[base] = b0 >>> 0;
    binMask[base + 1] = b1 >>> 0;
    binMask[base + 2] = b2 >>> 0;
    binMask[base + 3] = (b3 & COL_MASK_3) >>> 0;
    coreMask[base] = c0 >>> 0;
    coreMask[base + 1] = c1 >>> 0;
    coreMask[base + 2] = c2 >>> 0;
    coreMask[base + 3] = (c3 & COL_MASK_3) >>> 0;
  }

  return { nonZeroMask, binMask, coreMask, xMaxCore };
}

/**
 * Check if glyph g placed at xc has <= maxSpill bits outside allowedMask.
 * @param {TemplateBank} tpl
 * @param {number} g
 * @param {number} xc
 * @param {Uint32Array} allowedMask
 * @param {number} maxSpill
 * @returns {boolean}
 */
function fitsInsideMask(tpl, g, xc, allowedMask, maxSpill) {
  const gh = tpl.h[g];
  const nw = tpl.rowWords[g];
  const r0 = tpl.baselineY - tpl.top[g];
  const c0 = xc + tpl.left[g];
  const rS = r0 < 0 ? -r0 : 0;
  const rE = r0 + gh > IMG_H ? IMG_H - r0 : gh;
  if (rS >= rE) return false;

  const bits = tpl.bits;
  let gOff = tpl.wordOffset[g] + rS * nw;
  let spill = 0;

  if (c0 >= 0) {
    const ws = c0 >>> 5;
    const bs = c0 & 31;
    const rbs = 32 - bs;
    for (let r = rS; r < rE; r++) {
      const base = (r0 + r) * ROW_WORDS;
      let carry = 0;
      for (let k = 0; k < nw; k++) {
        const gw = bits[gOff + k];
        const d = ws + k;
        if (d < ROW_WORDS) {
          let m = bs === 0 ? gw : ((gw << bs) | carry) >>> 0;
          if (d === 3) m &= COL_MASK_3;
          const bad = m & ~allowedMask[base + d];
          if (bad !== 0) {
            if (maxSpill === 0) return false;
            if ((spill += popcnt32(bad)) > maxSpill) return false;
          }
        }
        carry = bs === 0 ? 0 : gw >>> rbs;
      }
      if (carry !== 0 && ws + nw < ROW_WORDS) {
        const d = ws + nw;
        const m = d === 3 ? carry & COL_MASK_3 : carry;
        const bad = m & ~allowedMask[base + d];
        if (bad !== 0) {
          if (maxSpill === 0) return false;
          if ((spill += popcnt32(bad)) > maxSpill) return false;
        }
      }
      gOff += nw;
    }
  } else {
    const clip = -c0;
    const dropW = clip >>> 5;
    const rs = clip & 31;
    const ls = 32 - rs;
    for (let r = rS; r < rE; r++) {
      const base = (r0 + r) * ROW_WORDS;
      for (let d = 0; d < ROW_WORDS; d++) {
        const si = d + dropW;
        if (si >= nw) break;
        const lo = bits[gOff + si];
        const hi = rs !== 0 && si + 1 < nw ? bits[gOff + si + 1] : 0;
        let m = rs === 0 ? lo : ((lo >>> rs) | (hi << ls)) >>> 0;
        if (d === 3) m &= COL_MASK_3;
        const bad = m & ~allowedMask[base + d];
        if (bad !== 0) {
          if (maxSpill === 0) return false;
          if ((spill += popcnt32(bad)) > maxSpill) return false;
        }
      }
      gOff += nw;
    }
  }
  return true;
}

/**
 * Paint a glyph's 1-bit mask onto canvasMask (OR).
 * @param {TemplateBank} tpl
 * @param {number} g
 * @param {number} xc
 * @param {Uint32Array} canvasMask
 */
export function paintGlyphToMask(tpl, g, xc, canvasMask) {
  const gh = tpl.h[g];
  const nw = tpl.rowWords[g];
  const r0 = tpl.baselineY - tpl.top[g];
  const c0 = xc + tpl.left[g];
  const rS = r0 < 0 ? -r0 : 0;
  const rE = r0 + gh > IMG_H ? IMG_H - r0 : gh;
  if (rS >= rE) return;

  const bits = tpl.bits;
  let gOff = tpl.wordOffset[g] + rS * nw;

  if (c0 >= 0) {
    const ws = c0 >>> 5;
    const bs = c0 & 31;
    const rbs = 32 - bs;
    for (let r = rS; r < rE; r++) {
      const base = (r0 + r) * ROW_WORDS;
      let carry = 0;
      for (let k = 0; k < nw; k++) {
        const gw = bits[gOff + k];
        const d = ws + k;
        if (d < ROW_WORDS) {
          let m = bs === 0 ? gw : ((gw << bs) | carry) >>> 0;
          if (d === 3) m &= COL_MASK_3;
          canvasMask[base + d] = (canvasMask[base + d] | m) >>> 0;
        }
        carry = bs === 0 ? 0 : gw >>> rbs;
      }
      if (carry !== 0 && ws + nw < ROW_WORDS) {
        const d = ws + nw;
        const m = d === 3 ? carry & COL_MASK_3 : carry;
        canvasMask[base + d] = (canvasMask[base + d] | m) >>> 0;
      }
      gOff += nw;
    }
  } else {
    const clip = -c0;
    const dropW = clip >>> 5;
    const rs = clip & 31;
    const ls = 32 - rs;
    for (let r = rS; r < rE; r++) {
      const base = (r0 + r) * ROW_WORDS;
      for (let d = 0; d < ROW_WORDS; d++) {
        const si = d + dropW;
        if (si >= nw) break;
        const lo = bits[gOff + si];
        const hi = rs !== 0 && si + 1 < nw ? bits[gOff + si + 1] : 0;
        let m = rs === 0 ? lo : ((lo >>> rs) | (hi << ls)) >>> 0;
        if (d === 3) m &= COL_MASK_3;
        canvasMask[base + d] = (canvasMask[base + d] | m) >>> 0;
      }
      gOff += nw;
    }
  }
}

/**
 * Check if unionMask leaves <= maxUncov bits of coreMask uncovered in [0..rowLim) x [0..colEnd).
 * @param {Uint32Array} unionMask
 * @param {Uint32Array} coreMask
 * @param {number} colEnd
 * @param {number} rowLim
 * @param {number} maxUncov
 * @returns {boolean}
 */
function coversCorePrefix(unionMask, coreMask, colEnd, rowLim, maxUncov) {
  if (colEnd <= 0) return true;
  const pb = colEnd * ROW_WORDS;
  const pm0 = COL_PREFIX[pb];
  const pm1 = COL_PREFIX[pb + 1];
  const pm2 = COL_PREFIX[pb + 2];
  const pm3 = COL_PREFIX[pb + 3];

  if (maxUncov === 0) {
    for (let r = 0; r < rowLim; r++) {
      const b = r * ROW_WORDS;
      if (pm0 && (coreMask[b] & ~unionMask[b] & pm0) !== 0) return false;
      if (pm1 && (coreMask[b + 1] & ~unionMask[b + 1] & pm1) !== 0) return false;
      if (pm2 && (coreMask[b + 2] & ~unionMask[b + 2] & pm2) !== 0) return false;
      if (pm3 && (coreMask[b + 3] & ~unionMask[b + 3] & pm3) !== 0) return false;
    }
    return true;
  }

  let uncov = 0;
  for (let r = 0; r < rowLim; r++) {
    const b = r * ROW_WORDS;
    if (pm0) uncov += popcnt32(coreMask[b] & ~unionMask[b] & pm0);
    if (pm1) uncov += popcnt32(coreMask[b + 1] & ~unionMask[b + 1] & pm1);
    if (pm2) uncov += popcnt32(coreMask[b + 2] & ~unionMask[b + 2] & pm2);
    if (pm3) uncov += popcnt32(coreMask[b + 3] & ~unionMask[b + 3] & pm3);
    if (uncov > maxUncov) return false;
  }
  return true;
}

/**
 * @param {TemplateBank} tpl
 * @param {TargetMasks} target
 * @param {number} maxSpill
 * @param {number} maxUncov
 * @param {number[]} xDeltas
 * @returns {{ sorted: ExactSolution[], step0Survivors: number, nodesVisited: number }}
 */
function runPass(tpl, target, maxSpill, maxUncov, xDeltas) {
  const { nonZeroMask, binMask, coreMask, xMaxCore } = target;
  const midRowLim = tpl.baselineY + 1;
  /** @type {Map<number, GlyphSurvivor[]>} */
  const survivorsAtX = new Map();

  /**
   * @param {number} xc
   * @returns {GlyphSurvivor[]}
   */
  function getSurvivors(xc) {
    let list = survivorsAtX.get(xc);
    if (list) return list;
    list = [];
    for (let ch = 0; ch < tpl.numChars; ch++) {
      const chBase = ch * tpl.numSizes;
      for (let fs = tpl.fsMin; fs <= tpl.fsMax; fs++) {
        const gBase = (chBase + (fs - tpl.fsMin)) * tpl.numAngles;
        for (let ai = 0; ai < tpl.numAngles; ai++) {
          const g = gBase + ai;
          if (fitsInsideMask(tpl, g, xc, nonZeroMask, maxSpill)) {
            list.push({
              ch,
              fs,
              ang: ai + tpl.angMin,
              g,
              nextX: xc + tpl.dx[g],
              rightEdge: xc + tpl.left[g] + tpl.w[g],
            });
          }
        }
      }
    }
    survivorsAtX.set(xc, list);
    return list;
  }

  /** @type {Map<string, ExactSolution>} */
  const solutions = new Map();
  const masks = Array.from({ length: 4 }, () => new Uint32Array(IMG_H * ROW_WORDS));
  let nodesVisited = 0;
  const step0Survivors = getSurvivors(tpl.startX).length;

  /**
   * @param {number} pos
   * @param {number} xc
   * @param {number} minFs
   * @param {number} maxFs
   * @param {string} text
   * @param {MatchedChar[]} chars
   */
  function dfs(pos, xc, minFs, maxFs, text, chars) {
    nodesVisited++;
    const fsLo = pos === 0 ? tpl.fsMin : Math.max(tpl.fsMin, Math.floor((maxFs * 26) / 32) - 2);
    const fsHi = pos === 0 ? tpl.fsMax : Math.min(tpl.fsMax, Math.ceil((minFs * 32) / 26) + 2);
    const prevMask = pos === 0 ? null : masks[pos - 1];
    const curMask = masks[pos];
    const xList = pos === 0 ? [tpl.startX] : xDeltas.map((d) => xc + d);

    for (const xTry of xList) {
      if (xTry < 0 || xTry >= IMG_W) continue;
      const surv = getSurvivors(xTry);

      if (pos === 3) {
        for (let i = 0; i < surv.length; i++) {
          const s = surv[i];
          if (s.fs < fsLo || s.fs > fsHi) continue;
          if (maxUncov === 0 && s.rightEdge < xMaxCore) continue;

          if (prevMask) curMask.set(prevMask);
          paintGlyphToMask(tpl, s.g, xTry, curMask);
          if (!coversCorePrefix(curMask, coreMask, IMG_W, IMG_H, maxUncov)) continue;

          let err = 0;
          for (let k = 0; k < IMG_H * ROW_WORDS; k++) err += popcnt32(curMask[k] ^ binMask[k]);

          const nText = text + CHARS[s.ch];
          const prevSol = solutions.get(nText);
          if (!prevSol || err < prevSol.err) {
            solutions.set(nText, {
              text: nText,
              err,
              chars: [...chars, { ch: s.ch, char: CHARS[s.ch], x: xTry, fs: s.fs, ang: s.ang, gIdx: s.g }],
              canvasMask: new Uint32Array(curMask),
            });
          }
        }
      } else {
        /** @type {Map<number, { s: GlyphSurvivor, localErr: number }>} */
        const bestByKey = new Map();
        for (let i = 0; i < surv.length; i++) {
          const s = surv[i];
          if (s.fs < fsLo || s.fs > fsHi) continue;

          const nMinFs = pos === 0 ? s.fs : Math.min(minFs, s.fs);
          const futureMaxFs = Math.min(tpl.fsMax, Math.ceil((nMinFs * 32) / 26) + 2);
          const safeColMid = s.nextX - 2 - tpl.maxLeftMidByFs[futureMaxFs];
          const safeColAll = s.nextX - 2 - tpl.maxLeftAnyByFs[futureMaxFs];

          if (prevMask) curMask.set(prevMask);
          else curMask.fill(0);
          paintGlyphToMask(tpl, s.g, xTry, curMask);

          if (safeColMid > 0 && !coversCorePrefix(curMask, coreMask, safeColMid, midRowLim, maxUncov)) continue;
          if (safeColAll > 0 && !coversCorePrefix(curMask, coreMask, safeColAll, IMG_H, maxUncov)) continue;

          const pb = Math.min(IMG_W, Math.max(1, s.nextX)) * ROW_WORDS;
          const pm0 = COL_PREFIX[pb];
          const pm1 = COL_PREFIX[pb + 1];
          const pm2 = COL_PREFIX[pb + 2];
          const pm3 = COL_PREFIX[pb + 3];
          let localErr = 0;
          for (let r = 0; r < IMG_H; r++) {
            const b = r * ROW_WORDS;
            if (pm0) localErr += popcnt32((curMask[b] ^ binMask[b]) & pm0);
            if (pm1) localErr += popcnt32((curMask[b + 1] ^ binMask[b + 1]) & pm1);
            if (pm2) localErr += popcnt32((curMask[b + 2] ^ binMask[b + 2]) & pm2);
            if (pm3) localErr += popcnt32((curMask[b + 3] ^ binMask[b + 3]) & pm3);
          }

          const key = (s.ch << 14) | (s.nextX << 7) | s.fs;
          const prev = bestByKey.get(key);
          if (!prev || localErr < prev.localErr) bestByKey.set(key, { s, localErr });
        }

        for (const { s } of bestByKey.values()) {
          if (prevMask) curMask.set(prevMask);
          else curMask.fill(0);
          paintGlyphToMask(tpl, s.g, xTry, curMask);
          const nMinFs = pos === 0 ? s.fs : Math.min(minFs, s.fs);
          const nMaxFs = pos === 0 ? s.fs : Math.max(maxFs, s.fs);
          dfs(pos + 1, s.nextX, nMinFs, nMaxFs, text + CHARS[s.ch], [
            ...chars,
            { ch: s.ch, char: CHARS[s.ch], x: xTry, fs: s.fs, ang: s.ang, gIdx: s.g },
          ]);
        }
      }
    }
  }

  dfs(0, tpl.startX, 0, 0, '', []);
  const sorted = Array.from(solutions.values()).sort((a, b) => a.err - b.err);
  return { sorted, step0Survivors, nodesVisited };
}

/**
 * Recognize a 4-character blue-and-white 120x100 RGBA image.
 * @param {TemplateBank} tpl - Parsed templates from parseTemplates()
 * @param {Uint8ClampedArray | Uint8Array} rgba - 120*100*4 RGBA pixel array
 * @param {{ threshold?: number }} [options]
 * @returns {RecognizeResult}
 */
export function recognizeImage(tpl, rgba, options = {}) {
  const tStart = performance.now();
  const target = preprocessTarget(rgba, IMG_W, IMG_H, options.threshold ?? 128);

  /** @type {"exact" | "relaxed"} */
  let solverStage = 'exact';
  let pass = runPass(tpl, target, 0, 0, [-1, 0]);
  if (pass.sorted.length === 0) {
    solverStage = 'relaxed';
    pass = runPass(tpl, target, 3, 6, [-2, -1, 0, 1]);
  }

  const best = pass.sorted[0] ?? null;
  return {
    text: best ? best.text : '',
    solverStage,
    candidateCount: pass.sorted.length,
    step0Survivors: pass.step0Survivors,
    nodesVisited: pass.nodesVisited,
    elapsedMs: performance.now() - tStart,
    error: best ? best.err : 1e9,
    accuracyPct: best ? Math.max(0, (1 - best.err / (IMG_W * IMG_H)) * 100) : 0,
    chars: best ? best.chars : [],
    canvasMask: best ? best.canvasMask : new Uint32Array(IMG_H * ROW_WORDS),
    target,
    topCandidates: pass.sorted.slice(0, 5).map((b) => ({ text: b.text, error: b.err })),
  };
}
