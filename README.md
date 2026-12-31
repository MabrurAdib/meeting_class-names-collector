# MeetNames OCR — Offline Participant Name Extractor (PWA)

## What's New in v2

- **Smart 3-Mode Auto-Crop (Enabled by Default):** Automatically detects **Google Meet Light (`M-L`)**, **Google Meet Dark (`M-D`)**, and **Zoom Dark (`Z-D`)** screenshots on upload and trims out status bars, headers (`People / Info / Tools`, `Mute everyone`, `Search`, `"In call"`, `Participants (N)`), left profile avatars, right mic/camera/`⋮` icons, bottom bars (`Invite / Mute all / ...`, phone gesture bar), and pure-black side letterboxes on scrolled Zoom shots.
- **Minimal Auto-Crop Toggle Icon:** A compact crop-frame toggle button in the top header lets you switch Auto-Crop on upload **ON/OFF** with one tap (saved in IndexedDB). You can also tap **Auto-Crop** inside any screenshot's **Crop** tab.
- **`Reviewed` Tag (Replacing `Cropped`):** Every newly uploaded screenshot starts unreviewed (`reviewed: false`). Once you open it in the editor and tap **Done**, the thumbnail displays a **`Reviewed`** badge (with a subtle detected mode badge like `M-L`, `M-D`, or `Z-D`).
- **Auto-Invert Dark Mode:** Enabled by default so mixed batches containing both Google Meet Light and Zoom/Meet Dark screenshots are automatically detected and inverted to dark-on-light text before OCR.
- **Tall Scrolling Screenshot Slicer:** Long scrolling Zoom screenshots are automatically split into overlapping horizontal strips during OCR so small names stay razor-sharp without causing memory spikes on mid-range Android phones.
- **Service Worker Cache `v2`:** App shell cache bumped to `meetnames-app-shell-v2` so installed PWAs pick up updates cleanly while reusing the already-cached Tesseract OCR engine (`meetnames-ocr-assets-v1`).
- **Combined Requirements Spec:** Added [`requirement_ss_ocr.md`](./requirement_ss_ocr.md) summarizing all v1 and v2 requirements.

---

A smartphone-friendly, offline-capable Progressive Web App (PWA) built with vanilla HTML, CSS, and JavaScript. Upload multiple Zoom or Google Meet participant screenshots, non-destructively crop borders and mask avatars/icons, run sequential local OCR with **Tesseract.js**, and compile unique participant names into an editable list ready to copy.

## Flat File Structure (No Subfolders)

Every file lives directly at the root of the archive for effortless static hosting:

- `index.html` — Semantic mobile-first UI, editor modal, and sticky one-handed bottom action bar.
- `styles.css` — Light/dark theme design system, generous touch targets, and responsive batch grid.
- `app.js` — Upload handling, 8-handle crop/mask editor, offscreen canvas pre-processing, sequential single-worker OCR, and name normalization/copy workflow.
- `db.js` — IndexedDB persistence wrapper (`MeetNamesOCR_DB`) storing raw image `Blob`s, crop rectangles, mask shapes, OCR outputs, and app preferences.
- `sw.js` — Service Worker caching the app shell plus pinned Tesseract.js v5.1.1 worker/WASM assets and English `eng.traineddata.gz`.
- `manifest.json` — Web App Manifest using relative root paths (`./`) for installability.
- `icon-192.png` & `icon-512.png` — PWA app icons.
- `README.md` — This guide.

> **Privacy note:** Screenshots never leave your device. All image storage, masking, cropping, and OCR processing run locally in your browser.

---

## Local Setup & Testing

Service Workers and `navigator.clipboard` require a secure context (`https://` or `http://localhost`). Do not open `index.html` directly via `file://`.

Using Python:
```bash
python3 -m http.server 8080
```
Then open `http://localhost:8080` in Chrome, Edge, Safari, or Firefox.

Using Node.js:
```bash
npx serve -l 8080 .
```

---

## Hosting on GitHub Pages (HTTPS)

1. Create a new public (or private, if your plan allows Pages) GitHub repository.
2. Upload all files from the ZIP **directly into the repository root** (no nested folder).
3. Go to **Settings → Pages**.
4. Under **Build and deployment**, set **Source** to **Deploy from a branch**, choose `main` (or `master`) and `/ (root)`, then click **Save**.
5. After ~1 minute, your app will be live at `https://<username>.github.io/<repo>/`.
6. Open it on your smartphone and tap **Add to Home Screen** (iOS Safari) or **Install App** (Android Chrome).

Because all paths in `index.html`, `manifest.json`, and `sw.js` are relative (`./`), it works seamlessly at both root domains and GitHub Pages project subpaths.

---

## Offline Service Worker Caching

The app uses two separate versioned caches in `sw.js`:

1. **`meetnames-app-shell-v1`**: Pre-cached automatically on Service Worker install (`index.html`, `styles.css`, `db.js`, `app.js`, `manifest.json`, and icons).
2. **`meetnames-ocr-assets-v1`**: Caches the pinned **Tesseract.js v5.1.1** script, worker, WASM core files, and English traineddata (`eng.traineddata.gz`) using a cache-first strategy.

