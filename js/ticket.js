(async () => {
  /**
   * @param {Blob} blob
   * @returns {Promise<string>}
   */
  function blobToDataUri(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(/** @type {string} */ (reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  const data = await chrome.storage.local.get('settings');
  /** @type {Settings} */
  const settings = data['settings'];
  if (!settings) return;

  document.addEventListener('DOMContentLoaded', async () => {
    if (Number(settings.ticketQuantity) > 0) {
      /** @type {HTMLSelectElement | null} */
      const select = document.querySelector('#ticketPriceList select'); // TODO: 可能有多個
      if (select) {
        select.value = settings.ticketQuantity;
        select.dispatchEvent(new Event('change', { bubbles: true, cancelable: true }));
      } else {
        console.error('WTH');
      }
    }

    if (settings.autoCheckTerms) {
      // check terms
      /** @type {HTMLInputElement | null} */
      const agreeInput = document.querySelector('input#TicketForm_agree');
      if (agreeInput) {
        agreeInput.checked = true;
        agreeInput.dispatchEvent(new Event('input', { bubbles: true, cancelable: true }));
        agreeInput.addEventListener('input', function () {
          this.checked = true;
        });
      } else {
        console.error('WTH');
      }
    }

    if (settings.autoSolveCaptcha) {
      console.log('solving captcha...');
      const dataUris = await Promise.all(
        Array.from({ length: 5 }, async () => {
          const res = await fetch('https://tixcraft.com/ticket/captcha', { cache: 'no-store' });
          const blob = await res.blob();
          return blobToDataUri(blob);
        }),
      );

      chrome.runtime
        .sendMessage(
          /** @type {Message} */ ({
            what: 'solveCaptcha',
            dataUris,
          }),
        )
        .then((/** @type {string} */ code) => {
          /** @type {HTMLInputElement | null} */
          const verifyCodeInput = document.querySelector('input#TicketForm_verifyCode');
          if (verifyCodeInput) {
            if (document.activeElement !== verifyCodeInput) {
              verifyCodeInput.value = code;
            }
          } else {
            console.error('WTH');
          }
          console.log(code);
        });
    }
  });
})();
