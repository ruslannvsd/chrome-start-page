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

function button(label, action, classes, symbol) {
  const control = make('button', classes, symbol ? undefined : label);
  control.type = 'button';
  if (symbol) {
    control.append(icon(symbol));
    control.setAttribute('aria-label', label);
    control.title = label;
  }
  if (action) control.addEventListener('click', action);
  return control;
}

function notify(message) {
  const status = $('#status');
  clearTimeout(statusTimer);
  status.textContent = message;
  statusTimer = setTimeout(() => { status.textContent = ''; }, 4000);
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
  $('meta[name="theme-color"]').content = theme === 'dark' ? '#141923' : '#f5f7fb';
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
  if (item.kind === 'folder') holder.append(icon('folder'));
  else holder.textContent = Array.from(item.name)[0].toLocaleUpperCase();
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

function tileText(name, summary) {
  const text = make('span', 'tile-text');
  text.append(make('strong', '', name));
  if (summary) text.append(make('small', '', summary));
  return text;
}

function tile(item) {
  const card = make('article', 'card');
  card.dataset.id = item.id;
  card.dataset.kind = item.kind;
  card.dataset.color = item.color ?? 'slate';

  const folder = item.kind === 'folder';
  const action = folder ? button(item.name, () => openFolder(item.id), 'tile-action') : make('a', 'tile-action');
  if (!folder) action.href = item.url;
  action.setAttribute('aria-label', folder ? 'Open ' + item.name : item.name);
  const summary = folder ? (item.children.slice(0, 3).map(child => child.name).join(' · ') || 'Empty folder') : new URL(item.url).hostname;
  action.replaceChildren(tileIcon(item), tileText(item.name, summary));

  const tools = make('div', 'card-tools');
  if (organizing) tools.append(button('Move ' + item.name, () => moveMenu(item), 'icon-button drag-handle', 'grip'));
  const more = button('Options for ' + item.name, () => itemMenu(item), 'icon-button', 'more');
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

function addTile() {
  const card = make('div', 'card add-card');
  card.dataset.color = 'blue';
  const add = button('Add folder', () => editItem('folder'), 'tile-action add-tile');
  const mark = make('span', 'tile-icon');
  mark.append(icon('plus'));
  add.replaceChildren(mark, tileText('Add folder'));
  card.append(add);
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
      const crumb = button(entry.name, () => openFolder(entry.id));
      crumb.dataset.destination = entry.id;
      crumbs.append(crumb, icon('chevron'));
    }
  }
  $('#collection-title').textContent = current?.item.name ?? 'Shortcuts';
  grid.replaceChildren(...(current?.item.children ?? config.items).map(tile), addTile());
  $('#organize').replaceChildren(icon(organizing ? 'check' : 'organize'), make('span', '', organizing ? 'Done' : 'Organize'));
  $('#organize').setAttribute('aria-pressed', organizing);
  document.body.classList.toggle('organizing', organizing);
  $('#organize-help').hidden = !organizing;
  $('#storage-warning').textContent = warning;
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

function showDialog(title, node) {
  if (busy) return;
  if (!modal.open) returnFocus = document.activeElement;
  ++modalVersion;
  $('#dialog-title').textContent = title;
  content.replaceChildren(node);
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
      error.textContent = problem.message;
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

function choose(title, options) {
  const list = make('div', 'choice-list');
  for (const option of options) list.append(button(option.label, option.action, option.danger ? 'danger' : ''));
  showDialog(title, list);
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
  showDialog(original ? (folder ? 'Edit folder' : 'Edit shortcut') : (folder ? 'New folder' : 'New shortcut'), form);
  name.focus();
}

function addMenu() {
  choose('Add to ' + (currentFolder()?.item.name ?? 'Shortcuts'), [
    { label: 'New shortcut', action: () => editItem('shortcut') },
    { label: 'New folder', action: () => editItem('folder') },
  ]);
}

function confirmChange(title, description, label, action) {
  const form = make('form', 'dialog-form');
  const explanation = make('p', '', description);
  const error = make('p', 'form-error');
  error.hidden = true;
  error.setAttribute('role', 'alert');
  const actions = make('div', 'dialog-actions');
  const confirm = button(label, null, 'danger');
  confirm.type = 'submit';
  actions.append(button('Cancel', closeDialog), confirm);
  form.append(explanation, error, actions);
  submit(form, action);
  showDialog(title, form);
}

function itemMenu(item) {
  if (modal.open) return;
  choose(item.name, [
    { label: 'Edit', action: () => editItem(item.kind, item) },
    { label: 'Move', action: () => moveMenu(item) },
    { label: 'Delete', danger: true, action: () => {
      confirmChange('Delete ' + item.name + '?', item.kind === 'folder' && item.children.length ?
        'This deletes the folder and everything inside it.' : 'This removes the item from Start.', 'Delete', () => {
        const candidate = structuredClone(config);
        const location = findItem(candidate.items, item.id);
        if (!location) throw new Error('This item is no longer available.');
        location.siblings.splice(location.siblings.indexOf(location.item), 1);
        return { candidate, message: 'Item deleted' };
      });
    } },
  ]);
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
      message.textContent = error.message;
      content.append(message);
    } else notify(error.message);
  }
}

