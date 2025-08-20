/**
 * Waits for an element to exist in the DOM, with customizable observation scope.
 *
 * @param {() => Element | null} finderFunction - A function that should return the element when found.
 * @param {object} [options] - Optional configuration.
 * @param {number} [options.timeout=5000] - The maximum time to wait in milliseconds.
 * @param {AbortSignal} [options.signal] - An AbortSignal to cancel the wait.
 * @param {Node} [options.observeTarget=document.body] - The DOM node to observe for mutations.
 * @param {MutationObserverInit} [options.observeOptions] - The options for the MutationObserver. Defaults to a robust setting.
 * @returns {Promise<Element>} A promise that resolves with the element when it's found.
 */
function waitForElement(finderFunction, options = {}) {
  // Set default options
  const {
    timeout = 5000,
    signal,
    observeTarget = document.body,
    observeOptions = {
      childList: true,
      subtree: true,
      attributes: true,
    },
  } = options;

  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(new DOMException('Aborted', 'AbortError'));
    }

    // This handles cases where the default target (document.body) isn't ready.
    if (!observeTarget) {
      if (options.observeTarget === undefined && !document.body) {
        window.addEventListener(
          'DOMContentLoaded',
          () => {
            // Re-run the entire function once the DOM is ready.
            waitForElement(finderFunction, options).then(resolve, reject);
          },
          { once: true },
        );
        return;
      }
      return reject(new Error('The provided observeTarget is not a valid DOM node.'));
    }

    let timeoutId = null;
    let observer = null;

    const cleanup = () => {
      if (observer) observer.disconnect();
      if (timeoutId) clearTimeout(timeoutId);
      signal?.removeEventListener('abort', handleAbort);
    };

    const handleAbort = () => {
      cleanup();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    // Centralized check function with error handling
    const check = () => {
      try {
        const element = finderFunction();
        if (element) {
          cleanup();
          resolve(element);
          return true; // Found
        }
      } catch (error) {
        cleanup();
        reject(error); // Reject on finder error
        return true; // Done
      }
      return false; // Not found
    };

    // 1. Initial check
    if (check()) {
      return;
    }

    // 2. Set up the observer
    observer = new MutationObserver(check); // Pass the check function directly
    observer.observe(observeTarget, observeOptions);

    // 3. Set up timeout and cancellation
    timeoutId = setTimeout(() => {
      cleanup();
      reject(new Error(`Timeout: Element not found within ${timeout}ms.`));
    }, timeout);

    signal?.addEventListener('abort', handleAbort, { once: true });
  });
}

(async () => {
  const settings = await chrome.storage.local.get();

  document.addEventListener('DOMContentLoaded', (ev) => {
    // /** @type {HTMLSelectElement | null} */
    // const select = document.querySelector('#ticketPriceList select');
    // if (select) {
    //     select.value = 3;
    //     select.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
    // }

    if (settings.autoCheckTerms) {
      // check terms
      /** @type {HTMLInputElement | null} */
      const agreeInput = document.querySelector('input#TicketForm_agree');
      if (agreeInput) {
        agreeInput.checked = true;
        agreeInput.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
        agreeInput.addEventListener('input', function (ev) {
          this.checked = true;
        });
      }
    }
  });

  if (settings.autoSolveCaptcha) {
    console.log('solving captcha...');
    chrome.runtime
      .sendMessage({
        what: 'solveCaptcha',
      })
      .then(async (code) => {
        if (!code) {
          return;
        }

        /** @type {HTMLInputElement} */
        const verifyCodeInput = await waitForElement(() => document.querySelector('input#TicketForm_verifyCode'));
        if (document.activeElement !== verifyCodeInput) {
          verifyCodeInput.value = code;
        }
        console.log(code);
      });
  }
})();
