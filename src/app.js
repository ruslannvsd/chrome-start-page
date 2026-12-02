import { defaultConfig, findItem, MAX_BYTES, moveItem, newId, parseConfig, searchDestination, validName, webURL } from './model.js';
import { createStore } from './store.js';
import { icon, readImage } from './icons.js';
import { setupDrag } from './drag.js';

const $ = selector => document.querySelector(selector);
const grid = $('#grid');
const modal = $('#modal');
const content = $('#dialog-content');
const appearance = matchMedia('(prefers-color-scheme: dark)');
const storageKey = 'start:config:' + new URL('../', import.meta.url).pathname;
const store = createStore(storageKey);
let { config, warning, recovery } = store.load();
let organizing = false;
let statusTimer;
let busy = false;
let returnFocus;
let modalVersion = 0;

function make(tag, classes, label) {
  const element = document.createElement(tag);
  if (classes) element.className = classes;
  if (label !== undefined) element.textContent = label;
  return element;
}

function labelIcon(control, label) {
  control.setAttribute('aria-label', label);
  control.title = label;
}

function button(label, action, symbol, classes = 'icon-button') {
  const control = make('button', classes);
  control.type = 'button';
  labelIcon(control, label);
  control.append(icon(symbol));
  if (action) control.addEventListener('click', action);
  return control;
}

function feedback(element, message, symbol) {
  element.title = message;
  element.replaceChildren(icon(symbol), make('span', 'visually-hidden', message));
}

function notify(message, symbol = 'check') {
  const status = $('#status');
  clearTimeout(statusTimer);
  feedback(status, message, symbol);
  statusTimer = setTimeout(() => { status.replaceChildren(); status.removeAttribute('title'); }, 4000);
}

function currentFolder() {
  const id = new URLSearchParams(location.hash.slice(1)).get('folder');
  const found = id && findItem(config.items, id);
  return found?.item.kind === 'folder' ? found : null;
}

function openFolder(id) {
  history.pushState(null, '', id ? '#folder=' + encodeURIComponent(id) : location.pathname + location.search);
  render();
  $('#collection-title').focus({ preventScroll: true });
}

function applyTheme() {
  const theme = config.settings.theme === 'system' ? (appearance.matches ? 'dark' : 'light') : config.settings.theme;
  document.documentElement.dataset.theme = theme;
  $('meta[name="theme-color"]').content = theme === 'dark' ? '#090b10' : '#e7ebf2';
}

function sizeGrid() {
  const { gap, columns } = config.settings;
  const fit = Math.max(1, Math.floor((grid.clientWidth + gap) / (132 + gap)));
  grid.style.setProperty('--columns', Math.min(fit, columns || 3));
}

function applySettings() {
  applyTheme();
  const { gap, iconSize, layout, backgroundColor, backgroundImage } = config.settings;
  grid.style.setProperty('--gap', gap + 'px');
  grid.style.setProperty('--icon-size', iconSize + 'px');
  grid.classList.toggle('compact', layout === 'compact');
  document.body.classList.toggle('custom-color', Boolean(backgroundColor));
  document.body.style.setProperty('--custom-background', backgroundColor);
  document.body.classList.toggle('wallpaper', Boolean(backgroundImage));
  const image = $('#wallpaper');
  if (backgroundImage) image.setAttribute('src', backgroundImage);
  else image.removeAttribute('src');
  image.hidden = !backgroundImage;
  sizeGrid();
}

function tileIcon(item) {
  const holder = make('span', 'tile-icon');
  holder.setAttribute('aria-hidden', 'true');
  holder.append(icon(item.kind === 'folder' ? 'folder' : 'globe'));
  const url = item.kind === 'shortcut' ? new URL(item.url) : null;
  const source = item.icon || (config.settings.favicons && url?.protocol === 'https:' ? url.origin + '/favicon.ico' : '');
  if (source) {
    const image = make('img');
    image.alt = '';
    image.referrerPolicy = 'no-referrer';
    image.decoding = 'async';
    image.addEventListener('load', () => holder.replaceChildren(image), { once: true });
    image.src = source;
  }
  return holder;
}

