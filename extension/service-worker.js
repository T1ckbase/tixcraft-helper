// @ts-check

import { IMG_W, IMG_H, parseTemplates, recognizeImage } from './recognizer.js';

/** @typedef {import("./recognizer.js").TemplateBank} TemplateBank */

/**
 * @typedef {{
 *   type: "RECOGNIZE_IMAGE",
 *   dataUrl: string
 * }} RecognizeRequest
 */

/**
 * @typedef {{
 *   ok: true,
 *   text: string,
 *   solverStage: "exact" | "relaxed",
 *   candidateCount: number,
 *   error: number,
 *   elapsedMs: number
 * } | {
 *   ok: false,
 *   error: string
 * }} RecognizeResponse
 */

/** @type {Promise<TemplateBank> | null} */
let tplPromise = null;

/**
 * Lazily load and cache the uncompressed local templates.bin bank.
 * @returns {Promise<TemplateBank>}
 */
function getTemplates() {
  if (!tplPromise) {
    tplPromise = fetch(chrome.runtime.getURL('templates.bin'))
      .then((resp) => {
        if (!resp.ok) {
          throw new Error(`Failed to load templates.bin: ${resp.status}`);
        }
        return resp.arrayBuffer();
      })
      .then((buf) => parseTemplates(buf))
      .catch((err) => {
        tplPromise = null;
        throw err;
      });
  }
  return tplPromise;
}

/**
 * Decode a PNG data URL in OffscreenCanvas and run the exact deductive recognizer.
 * @param {string} dataUrl
 * @returns {Promise<RecognizeResponse>}
 */
async function recognizeDataUrl(dataUrl) {
  const [tpl, blob] = await Promise.all([getTemplates(), fetch(dataUrl).then((r) => r.blob())]);

  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = new OffscreenCanvas(IMG_W, IMG_H);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire OffscreenCanvas 2D context');
    }
    ctx.drawImage(bitmap, 0, 0, IMG_W, IMG_H);
    const { data } = ctx.getImageData(0, 0, IMG_W, IMG_H);
    const res = recognizeImage(tpl, data);
    return {
      ok: true,
      text: res.text,
      solverStage: res.solverStage,
      candidateCount: res.candidateCount,
      error: res.error,
      elapsedMs: Number(res.elapsedMs.toFixed(1)),
    };
  } finally {
    bitmap.close();
  }
}

chrome.runtime.onMessage.addListener(
  /**
   * @param {unknown} message
   * @param {unknown} _sender
   * @param {(response: RecognizeResponse) => void} sendResponse
   * @returns {boolean}
   */
  (message, _sender, sendResponse) => {
    const req = /** @type {Partial<RecognizeRequest> | null | undefined} */ (message);
    if (!req || req.type !== 'RECOGNIZE_IMAGE' || typeof req.dataUrl !== 'string') {
      return false;
    }

    recognizeDataUrl(req.dataUrl)
      .then((result) => sendResponse(result))
      .catch((err) => {
        const msg = err instanceof Error ? err.message : String(err);
        sendResponse({ ok: false, error: msg });
      });

    // Keep the message channel open for async sendResponse
    return true;
  },
);
