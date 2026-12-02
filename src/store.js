import { defaultConfig, MAX_BYTES, parseConfig, validateConfig } from './model.js';

export function createStore(key, storage = () => localStorage) {
  let snapshot;
  return {
    load() {
      let value;
      try {
        value = storage().getItem(key);
      } catch {
        snapshot = undefined;
        return { config: defaultConfig(), warning: 'Browser storage is unavailable. Changes cannot be saved.' };
      }
      snapshot = value;
      try {
        return { config: value === null ? defaultConfig() : parseConfig(value), warning: '' };
      } catch {
        return { config: defaultConfig(), warning: 'Saved data could not be read. Import a backup or restore defaults to replace it.', recovery: true };
      }
    },
    save(config) {
      const validated = validateConfig(config);
      const text = JSON.stringify(validated);
      if (new Blob([text]).size > MAX_BYTES) throw new Error('The configuration is full. Remove a custom image or some shortcuts.');
      let previous;
      try {
        previous = storage().getItem(key);
      } catch {
        throw new Error('Browser storage is unavailable. Your changes were not saved.');
      }
      if (previous !== snapshot) throw new Error('Start changed in another tab. Reopen this dialog and try again.');
      try {
        storage().setItem(key, text);
      } catch {
        throw new Error('Browser storage is full or unavailable. Your changes were not saved.');
      }
      snapshot = text;
      return validated;
    },
  };
}