function tile(item) {
  const card = make('article', 'card');
  card.dataset.id = item.id;
  card.dataset.kind = item.kind;
  card.dataset.color = item.color ?? 'slate';

  const folder = item.kind === 'folder';
  const action = make(folder ? 'button' : 'a', 'tile-action');
  if (folder) {
    action.type = 'button';
    action.addEventListener('click', () => openFolder(item.id));
  } else action.href = item.url;
  labelIcon(action, folder ? 'Open ' + item.name : item.name);
  action.append(tileIcon(item));

  const tools = make('div', 'card-tools');
  if (organizing) tools.append(button('Move ' + item.name, () => moveMenu(item), 'grip', 'icon-button drag-handle'));
  const more = button('Options for ' + item.name, () => itemMenu(item), 'more');
  more.setAttribute('aria-haspopup', 'dialog');
  tools.append(more);
  card.addEventListener('contextmenu', event => {
    if (event.target.closest('.drag-handle')) { event.preventDefault(); return; }
    event.preventDefault();
    itemMenu(item);
  });
  card.append(action, tools);
  return card;
}

function render() {
  cancelDrag();
  const current = currentFolder();
  const crumbs = $('#breadcrumbs');
  crumbs.replaceChildren();
  crumbs.hidden = !current;
  if (current) {
    for (const entry of [{ id: '', name: 'Home' }, ...current.parents]) {
      const crumb = button(entry.name, () => openFolder(entry.id), entry.id ? 'folder' : 'home');
      if (entry.id) {
        crumb.dataset.color = entry.color;
        crumb.replaceChildren(tileIcon(entry));
      }
      crumb.dataset.destination = entry.id;
      crumbs.append(crumb, icon('chevron'));
    }
    const location = make('span', 'current-folder');
    location.setAttribute('aria-current', 'location');
    location.setAttribute('aria-label', current.item.name);
    location.title = current.item.name;
    location.dataset.color = current.item.color;
    location.append(tileIcon(current.item));
    crumbs.append(location);
  }
  $('#collection-title').textContent = current?.item.name ?? 'Shortcuts';
  grid.replaceChildren(...(current?.item.children ?? config.items).map(tile));
  $('#organize').replaceChildren(icon(organizing ? 'check' : 'organize'));
  labelIcon($('#organize'), organizing ? 'Done' : 'Organize');
  $('#organize').setAttribute('aria-pressed', organizing);
  document.body.classList.toggle('organizing', organizing);
  $('#organize-help').hidden = !organizing;
  if (warning) feedback($('#storage-warning'), warning, 'warning');
  $('#storage-warning').hidden = !warning;
  applySettings();
}

function commit(candidate, replace = false) {
  if (recovery && !replace) throw new Error('Import a backup or restore defaults before making changes.');
  config = store.save(candidate);
  warning = '';
  recovery = false;
  render();
}

function showDialog(title, node, symbol) {
  if (busy) return;
  if (!modal.open) returnFocus = document.activeElement;
  ++modalVersion;
  $('#dialog-title').textContent = title;
  $('#dialog-symbol').replaceChildren(icon(symbol));
  $('#dialog-symbol').title = title;
  content.replaceChildren(node);
  const context = content.querySelector('#dialog-context');
  if (context) modal.setAttribute('aria-describedby', context.id);
  else modal.removeAttribute('aria-describedby');
  for (const control of content.querySelectorAll('[data-icon]')) {
    control.prepend(icon(control.dataset.icon));
  }
  for (const input of content.querySelectorAll('.file-field input')) {
    input.addEventListener('change', () => {
      const label = input.closest('label');
      label.querySelector('svg').replaceWith(icon(input.files.length ? 'check' : label.dataset.icon));
    });
  }
  if (!modal.open) modal.showModal();
  const first = content.querySelector('[autofocus], input:not([type="hidden"]), select, button');
  first?.focus();
}

