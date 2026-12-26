// The browser's storage for what a page remembers (a view, a switch, a plan). It can be missing, blocked (cookies
// turned off, some private windows) or full, and then every access throws, the first look at `localStorage`
// included. These two never throw, so a page works without it and only forgets the choice.

/**
 * The text kept under a key, or null when there is none or the storage cannot be read.
 * @param {string} key
 * @returns {string | null}
 */
export function storedText(key) {
  try {
    return globalThis.localStorage.getItem(key);
  } catch {
    return null;
  }
}

/**
 * Keeps a text under a key, or removes the key (null). Returns whether the storage took it.
 * @param {string} key
 * @param {string | null} text
 * @returns {boolean}
 */
export function storeText(key, text) {
  try {
    if (text === null) globalThis.localStorage.removeItem(key);
    else globalThis.localStorage.setItem(key, text);
    return true;
  } catch {
    return false;
  }
}
