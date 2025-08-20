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

const title = 'Captcha Solver';

/**
 * @param {string} base64Image
 * @returns {Promise<string | null>}
 */
async function solveCaptcha(base64Image) {
  const blob = await (await fetch(base64Image)).blob();

  document.querySelector('button[aria-label="Clear image"]')?.click();

  /** @type {HTMLInputElement} */
  const fileInput = await waitForElement(() => document.querySelector('input[name="file"][accept*="image"]')).catch((error) => {
    console.log(error);
    return null;
  });
  if (!fileInput) {
    return null;
  }

  const file = new File([blob], 'image.png', { type: blob.type });
  const container = new DataTransfer();
  container.items.add(file);
  fileInput.files = container.files;
  fileInput.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));

  const img = await waitForElement(() => document.querySelector('img[src*="blob"][alt]')).catch((error) => {
    console.log(error);
    return null;
  });
  if (!img) {
    return null;
  }

  const text = img.getAttribute('alt');
  return text;
}

document.title = `🟠 ${title}`;

window.addEventListener('load', (ev) => {
  document.title = title;
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  switch (message.what) {
    case 'solveCaptcha': {
      // document.querySelector('button[aria-label="Clear image"]')?.click(); // clear image

      // waitForElement('img[src*="blob"][alt]')
      // .then(element => {
      //     const text = element.getAttribute('alt');
      //     sendResponse(text);
      // })
      // .catch(error => {
      //     console.error('Error:', error);
      //     sendResponse(null);
      // });

      // waitForElement('input[name="file"][accept*="image"]')
      // .then((/** @type {HTMLInputElement} */ fileInput) => {
      //     fetch(message.data) // base64 image
      //     .then(response => response.blob())
      //     .then(blob => {
      //         const file = new File([blob], 'image.png', { type: blob.type });
      //         const container = new DataTransfer();
      //         container.items.add(file);
      //         fileInput.files = container.files;
      //         fileInput.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
      //     })
      //     .catch(error => {
      //         console.error('Error:', error);
      //         sendResponse(null);
      //     });
      // });
      solveCaptcha(message.data)
        .then((result) => {
          sendResponse(result);
        })
        .catch((error) => {
          console.error('Error:', error);
          sendResponse(null);
        });

      return true;
    }

    default: {
      break;
    }
  }
});

chrome.runtime.connect({ name: 'foo' });