function closeDialog() {
  if (modal.open) modal.close();
}

modal.addEventListener('close', () => {
  ++modalVersion;
  busy = false;
  $('#close-modal').disabled = false;
  if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
  else $('#add').focus({ preventScroll: true });
});
modal.addEventListener('cancel', event => { if (busy) event.preventDefault(); });

function submit(form, action) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    const version = modalVersion;
    const error = form.querySelector('.form-error');
    const submitButton = form.querySelector('[type="submit"]');
    error.hidden = true;
    const data = new FormData(form);
    busy = true;
    submitButton.disabled = true;
    $('#close-modal').disabled = true;
    try {
      const { candidate, message, replace } = await action(data);
      if (version !== modalVersion || !modal.open) return;
      commit(candidate, replace);
      closeDialog();
      notify(message);
    } catch (problem) {
      feedback(error, problem.message, 'warning');
      error.hidden = false;
    } finally {
      if (version === modalVersion) {
        busy = false;
        submitButton.disabled = false;
        $('#close-modal').disabled = false;
      }
    }
  });
}

function choose(title, options, symbol) {
  const list = make('div', 'choice-list');
  for (const option of options) {
    const item = button(option.label, option.action, option.symbol,
      option.danger ? 'icon-button danger' : 'icon-button');
    if (option.folder) {
      item.dataset.color = option.folder.color;
      item.replaceChildren(tileIcon(option.folder));
    }
    list.append(item);
  }
  showDialog(title, list, symbol);
}

function editItem(kind, original) {
  const form = $('#editor-template').content.firstElementChild.cloneNode(true);
  const name = form.elements.namedItem('label');
  const url = form.elements.namedItem('url');
  const color = form.elements.namedItem('color');
  const folder = kind === 'folder';
  form.querySelector('[data-shortcut]').hidden = url.disabled = folder;
  form.querySelector('[data-folder]').hidden = color.disabled = !folder;
  form.querySelector('[data-remove]').hidden = !original?.icon;
  name.value = original?.name ?? '';
  url.value = original?.url ?? '';
  color.value = original?.color ?? 'blue';
  const folderId = currentFolder()?.item.id;
  submit(form, async data => {
    const candidate = structuredClone(config);
    const siblings = original ? findItem(candidate.items, original.id)?.siblings :
      (folderId ? findItem(candidate.items, folderId)?.item.children : candidate.items);
    if (!siblings) throw new Error('This location is no longer available.');
    const label = validName(data.get('label'));
    const address = folder ? '' : webURL(data.get('url'));
    const file = data.get('icon');
    const customIcon = file?.size ? await readImage(file, 128, 120_000) :
      (data.has('removeIcon') ? '' : original?.icon ?? '');
    const item = { id: original?.id ?? newId(), kind, name: label, icon: customIcon };
    if (folder) Object.assign(item, { color: data.get('color'), children: original?.children ?? [] });
    else item.url = address;
    if (original) siblings.splice(siblings.findIndex(entry => entry.id === item.id), 1, item);
    else siblings.push(item);
    return { candidate, message: original ? 'Changes saved' : folder ? 'Folder added' : 'Shortcut added' };
  });
  showDialog(original ? (folder ? 'Edit folder' : 'Edit shortcut') : (folder ? 'New folder' : 'New shortcut'), form, original ? 'edit' : folder ? 'folderAdd' : 'link');
  name.focus();
}

function addMenu() {
  choose('Add to ' + (currentFolder()?.item.name ?? 'Shortcuts'), [
    { label: 'New shortcut', symbol: 'link', action: () => editItem('shortcut') },
    { label: 'New folder', symbol: 'folderAdd', action: () => editItem('folder') },
  ], 'plus');
}

