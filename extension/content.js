// @ts-check

(() => {
  'use strict';

  const IMG_W = 120;
  const IMG_H = 100;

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

  /**
   * Render the target image element onto a 120x100 canvas and export as a PNG data URL.
   * @param {HTMLImageElement} img
   * @returns {string}
   */
  function imageToDataUrl(img) {
    const canvas = document.createElement('canvas');
    canvas.width = IMG_W;
    canvas.height = IMG_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire 2D canvas context');
    }
    ctx.drawImage(img, 0, 0, IMG_W, IMG_H);
    return canvas.toDataURL('image/png');
  }

  /**
   * Capture pixels from a loaded image element and send them to the service worker.
   * @param {HTMLImageElement} img
   */
  function recognizeElement(img) {
    if (!img.complete || img.naturalWidth === 0) {
      return;
    }

    /** @type {string} */
    let dataUrl;
    try {
      dataUrl = imageToDataUrl(img);
    } catch (err) {
      console.error('[TextRecognizer] Failed to read image pixels (possible CORS restriction):', err);
      return;
    }

    chrome.runtime.sendMessage(
      { type: 'RECOGNIZE_IMAGE', dataUrl },
      /** @param {RecognizeResponse | undefined} response */
      (response) => {
        if (chrome.runtime.lastError) {
          console.error('[TextRecognizer] sendMessage error:', chrome.runtime.lastError.message);
          return;
        }
        if (!response || !response.ok) {
          console.error('[TextRecognizer] Recognition failed:', response ? response.error : 'Empty response');
          return;
        }
        console.log(
          `[TextRecognizer] Result: "${response.text}" (${response.elapsedMs} ms, stage=${response.solverStage}, candidates=${response.candidateCount}, err=${response.error} px)`,
        );

        const verifyCodeInput = document.querySelector('input#TicketForm_verifyCode');
        if (verifyCodeInput instanceof HTMLInputElement && document.activeElement !== verifyCodeInput) {
          verifyCodeInput.value = response.text;
        }
      },
    );
  }

  const el = document.querySelector('img#TicketForm_verifyCode-image');
  if (el instanceof HTMLImageElement) {
    el.addEventListener('load', () => recognizeElement(el));
    if (el.complete && el.naturalWidth > 0) {
      recognizeElement(el);
    }
  }

  const agreeInput = document.querySelector('input#TicketForm_agree');
  if (agreeInput instanceof HTMLInputElement) {
    agreeInput.checked = true;
    agreeInput.addEventListener('change', function () {
      this.checked = true;
    });
  }
})();
