# Start

Start is a tablet-first homepage with a Google search field and a personal grid of shortcuts. It runs as a static website with no production dependencies, accounts, advertising or analytics. The interface defaults to dark and can use light mode or follow the device theme. Toolbar and menu controls use icons with accessible names and desktop tooltips. Folder and shortcut names are visible in the grid.

## Deploy to GitHub Pages

1. Extract the project and copy the contents of `chrome-start-page/` to the root of a GitHub repository. Include the hidden `.nojekyll` file.
2. Push the files to the branch you want to publish, usually `main`.
3. Open the repository’s **Settings → Pages**. Select **Deploy from a branch**, your branch and **/ (root)**, then save.
4. Open the HTTPS URL shown in Pages, usually `https://USERNAME.github.io/REPOSITORY/`. Wait for the first page load to finish before trying it offline.

The files use relative URLs and need no build, credentials or server-side processing. For a local preview, run `python3 -m http.server 8080` in the project and open `http://localhost:8080/`. Use an HTTP server for the preview. Opening `index.html` from the file manager does not provide the web origin required by ES modules and the service worker. [GitHub Pages publishing guide](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

## Chrome on Android

| Approach | What it does |
| --- | --- |
| Chrome Home button | In Chrome, open **⋮ → Settings → Homepage**, enable it and enter the deployed HTTPS URL. Tap **Home** to load Start in the current tab. |
| Android launcher icon | Open Start in Chrome, then use **⋮ → Install and create shortcut → Install**. On versions with different menu wording, look for **Add to Home screen** or **Install app**. The launcher opens Start directly. |
| Chrome New Tab button | Consumer Chrome on Android has no supported setting or extension API for an arbitrary New Tab URL. Tapping **+** still opens Chrome’s own New Tab page. The Home button remains available after opening a tab. |
| Desktop extension or managed browser | Desktop Chrome supports an extension override. Chrome Enterprise’s `NewTabPageLocation` policy lists desktop, ChromeOS and iOS support. Neither route is an Android Chrome workaround. |
| Another Android browser | Vivaldi documents using a custom homepage when opening a new tab. In Vivaldi use **Menu → Settings → General → Homepage** and enter the deployed URL. This is a documented Vivaldi option and was not device-tested for this release. |

Experimental flags, sideloaded desktop extensions and UI automation are not part of Start. No reliable method was verified for intercepting every new tab in consumer Chrome on Android.

Sources [Chrome homepage](https://support.google.com/chrome/answer/95314?co=GENIE.Platform%3DAndroid&hl=en) · [Chrome New Tab settings](https://support.google.com/chrome/answer/11032183?co=GENIE.Platform%3DAndroid&hl=en) · [Chrome Android app installation](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=en) · [Chrome Web Store mobile restrictions](https://support.google.com/chrome_webstore/answer/1698338?hl=en) · [Desktop override API](https://developer.chrome.com/docs/extensions/develop/ui/override-chrome-pages) · [Chromium enterprise platform definitions](https://chromium.googlesource.com/chromium/src/components/policy/+/1e6cd70406f93109976c224136dabd4b758d491f/resources/templates/policy_definitions/Startup/NewTabPageLocation.yaml) · [Vivaldi on Android](https://help.vivaldi.com/android/android-browse/android-web-page-options/)

## Using Start

- Enter a query or a web address in the search field. Bare domains use HTTPS. Include `http://` explicitly if an address requires it.
- Switch to **Organize** to access all menus and editing controls. The regular view shows search and shortcuts.
- Use **+** in the top-right corner to add to the main grid or the **+** beside a folder name to add inside it. Open folder cards grow with their contents and indent nested items. Use **⋯** for Edit, Move and Delete.
- Turn on **Organize** to reveal drag handles. Drag a handle over the left or right edge of a card to reorder. Drop on the centre of a folder to move inside it, or on the Start icon to move an item to the main grid. For nested rows, drop on an outer edge in the upper or lower half to reorder. Tap the handle or use **⋯ → Move** to move an item with a keyboard or without dragging.
- Use **Settings** for layout density, column preference, icon size, spacing, theme and background. The grid reduces its column count automatically when space is limited. Uploaded images are resized locally.
- **Export JSON** saves every folder, shortcut and appearance setting, including uploaded images. **Import JSON** replaces the current configuration. **Restore defaults** clears shortcuts and folders and restores the default appearance after confirmation.

## Storage, privacy and offline behaviour

- New installations start with an empty shortcut grid. Shortcuts, folders, backgrounds and preferences are stored in `localStorage` for the current browser profile, origin and deployment path. Site data deletion, private browsing and moving to a new URL can remove access to those edits. Use a JSON backup to move a configuration between devices. Start currently has no account or sync service.
- The app accepts HTTP and HTTPS shortcuts and rejects embedded credentials, script schemes and executable import formats. Imports are limited to 3 MB, 1,000 items and 12 levels. A failed import leaves existing data in place.
- For HTTPS shortcuts, Start tries the site’s own `/favicon.ico` with no referrer. The site still receives a normal image request. Sites without that path, sites that block the request and HTTP shortcuts fall back to a globe icon. Disable the requests in Settings or upload a custom icon. PNG, JPEG, WebP and GIF files are supported. Animated images are stored as a still frame.
- The cached app shell, folder navigation, settings and local edits work offline after the first successful cache install. Google results and linked sites need connectivity. Favicons are not part of the offline cache.
- For a new deployment that changes the shell, increment the cache version in `sw.js`. Close all open Start tabs and installed instances to let the updated worker activate.

## Project structure

| Location | Purpose |
| --- | --- |
| `index.html`, `styles.css` | UI, dialog templates, themes and layout |
| `src/app.js`, `src/drag.js` | Rendering, editing, browser history and pointer interactions |
| `src/model.js`, `src/store.js` | Versioned data model, validation and storage |
| `src/icons.js`, `assets/` | Interface icons, image resizing and install icons |
| `manifest.webmanifest`, `sw.js` | Installation metadata and offline shell |
| `tests/` | Node model tests and Chromium browser smoke tests |

The versioned configuration and storage module provide a starting point for a future sync adapter. Sync would still need record revisions, deletion markers and a conflict policy.

## Testing

Run the model tests with Node.js 20 or newer. The browser tests use a local static server under a project subpath, as on GitHub Pages.

```sh
npm test
npm ci
npx playwright install chromium
npm run test:browser
```

The browser suite covers emulated touch reordering, dropping a folder inside another folder and back onto Home, touch scrolling, phone through desktop layouts, nested editing and deletion, settings and custom images, reload persistence, backup import/export and offline use. Set `START_CHROMIUM` to an existing Chromium binary if needed.

For a physical Android tablet check, try both orientations, move a card by its handle, swipe to scroll outside the handle, then install from the Chrome menu and relaunch in airplane mode. Test the Home button and **+** separately.
