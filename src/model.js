export const COLORS = ['blue', 'green', 'purple', 'amber', 'slate', 'rose'];
export const MAX_DEPTH = 12;
export const MAX_BYTES = 3_000_000;
const MAX_ITEMS = 1000;
const defaults = {
  theme: 'system', layout: 'cards', columns: 0, iconSize: 30, gap: 14,
  backgroundColor: '', backgroundImage: '', favicons: true,
};

export function defaultConfig() {
  return { version: 1, settings: { ...defaults }, items: [] };
}

export function validName(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 80) {
    throw new Error('Enter a name between 1 and 80 characters.');
  }
  return value.trim();
}

const hostInput = /^(?:localhost|\[[\da-f:.]+\]|[^/?#:\s]+\.[^/?#:\s.]+)(?::\d+)?(?:[/?#]|$)/iu;

export function webURL(value, allowBareHost = true) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Enter a valid website address.');
  const input = value.trim();
  if (/[\s\u0000-\u001f\u007f\\]/u.test(input)) throw new Error('Enter a valid website address.');
  const absolute = /^https?:\/\//i.test(input);
  if (!absolute && (!allowBareHost || !hostInput.test(input))) {
    throw new Error('Enter an HTTP or HTTPS website address.');
  }
  let url;
  try {
    url = new URL(absolute ? input : 'https://' + input);
  } catch {
    throw new Error('Enter a valid website address.');
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || !url.hostname || url.href.length > 2048) {
    throw new Error('Enter an HTTP or HTTPS address without a username or password.');
  }
  return url.href;
}

export function searchDestination(value) {
  const input = value.trim();
  if (!input) return '';
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(input) || /^(?:https?|javascript|data|file|blob|chrome|about|intent|vbscript):/i.test(input) ||
      (!/\s/u.test(input) && hostInput.test(input))) return webURL(input);
  return 'https://www.google.com/search?' + new URLSearchParams({ q: input });
}

function safeImage(value, maxLength) {
  if (value === '') return value;
  if (typeof value !== 'string' || value.length > maxLength ||
      !/^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/|webp;base64,UklGR)[A-Za-z0-9+/]*={0,2}$/u.test(value)) {
    throw new Error('A custom image is invalid or too large.');
  }
  return value;
}

function integer(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error('A grid setting is outside its supported range.');
  return value;
}

export function validateConfig(config) {
  if (!config || config.version !== 1 || !Array.isArray(config.items) || !config.settings ||
      typeof config.settings !== 'object' || Array.isArray(config.settings)) {
    throw new Error('This file is not a supported Start configuration.');
  }
  const settings = { ...defaults, ...config.settings };
  if (!['system', 'light', 'dark'].includes(settings.theme) ||
      !['cards', 'compact'].includes(settings.layout) || typeof settings.favicons !== 'boolean' ||
      typeof settings.backgroundColor !== 'string' ||
      (settings.backgroundColor !== '' && !/^#[\da-f]{6}$/i.test(settings.backgroundColor))) {
    throw new Error('An appearance setting is invalid.');
  }
  const ids = new Set();
  function readItem(item, depth) {
    if (!item || depth > MAX_DEPTH || ids.size >= MAX_ITEMS) {
      throw new Error('Configuration exceeds 1,000 items or 12 levels.');
    }
    if (typeof item.id !== 'string' || !/^[a-z\d_-]{1,80}$/i.test(item.id) || ids.has(item.id)) {
      throw new Error('An item identifier is invalid or duplicated.');
    }
    ids.add(item.id);
    const common = { id: item.id, kind: item.kind, name: validName(item.name), icon: safeImage(item.icon ?? '', 120_000) };
    if (item.kind === 'shortcut') return { ...common, url: webURL(item.url, false) };
    if (item.kind === 'folder' && Array.isArray(item.children) && COLORS.includes(item.color)) {
      return { ...common, color: item.color, children: item.children.map(child => readItem(child, depth + 1)) };
    }
    throw new Error('An item has an unknown type or invalid folder settings.');
  }
  return {
    version: 1,
    settings: {
      theme: settings.theme, layout: settings.layout, favicons: settings.favicons,
      columns: integer(settings.columns, 0, 6), iconSize: integer(settings.iconSize, 24, 64),
      gap: integer(settings.gap, 8, 32), backgroundColor: settings.backgroundColor,
      backgroundImage: safeImage(settings.backgroundImage, 1_900_000),
    },
    items: config.items.map(item => readItem(item, 1)),
  };
}

export function parseConfig(text) {
  if (text.length > MAX_BYTES) throw new Error('The configuration exceeds 3 MB.');
  let value;
  try { value = JSON.parse(text); } catch { throw new Error('The file does not contain valid JSON.'); }
  return validateConfig(value);
}

export function findItem(items, id, parents = []) {
  for (const item of items) {
    if (item.id === id) return { item, siblings: items, parents };
    if (item.kind === 'folder') {
      const located = findItem(item.children, id, [...parents, item]);
      if (located) return located;
    }
  }
  return null;
}

export function moveItem(items, sourceId, targetId, placement) {
  const source = findItem(items, sourceId);
  const target = targetId ? findItem(items, targetId) : null;
  if (!source || (targetId && !target) || sourceId === targetId ||
      target?.parents.some(parent => parent.id === sourceId)) return false;
  if (placement === 'inside' && target && target.item.kind !== 'folder') return false;
  if (placement !== 'inside' && !target) return false;
  const destination = placement === 'inside' ? (target?.item.children ?? items) : target.siblings;
  source.siblings.splice(source.siblings.indexOf(source.item), 1);
  const index = placement === 'inside' ? destination.length :
    destination.indexOf(target.item) + Number(placement === 'after');
  destination.splice(index, 0, source.item);
  return true;
}

export function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), byte => byte.toString(16).padStart(2, '0')).join('');
}