### Making OCR Ready for Offline Use
- While online, tap the **`Cache OCR`** pill in the top header.
- The Service Worker downloads and caches the Tesseract worker, WASM binaries, and `eng.traineddata.gz`.
- Once complete, the badge turns green and reads **`Offline Ready`**.
- Assets are also cached automatically on your first OCR scan if you skip tapping the pill.
- After that, you can toggle Airplane Mode or go completely offline and still upload, crop, mask, and scan screenshots.

### Updating Cached Files
If you deploy edits later, bump `APP_CACHE` (e.g., `meetnames-app-shell-v2`) in `sw.js` so the Service Worker activates cleanly and removes old caches.

---

## IndexedDB Storage Management

Images are **never** stored in `localStorage`. Instead, `db.js` manages an IndexedDB database named **`MeetNamesOCR_DB`** with two object stores:

- **`images`**: Raw screenshot `Blob`s, natural dimensions, non-destructive `crop` rect (`{ x, y, w, h }` normalized `0..1` plus `px` natural coordinates), `masks` array (`rect` or `circle` shapes with normalized + natural coordinates), `maskFillMode` (`auto`, `white`, `dark`, `custom`), `maskFillColor`, `lastOcrText`, `lastOcrLines`, `lastOcrAt`, and `status`.
- **`meta`**: Small key/value settings (`theme`, `ocrOptions`, `compiledNames`).

### Managing Storage Space
- Tap the trash icon on any thumbnail to delete a single screenshot.
- Tap **Clear Batch** (with confirmation) to delete all saved screenshots while keeping your compiled names list intact.
- The header subtitle displays your current screenshot count and total batch size.
- To wipe everything including settings and cached OCR files, clear site data in your browser settings (**Site Settings → Clear & reset**).

---

## How to Crop, Mask, Re-Scan & Edit Names

### 1. Upload Screenshots
Tap the upload card or **Add** in the bottom bar to choose multiple Zoom or Google Meet screenshots at once. On desktop, you can also drag and drop images directly onto the upload area.

### 2. Crop & Mask Non-Destructively
Tap any screenshot thumbnail (or **Crop / Mask**) to open the full-screen editor:

- **Crop tab**: Drag the crop box or any of its **8 handles** (4 corners + 4 edge midpoints) to trim browser tabs, toolbars, or borders. Original image pixels are never altered.
- **Masks tab**:
  - Add **+ Rect Mask** or **+ Circle Mask** shapes to hide avatars, microphones, video icons, or status badges that confuse OCR.
  - Tap a shape to select it, drag to reposition, and resize using any of its **8 handles** (4 corners + 4 vertical/horizontal edge midpoint handles sized for mobile fingers).
  - Choose a fill color for OCR rendering:
    - **Auto** *(default)*: Samples the median perimeter color around each mask so it blends seamlessly into either light or dark themes.
    - **White**: Best for Google Meet light mode.
    - **Dark**: Best for Zoom dark mode.
    - **Custom**: Color picker for any custom meeting theme.
  - Tap **Copy Masks to Batch** to reuse the same mask layout and fill mode across all screenshots from the same meeting UI (each screenshot keeps its own individual crop).

### 3. Scan Sequentially & Re-Scan
- Configure optional OCR pre-processing toggles before scanning:
  - **Grayscale** *(recommended)*: Improves text contrast.
  - **Upscale 1.5×** *(recommended)*: Helps OCR read small mobile participant names (clamped safely to `2600px` max dimension to prevent memory spikes on mid-range Android phones).
  - **Invert Dark Mode**: Flips white-on-dark Zoom/Meet screenshots to dark-on-light text before OCR.
- Tap **Scan Batch** in the bottom bar. The app processes screenshots **one at a time** reusing a **single Tesseract worker**, then terminates the worker afterward to release RAM.
- To re-scan a single screenshot after adjusting its crop or masks, open it in the editor and tap **Scan This Image**.
- To re-scan the entire batch after tweaking OCR toggles, tap **Re-scan All**.
- Tap **Rebuild List** above the screenshots grid at any time to regenerate the compiled list purely from the latest saved OCR outputs.

### 4. Edit, Deduplicate & Copy Names
- Extracted lines are automatically cleaned: whitespace collapsed, common tags removed (`(Host)`, `(Co-host)`, `(Me)`, `(You)`, `(Presenter)`, `(Guest)`, etc.), standalone `"You"`/`"Me"` and timestamps filtered out, and stray icon glyphs stripped.
- Names are deduplicated case-insensitively while preserving clean casing.
- Edit directly inside the `<textarea>` — the live name counter updates as you type.
- Quick toolbar buttons:
  - **Copy List**: Uses `navigator.clipboard.writeText` with an automatic `execCommand('copy')` fallback for older mobile WebViews.
  - **Sort A–Z**: Alphabetical sort.
  - **Dedupe**: Case-insensitive deduplication of the current textarea.
  - **Clear**: Empties the textarea after confirmation (screenshots and saved scan results stay safe).

---

## Tips for Best OCR Accuracy

- **Zoom Dark Mode**: Enable **Invert Dark Mode** + **Grayscale** + **Upscale 1.5×**. Mask out the right-hand mic/camera icons with a vertical **Rect Mask**.
- **Google Meet Light Mode**: Keep **Invert Dark Mode** off; use **White** or **Auto** fill to cover circular user avatars with a **Circle Mask** or strip **Rect Mask**.
- **Low-Memory Android Devices**: Process batches sequentially without switching away mid-scan; if a screenshot is huge, cropping out unused areas speeds up OCR noticeably.