function confirmChange(title, description, label, action) {
  const form = make('form', 'dialog-form');
  const explanation = make('p', 'visually-hidden', description);
  explanation.id = 'dialog-context';
  const error = make('p', 'form-error');
  error.hidden = true;
  error.setAttribute('role', 'alert');
  const actions = make('div', 'dialog-actions');
  const confirm = button(label, null, label === 'Delete' ? 'trash' : 'reset', 'icon-button danger');
  confirm.title = label + '. ' + description;
  confirm.type = 'submit';
  actions.append(button('Cancel', closeDialog, 'close'), confirm);
  form.append(explanation, error, actions);
  submit(form, action);
  showDialog(title, form, 'warning');
}

function itemMenu(item) {
  if (modal.open) return;
  choose(item.name, [
    { label: 'Edit', symbol: 'edit', action: () => editItem(item.kind, item) },
    { label: 'Move', symbol: 'move', action: () => moveMenu(item) },
    { label: 'Delete', symbol: 'trash', danger: true, action: () => {
      confirmChange('Delete ' + item.name + '?', item.kind === 'folder' && item.children.length ?
        'This deletes the folder and everything inside it.' : 'This removes the item from Start.', 'Delete', () => {
        const candidate = structuredClone(config);
        const location = findItem(candidate.items, item.id);
        if (!location) throw new Error('This item is no longer available.');
        location.siblings.splice(location.siblings.indexOf(location.item), 1);
        return { candidate, message: 'Item deleted' };
      });
    } },
  ], item.kind === 'folder' ? 'folder' : 'globe');
}

function move(source, target, placement) {
  const candidate = structuredClone(config);
  try {
    if (!moveItem(candidate.items, source, target, placement)) throw new Error('This item cannot be moved there.');
    commit(candidate);
    closeDialog();
    notify('Item moved');
  } catch (error) {
    if (modal.open) {
      const message = content.querySelector('.form-error') ?? make('p', 'form-error');
      message.setAttribute('role', 'alert');
      feedback(message, error.message, 'warning');
      content.append(message);
    } else notify(error.message, 'warning');
  }
}

function moveMenu(item) {
  const { siblings, parents } = findItem(config.items, item.id);
  const options = [];
  const index = siblings.indexOf(item);
  if (index > 0) options.push({ label: 'Move one position earlier', symbol: 'up', action: () => move(item.id, siblings[index - 1].id, 'before') });
  if (index + 1 < siblings.length) options.push({ label: 'Move one position later', symbol: 'down', action: () => move(item.id, siblings[index + 1].id, 'after') });
  const home = { label: 'Move to Home', symbol: 'home', action: () => move(item.id, '', 'inside') };
  if (parents.length) options.push(home);
  function addFolders(items, names) {
    for (const entry of items) {
      if (entry.kind !== 'folder' || entry.id === item.id) continue;
      const path = [...names, entry.name];
      if (entry.children !== siblings) options.push({ label: 'Move to ' + path.join(' / '), symbol: 'folder', folder: entry, action: () => move(item.id, entry.id, 'inside') });
      addFolders(entry.children, path);
    }
  }
  addFolders(config.items, []);
  if (!options.length) options.push({ label: 'Close', symbol: 'close', action: closeDialog });
  choose('Move ' + item.name, options, 'move');
}

function download() {
  const blob = new Blob([JSON.stringify(config, null, 2)], { type: 'application/json' });
  // Keep exported backups under the same byte limit as imports.
  const file = blob.size <= MAX_BYTES ? blob : new Blob([JSON.stringify(config)], { type: 'application/json' });
  const url = URL.createObjectURL(file);
  const link = make('a');
  link.href = url;
  link.download = 'start-configuration.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  notify('Configuration exported');
}

