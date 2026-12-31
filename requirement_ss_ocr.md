# MeetNames OCR — Project Requirements (`requirement_ss_ocr.md`)

A concise combined specification covering **v1** and **v2** requirements for the **MeetNames OCR** offline Progressive Web App (`MabrurAdib/meeting_class-names-collector`).

## 1. Purpose
Extract unique participant names from batches of **Google Meet** and **Zoom** mobile screenshots completely offline inside the browser, then compile them into a clean, editable list ready to copy (for attendance or downstream tools such as `smart-assignment-tracker`).

## 2. Packaging & Platform Requirements
- **Stack:** Vanilla HTML, CSS, and JavaScript (no frameworks, no build step).
- **Flat-Root Structure:** All project files live directly at the repository/ZIP root with zero subfolders (`index.html`, `styles.css`, `app.js`, `db.js`, `sw.js`, `manifest.json`, `icon-192.png`, `icon-512.png`, `README.md`, `requirement_ss_ocr.md`).
- **Mobile-First PWA:** Installable via `manifest.json` with relative `./` paths, large touch targets, safe-area inset support, sticky one-handed bottom action bar, light/dark theme toggle, and non-blocking toast notifications.

## 3. Core Requirements (v1)
1. **Batch Upload & IndexedDB Storage (`db.js`)**
   - Multi-image upload (tap picker + drag-and-drop).
   - Persist raw image `Blob`s, natural dimensions, non-destructive `crop` rectangles, `mask` shapes, OCR outputs, and app settings in IndexedDB (`MeetNamesOCR_DB`). Never store images in `localStorage`.
   - Support deleting individual screenshots and **Clear Batch** with confirmation.
2. **Non-Destructive Crop & Shape Masking**
   - Per-image full-screen editor modal with **Crop** and **Masks** tabs.
   - Draggable/resizable **Rectangle** and **Circle** masks stored as normalized (`0..1`) + natural-pixel (`px`) JSON coordinates.
   - Pointer/touch drag and **8 resize handles** (4 corners + 4 edge midpoints) with generous mobile hit areas.
   - **Copy Masks to Batch** to reuse a mask layout across screenshots from the same meeting UI.
   - Selectable mask fill colors when rendering for OCR: **Auto** (median perimeter sample), **White**, **Dark**, or **Custom**.
3. **Sequential Offline OCR (Tesseract.js v5.1.1)**
   - Service Worker caches the app shell (`meetnames-app-shell-v2`) plus pinned Tesseract.js script, worker, WASM cores, and English `eng.traineddata.gz` (`meetnames-ocr-assets-v1`).
   - Process screenshots sequentially using a single reused worker (terminated afterward) with live progress indicator and Cancel button to protect RAM on mid-range Android phones.
   - Pre-processing toggles: **Grayscale**, **Upscale 1.5×**, and **Auto-Invert Dark**.
4. **Name Normalization, Editing & Copy Workflow**
   - Trim whitespace, collapse spaces, strip role tags (`(Host)`, `(Co-host)`, `(Me)`, `(You)`, `(Presenter)`, `(Guest)`, etc.), remove stray icons/bullets/timestamps, and strip trailing ellipsis dots (e.g., `"Anose....."` → `"Anose"`) while preserving student IDs (e.g., `Adib(N243061)`).
   - Case-insensitive deduplication preserving clean casing.
   - Editable `<textarea>` with live name counter above it and quick buttons: **Copy List** (`navigator.clipboard.writeText` with `execCommand` fallback), **Sort A–Z**, **Dedupe**, and **Clear**. No image clipboard copying.

## 4. Added Requirements (v2)
1. **Smart 3-Mode Auto-Crop (Enabled by Default)**
   - Automatically detect screenshot mode offline using luminance/layout fingerprints:
     - **`M-L`** — Google Meet Light Mode
     - **`M-D`** — Google Meet Dark Mode
     - **`Z-D`** — Zoom Dark Mode (including long scrolling screenshots and pure-black side letterboxes)
   - Automatically crop to the participant name column, excluding top status bars, headers (`People / Info / Tools`, `Mute everyone`, `Search`, `"In call"`, `Participants (N)`), left avatars/initials, right mic/camera/`⋮` icons, and bottom bars (`Invite / Mute all / ...`, gesture bar).
   - Remain fully non-destructive and manually adjustable using the 8 crop handles.
2. **Minimal Auto-Crop Toggle & Manual Re-Run**
   - Compact crop-frame toggle icon in the top header to turn **Auto-Crop on upload** ON/OFF (persisted in IndexedDB, **ON** by default).
   - **Auto-Crop** button inside the editor's **Crop** tab to re-run detection on any screenshot on demand.
3. **`Reviewed` Badge (Replacing `Cropped`)**
   - New uploads start with `reviewed: false` (Auto-Crop alone does not mark a screenshot reviewed).
   - Opening a screenshot in the editor and tapping **Done** sets `reviewed: true` (persisted in IndexedDB) and shows the **`Reviewed`** badge on the thumbnail in place of **`Cropped`**.
   - Display a subtle mode badge (`M-L`, `M-D`, or `Z-D`) when auto-detected.
4. **Auto-Invert Dark Mode**
   - Enabled by default so mixed batches of light (`M-L`) and dark (`M-D` / `Z-D`) screenshots are inverted selectively based on actual cropped-region brightness.
5. **Tall Scrolling Screenshot Slicer**
   - For very tall scrolling screenshots (`height / width > 2.2` and `height > 1800px`), automatically slice the cropped name area into overlapping horizontal strips, scan sequentially with the single worker, release each canvas immediately, and deduplicate overlapping lines.
6. **Cache Busting**
   - Bump `APP_CACHE` to `meetnames-app-shell-v2` in `sw.js` while retaining `meetnames-ocr-assets-v1` so users receive UI/logic updates without re-downloading Tesseract model files.
