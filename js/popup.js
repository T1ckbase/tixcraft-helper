const form = /** @type {HTMLFormElement} */ (document.querySelector('form'));
const toggleCheckbox = /** @type {HTMLInputElement} */ (document.querySelector('input#toggle-checkbox'));

async function saveSettings() {
  /** @type {Record<string, any>} */
  const settings = {};
  for (const element of form.elements) {
    const el = /** @type {HTMLInputElement | HTMLSelectElement} */ (element);
    if (!el.name) continue;

    switch (el.type) {
      case 'checkbox':
        settings[el.name] = el.checked;
        break;
      case 'radio':
        if (el.checked) {
          settings[el.name] = el.value;
        }
        break;
      default:
        settings[el.name] = el.value;
        break;
    }
  }
  await chrome.storage.local.set({ settings });
}

async function loadSettings() {
  const data = await chrome.storage.local.get('settings');
  /** @type {Record<string, any>} */
  const settings = data['settings'];
  if (!settings) return;

  for (const key in settings) {
    const field = form.elements.namedItem(key);
    if (!field) continue;

    const value = settings[key];

    if (field instanceof RadioNodeList) {
      field.value = value;
    } else {
      const el = /** @type {HTMLInputElement | HTMLSelectElement} */ (field);
      switch (el.type) {
        case 'checkbox':
          el.checked = Boolean(value);
          break;
        default:
          el.value = value;
          break;
      }
    }
  }
}

form.addEventListener('change', () => {
  saveSettings();
});

loadSettings();

chrome.runtime.sendMessage(/** @type {Message} */ ({ what: 'getStatus' })).then((/** @type {boolean} */ isRunning) => {
  toggleCheckbox.checked = isRunning;
});

toggleCheckbox.addEventListener('change', () => {
  chrome.runtime.sendMessage(/** @type {Message} */ ({ what: 'setStatus', start: toggleCheckbox.checked }));
});

// document.querySelector('#create-captcha-solver').addEventListener('click', (ev) => {
//   chrome.runtime.sendMessage({
//     what: 'createCaptchaSolver',
//     data: 5,
//   });
// });
//
// /** @type {HTMLInputElement} */
// (document.querySelector('#auto-solve-captcha')).addEventListener('change', async function () {
//   /** @type {HTMLButtonElement} */
//   const createCaptchaSolverButton = document.querySelector('#create-captcha-solver');
//   createCaptchaSolverButton.disabled = !this.checked;
//   !this.checked && (await chrome.runtime.sendMessage({ what: 'removeCaptchaSolver' }));
// });
//
// // save settings
// document.querySelector('form').addEventListener('change', (ev) => {
//   const autoCheckTerms = /** @type {HTMLInputElement} */ (document.querySelector('#auto-check-terms')).checked;
//   const autoSolveCaptcha = /** @type {HTMLInputElement} */ (document.querySelector('#auto-solve-captcha')).checked;
//   // console.log(autoCheckTerms, autoSolveCaptcha);
//
//   const settings = {
//     autoCheckTerms: autoCheckTerms,
//     autoSolveCaptcha: autoSolveCaptcha,
//   };
//
//   chrome.storage.local.set(settings);
// });
//
// // load settings
// chrome.storage.local.get().then((settings) => {
//   /** @type {HTMLInputElement} */ (document.querySelector('#auto-check-terms')).checked = settings.autoCheckTerms ?? true;
//   /** @type {HTMLInputElement} */ (document.querySelector('#auto-solve-captcha')).checked = settings.autoSolveCaptcha ?? true;
//   /** @type {HTMLButtonElement} */ (document.querySelector('#create-captcha-solver')).disabled = !(settings.autoSolveCaptcha ?? true);
// });