function moveMenu(item) {
  const { siblings, parents } = findItem(config.items, item.id);
  const options = [];
  const index = siblings.indexOf(item);
  if (index > 0) options.push({ label: 'Move one position earlier', action: () => move(item.id, siblings[index - 1].id, 'before') });
  if (index + 1 < siblings.length) options.push({ label: 'Move one position later', action: () => move(item.id, siblings[index + 1].id, 'after') });
  const home = { label: 'Move to Home', action: () => move(item.id, '', 'inside') };
  if (parents.length) options.push(home);
  function addFolders(items, names) {
    for (const entry of items) {
      if (entry.kind !== 'folder' || entry.id === item.id) continue;
      const path = [...names, entry.name];
      if (entry.children !== siblings) options.push({ label: 'Move to ' + path.join(' / '), action: () => move(item.id, entry.id, 'inside') });
      addFolders(entry.children, path);
    }
  }
  addFolders(config.items, []);
  if (!options.length) options.push({ label: 'Close', action: closeDialog });
  choose('Move ' + item.name, options);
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
  const label = make('label', '', 'Configuration file');
  const input = make('input');
  input.type = 'file';
  input.name = 'file';
  input.accept = '.json,application/json';
  input.required = true;
  label.append(input);
  const error = make('p', 'form-error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  const accept = button('Replace configuration', null, 'primary');
  accept.type = 'submit';
  form.append(make('p', '', 'Import replaces your current shortcuts, folders and settings.'), label, error, accept);
  submit(form, async data => {
    const file = data.get('file');
    if (!file?.size || file.size > MAX_BYTES) throw new Error('Choose a Start JSON backup under 3 MB.');
    return { candidate: parseConfig(await file.text()), message: 'Configuration imported', replace: true };
  });
  showDialog('Import configuration', form);
}

function settings() {
  const template = $('#settings-template').content.cloneNode(true);
  const form = template.querySelector('form');
  const values = config.settings;
  for (const name of ['theme', 'layout', 'columns', 'iconSize', 'gap']) form.elements.namedItem(name).value = values[name];
  for (const name of ['iconSize', 'gap']) {
    const input = form.elements.namedItem(name);
    const output = form.querySelector('[data-for="' + name + '"]');
    const sync = () => { output.value = input.value + ' px'; };
    input.addEventListener('input', sync);
    sync();
  }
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
  showDialog('Settings', template);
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

$('#add').append(icon('plus'), 'Add');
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
    notify(error.message);
  }
});

render();
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Offline cache unavailable:', error));
}
