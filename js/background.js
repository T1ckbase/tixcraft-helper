/**
 * @template T
 * @param {T[]} array
 * @returns {T}
 */
function mostFrequent(array) {
  return Array.from(new Set(array)).reduce((prev, curr) => (array.filter((el) => el === curr).length > array.filter((el) => el === prev).length ? curr : prev));
}

/**
 * @param {boolean} isRunning
 */
async function setBadge(isRunning) {
  await chrome.action.setBadgeText({
    text: ' ',
  });
  await chrome.action.setBadgeBackgroundColor({ color: isRunning ? '#00FF00' : '#FF0000' });
}

async function unregisterContentScripts() {
  await chrome.scripting.unregisterContentScripts({ ids: [/* 'detail', */ 'ticket'] }).catch(() => {});
}

async function registerContentScripts() {
  await unregisterContentScripts();
  await chrome.scripting.registerContentScripts([
    // {
    //   id: 'detail',
    //   js: ['js/detail.js'],
    //   matches: ['*://tixcraft.com/activity/detail/*'],
    //   runAt: 'document_end',
    // },
    {
      id: 'ticket',
      js: ['js/ticket.js'],
      matches: ['*://tixcraft.com/ticket/ticket/*'],
      runAt: 'document_start',
    },
  ]);
}

class CaptchaSolver {
  /** @type {chrome.tabs.Tab[]} */
  tabs = [];

  /**
   * @param {number} n
   * @returns {Promise<chrome.tabs.Tab[]>}
   */
  async create(n) {
    await this.remove();
    for (let i = 0; i < n; i++) {
      const tab = await chrome.tabs.create({
        url: 'https://translate.google.com/?hl=en&sl=en&tl=et&op=images#ocr',
        active: false,
        // pinned: true
      });
      await chrome.tabs.update(tab.id, {
        autoDiscardable: false,
      });
      this.tabs.push(tab);
    }
    return this.tabs;
  }

  async remove() {
    const tabs = await chrome.tabs.query({ url: '*://translate.google.com/*', title: 'ocr' });
    if (!tabs.length) {
      return;
    }
    const ids = tabs.map((tab) => tab.id).filter((id) => typeof id === 'number');
    await chrome.tabs.remove(ids); // .catch((e) => void e);
    this.tabs = [];
  }

  /**
   * @param {string[]} dataUris
   * @return {Promise<string>}
   */
  async solve(dataUris) {
    if (!this.tabs || !this.tabs.length) {
      throw new Error('No tabs found');
    }
    if (this.tabs.length !== dataUris.length) {
      throw new Error(`WTH ${this.tabs.length} ${dataUris.length}`);
    }

    const results = await Promise.all(
      this.tabs.map(async (tab, i) => {
        if (typeof tab.id !== 'number') throw new Error('Not ready');
        const dataUri = dataUris[i];
        /** @type {string | null} */
        const result = await chrome.tabs.sendMessage(tab.id, /** @type {Message} */ ({ what: 'ocr', dataUri }));
        if (typeof result !== 'string') return null;
        const text = result.replace(/\s+/g, '').toLowerCase();
        return text.length === 4 ? text : null;
      }),
    );

    const filtered = results.filter((v) => typeof v === 'string');
    if (filtered.length === 0) throw new Error('WTH');
    return mostFrequent(filtered);

    // /** @type {Promise<string>[]} */
    // const promises = this.tabs.map(async (tab) => {
    //   const response = await fetch('https://tixcraft.com/ticket/captcha', { cache: 'no-store' });
    //   const blob = await response.blob();
    //   const base64Image = await blobToBase64(blob);
    //   const result = await chrome.tabs.sendMessage(tab.id, { what: 'solveCaptcha', data: base64Image });
    //   return typeof result === 'string' && result.replace(/ /g, '').length === 4 ? result.replace(/ /g, '').toLocaleLowerCase() : null;
    // });

    // /**@type {Array<string | null>}*/
    // let results = await Promise.all(promises);
    // console.log(results);
    // results = results.filter((item) => typeof item === 'string');
    // return results.length ? mostFrequent(results) : null;
  }
}

let isRunning = false;
setBadge(isRunning);

chrome.runtime.onMessage.addListener((/** @type {Message} */ message, _, sendResponse) => {
  // console.log(message);
  switch (message.what) {
    case 'getStatus':
      sendResponse(isRunning);
      break;
    case 'setStatus': {
      if (message.start) {
        isRunning = true;
        setBadge(isRunning);
        captchaSolver.create(5).then(async (tabs) => {
          await registerContentScripts();
          sendResponse(tabs);
        });
      } else {
        isRunning = false;
        setBadge(isRunning);
        captchaSolver.remove().then(async () => {
          await unregisterContentScripts();
          sendResponse();
        });
      }
      return true;
    }
    case 'solveCaptcha': {
      const before = Date.now();
      captchaSolver.solve(message.dataUris).then((result) => {
        sendResponse(result);
        const after = Date.now();
        console.log('duration:', after - before);
      });
      return true;
    }
    default:
      break;
  }
  return;
});

chrome.runtime.onConnect.addListener((port) => {
  // port.onMessage.addListener
  port.onDisconnect.addListener(() => {
    isRunning = false;
    setBadge(isRunning);
    unregisterContentScripts();
    captchaSolver.remove();
  });
});

const captchaSolver = new CaptchaSolver();

// close old tabs
captchaSolver.remove();
