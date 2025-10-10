// @ts-check

(() => {
  /**
   * Waits for a DOM element matching the given selector to appear.
   *
   * @template {Element} T
   * @param {string} selector - The CSS selector of the target element.
   * @param {number} [timeout=5000] - The maximum wait time in milliseconds.
   * @returns {Promise<T>} Resolves when the element is found, rejects on timeout.
   */
  function waitForElement(selector, timeout = 5000) {
    return new Promise((resolve, reject) => {
      const existing = document.querySelector(selector);
      if (existing) {
        return resolve(/** @type {T} */ (existing));
      }

      const observer = new MutationObserver(() => {
        const element = document.querySelector(selector);
        if (element) {
          observer.disconnect();
          clearTimeout(timer);
          resolve(/** @type {T} */ (element));
        }
      });

      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
      });

      const timer = setTimeout(() => {
        observer.disconnect();
        reject(new Error(`Timeout: Element "${selector}" not found within ${timeout}ms.`));
      }, timeout);
    });
  }

  /**
   * @param {string} dataUri
   * @returns {Promise<string>}
   */
  async function ocr(dataUri) {
    const blob = await (await fetch(dataUri)).blob();

    /** @type {HTMLButtonElement} */
    (document.querySelector('button[aria-label="Clear image"]'))?.click();

    /** @type {HTMLInputElement} */
    const fileInput = await waitForElement('input[name="file"][accept^="image"]');

    const file = new File([blob], 'image', { type: blob.type });
    const container = new DataTransfer();
    container.items.add(file);
    fileInput.files = container.files;
    fileInput.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));

    const img = await waitForElement('img[src^="blob"][alt]');

    const text = img.getAttribute('alt');
    return text || '';
  }

  document.title = '🟠 ocr';

  window.addEventListener('load', () => {
    document.title = 'ocr';
  });

  chrome.runtime.onMessage.addListener((/** @type {Message} */ message, _, sendResponse) => {
    switch (message.what) {
      case 'ocr': {
        ocr(message.dataUri)
          .then((result) => {
            sendResponse(result);
          })
          .catch((error) => {
            console.error(error);
            sendResponse(null);
          });

        return true;
      }
      default: {
        break;
      }
    }
  });

  chrome.runtime.connect({ name: 'keep-alive' });
})();