function importMenu() {
  const form = make('form', 'dialog-form');
  const label = make('label', 'file-field');
  label.dataset.icon = 'file';
  label.title = 'Configuration file';
  const input = make('input');
  input.type = 'file';
  input.setAttribute('aria-label', 'Configuration file');
  input.name = 'file';
  input.accept = '.json,application/json';
  input.required = true;
  label.append(input);
  const error = make('p', 'form-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const accept = button('Replace configuration', null, 'check', 'primary icon-button');
  accept.type = 'submit';
  const explanation = make('p', 'visually-hidden', 'Import replaces your current shortcuts, folders and settings.');
  explanation.id = 'dialog-context';
  accept.title = 'Replace configuration. ' + explanation.textContent;
  const actions = make('div', 'dialog-actions');
  actions.append(accept);
  form.append(explanation, label, error, actions);
  submit(form, async data => {
    const file = data.get('file');
    if (!file?.size || file.size > MAX_BYTES) throw new Error('Choose a Start JSON backup under 3 MB.');
    return { candidate: parseConfig(await file.text()), message: 'Configuration imported', replace: true };
  });
  showDialog('Import configuration', form, 'upload');
}

function settings() {
  const template = $('#settings-template').content.cloneNode(true);
  const form = template.querySelector('form');
  const values = config.settings;
  for (const name of ['theme', 'layout', 'columns', 'iconSize', 'gap']) form.elements.namedItem(name).value = values[name];
  form.elements.backgroundColor.value = values.backgroundColor || '#e7eeff';
  form.elements.backgroundColor.addEventListener('input', () => { form.elements.customColor.checked = true; });
  form.elements.customColor.checked = Boolean(values.backgroundColor);
  form.elements.removeImage.closest('label').hidden = !values.backgroundImage;
  form.elements.favicons.checked = values.favicons;
  submit(form, async data => {
    const candidate = structuredClone(config);
    const image = data.get('image');
    const backgroundImage = image?.size ? await readImage(image, 1600, 1_900_000) :
      (data.has('removeImage') ? '' : values.backgroundImage);
    Object.assign(candidate.settings, {
      theme: data.get('theme'), layout: data.get('layout'), columns: Number(data.get('columns')),
      iconSize: Number(data.get('iconSize')), gap: Number(data.get('gap')),
      backgroundColor: data.has('customColor') ? data.get('backgroundColor') : '',
      backgroundImage, favicons: data.has('favicons'),
    });
    return { candidate, message: 'Settings saved' };
  });
  template.querySelector('[data-action="export"]').addEventListener('click', download);
  template.querySelector('[data-action="import"]').addEventListener('click', importMenu);
  template.querySelector('[data-action="reset"]').addEventListener('click', () => {
    confirmChange('Restore defaults?', 'This replaces your shortcuts, folders and settings with an empty page and default appearance.', 'Restore defaults', () =>
      ({ candidate: defaultConfig(), message: 'Defaults restored', replace: true }));
  });
  showDialog('Settings', template, 'settings');
}

const cancelDrag = setupDrag(grid, move);
new ResizeObserver(sizeGrid).observe(grid);
appearance.addEventListener('change', applyTheme);
window.addEventListener('hashchange', render);
window.addEventListener('storage', event => {
  if (event.key !== storageKey && event.key !== null) return;
  const editing = modal.open;
  if (editing) {
    ++modalVersion;
    closeDialog();
  }
  ({ config, warning, recovery } = store.load());
  render();
  if (editing) notify('Configuration changed in another tab. Reopen the editor to continue.');
});

$('#add').append(icon('plus'));
$('#add').addEventListener('click', addMenu);
$('#organize').addEventListener('click', () => { organizing = !organizing; render(); });
for (const [id, name, action] of [
  ['settings', 'settings', settings], ['close-modal', 'close', closeDialog],
  ['search-button', 'search'], ['go-button', 'arrow'],
]) {
  const control = $('#' + id);
  control.append(icon(name));
  if (action) control.addEventListener('click', action);
}
$('#search-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    const destination = searchDestination($('#search').value);
    if (destination) location.assign(destination);
  } catch (error) {
    notify(error.message, 'warning');
  }
});

render();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline cache unavailable:', error));
}
