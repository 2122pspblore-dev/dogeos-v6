import { mango } from './of.js';
import whitelist from '/src/data/whitelist.json';
import appsData from '/src/data/apps.json';

const normalizeInput = (input, engine) => {
  const trimmed = String(input || '').trim();
  if (!trimmed) return '';

  const isUrl =
    /^https?:\/\//i.test(trimmed) ||
    /^[\w-]+\.[\w.-]+(?::\d+)?(?:[/?#]|$)/i.test(trimmed) ||
    trimmed.startsWith('localhost');

  if (isUrl) {
    try {
      return new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`).href;
    } catch {
      return '';
    }
  }

  return engine + encodeURIComponent(trimmed);
};

const scramjetHosts = new Set([
  ...whitelist,
  ...Object.values(appsData.games || {}).flatMap((category) =>
    category
      .filter((game) => game.url && !game.local)
      .map((game) => {
        try {
          return new URL(/^https?:\/\//i.test(game.url) ? game.url : `https://${game.url}`)
            .hostname.toLowerCase().replace(/^www\./, '');
        } catch {
          return null;
        }
      })
      .filter(Boolean),
  ),
]);

const isScramjetHost = (hostname) => {
  const normalized = hostname.toLowerCase().replace(/^www\./, '');
  return [...scramjetHosts].some((host) =>
    normalized === host || normalized.endsWith(`.${host}`),
  );
};

/**
 * Convert a search query or address into a same-origin proxy URL.
 * Decoding is used only by the browser address bar to display the real URL.
 */
export const process = (
  input,
  decode = false,
  prType = 'auto',
  engine = 'https://www.bing.com/search?q=',
) => {
  const uvPrefix = '/portal/k12/';
  const scramjetPrefix = '/ham/';

  if (decode) {
    const value = String(input || '');
    const prefix = value.includes(uvPrefix)
      ? uvPrefix
      : value.includes(scramjetPrefix)
        ? scramjetPrefix
        : null;
    if (!prefix) return value;

    const encoded = value.slice(value.indexOf(prefix) + prefix.length);
    const decoded = mango.dnc(encoded);
    return decoded.endsWith('/') ? decoded.slice(0, -1) : decoded;
  }

  const destination = normalizeInput(input, engine);
  if (!destination) return null;

  let prefix;
  if (prType === 'uv') {
    prefix = uvPrefix;
  } else if (prType === 'scr') {
    prefix = scramjetPrefix;
  } else {
    let hostname = '';
    try {
      hostname = new URL(destination).hostname;
    } catch {}
    prefix = isScramjetHost(hostname) ? scramjetPrefix : uvPrefix;
  }

  return `${location.origin}${prefix}${mango.enc(destination)}`;
};

export function openEmbed(url) {
  const win = window.open();
  if (!win) return;
  win.document.body.style.margin = '0';
  win.document.body.style.height = '100vh';
  const iframe = win.document.createElement('iframe');
  iframe.style.border = 'none';
  iframe.style.width = '100%';
  iframe.style.height = '100%';
  iframe.style.margin = '0';
  iframe.src = url;
  win.document.body.appendChild(iframe);
}
