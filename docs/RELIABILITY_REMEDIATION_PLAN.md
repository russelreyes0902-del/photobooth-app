# RetroBooth Studio — Reliability Remediation & Feature Implementation Plan

**Repository**: `C:\Users\russe\.gemini\antigravity\scratch\photobooth-app`  
**Base Commit**: `ec902b1` (`main`)  
**Verification**: `npm test` (**46/46 passing**, 7 suites) + Vite production build

---

## Completed Remediation & Feature Checklist

### Phase 1: Critical Data Persistence & Session Integrity
- [x] **iPad Landscape Orientation Capture Fix (`useCamera.js`, `geometry.js`, `CameraViewfinder.jsx`, `liveSessionRecorder.js`)**:
  - *Root cause*: `useCamera.js` requested static landscape ideal dimensions (`1920×1080`) without adapting to orientation changes, and `capturePhoto()` / `LiveSessionRecorder` saved the raw stream/sensor `videoWidth × videoHeight` without cropping to the `<video className="object-cover">` viewfinder's display aspect ratio (`resolveViewfinderAspectRatio`). On iPadOS Safari, portrait camera tracks (`vw < vh`, e.g., `1080×1920` or `960×1280`) looked landscape inside the CSS `object-cover` viewfinder yet captured and recorded portrait files.
  - *Fix*: Added orientation-aware `getUserMedia` constraints + `orientationchange` track re-negotiation, matched `calculateViewfinderCrop()` and `LiveSessionRecorder` to `resolveViewfinderAspectRatio()` (`outputWidth × outputHeight`), and added a landscape WYSIWYG preview guard in `CameraViewfinder.jsx`. Added regression tests in `test/geometry.test.js`.
- [x] **Blob & Object URL Persistence**: Created `src/utils/mediaManager.js` (`restorePhotoRecord`, `restoreProjectMedia`, `decodePhotoToImage`, `validateUploadedImageFile`). `storage.js` (v3) strips ephemeral `blob:` URLs before saving and stores durable binary Blobs in IndexedDB `mediaBlobs`, restoring fresh runtime URLs on reload and flagging genuinely missing legacy media (`isMissingMedia: true`).
- [x] **Object URL Lifecycle Management**: Added scoped URL tracking (`createTrackedObjectUrl`, `revokeTrackedUrl`, `revokeOwnedUrls`) across camera capture, file upload, gallery restoration, and modal exports.
- [x] **Complete Project Restoration**: Updated `App.jsx` and `StudioEditorModal.jsx` to hydrate and sync full state (`projectId`, `photos`, `sessionVideo`, `templateId`, `customTemplate`, `paperColor`, `paperPattern`, `filterId`, `filterIntensity`, `adjustments`, `photoTransforms`, `borders`, `stickers`, `texts`, `eventMeta`).
- [x] **Custom Template Snapshots**: `storage.js` snapshots `customTemplate` inside saved projects so projects remain editable/exportable even if deleted from the template library.
- [x] **Session Video Persistence**: Optional live video Blob persistence in `mediaBlobs` (`sessionVideoMeta`) with toggle in `StudioEditorModal.jsx`.
- [x] **Project Safeguards**: Schema v3 migrations, atomic `tx.oncomplete` transaction commits, orphan `mediaBlobs` garbage collection on `deleteProject`, JSON backup export/import (`exportProjectBackup`, `importProjectBackup`), storage quota tracking, and `purgeProjectsOlderThan`.

### Phase 2: Camera & Capture Reliability
- [x] **Capture Cancellation Races**: Created `src/utils/captureSession.js` (`CaptureSessionController` with monotonic generation tokens + synchronous lock). Replaced shared `activeSessionAbortRef` boolean in `useCamera.js` so cancelled sessions cannot resume or release newer session locks, and burst/retake cannot run concurrently.
- [x] **Device Selection Preservation**: Updated `useCamera.js` fallback path to drop resolution constraints while preserving `{ deviceId: { exact: targetDeviceId } }` instead of silently switching webcams; added `devicechange`, `visibilitychange`, and `track.onended` handlers.
- [x] **Capture Counts & Partial Sessions**: Removed silent `useEffect` override of user-chosen `captureCount` in `App.jsx`; replaced `photos.length` checks with `countCapturedPhotos(photos)` across `App.jsx`, `CameraViewfinder.jsx`, `PhotoStripCanvas.jsx`, `PhotoReviewModal.jsx`, and `StudioEditorModal.jsx`.
- [x] **Honest Framing Labels**: Exposed `framingCapability` (`hardware-ultrawide` | `native-zoom` | `digital-crop`) and updated `CameraViewfinder.jsx` framing toggle tooltips/labels.

### Phase 3: Editor, History, & Rendering Consistency
- [x] **Editor Hydration**: `StudioEditorModal.jsx` hydrates cleanly on open/project switch with zero cross-project bleed.
- [x] **Undo/Redo History Fix**: Created `src/utils/historyManager.js`. Baseline initialized at `index: 0` (first edit undoable), deduplicates no-op snapshots, clears forward redo branch on edit after undo, keeps `index` bounded across 50+ edits, and cancels pending debounce timers cleanly.
- [x] **Rotation & Cropping Math**: Added `calculateRotatedDrawPlan()` in `src/utils/geometry.js` using exact trigonometric bounding dimensions and screen-to-source pan mapping—eliminating out-of-bounds `drawImage` reads and aspect distortion at 90°/270°/arbitrary angles.
- [x] **Shared Photo Pipeline**: Created `src/utils/photoRenderer.js` (`renderPhotoInSlot`), now shared across `canvasCompositor.js`, `gifGenerator.js`, and `videoGenerator.js`.

### Phase 4: Export, Video, GIF, & Print Reliability
- [x] **Stale Export Invalidation**: `ExportModal.jsx` tracks `exportSourceSignature` and monotonic async request IDs (`gifRequestIdRef`, `videoRequestIdRef`), revoking modal-owned URLs on change without touching `App.jsx`-owned `sessionVideo.url`.
- [x] **Video MIME/Extension Alignment**: Added `getExtensionForVideoMime()` in `videoGenerator.js` used by both `videoGenerator.js` and `liveSessionRecorder.js`.
- [x] **Print Studio Fixes**: Created `src/utils/printLayout.js` and `src/utils/pngDpi.js` (300 DPI `pHYs` chunk injector with CRC32). Fixed `4x6-duo` (1200×1800), `2x6-single` (600×1800), and `a4-multi` (2480×3508 **2×2 grid** preserving exact strip aspect ratio), fixed preview aspect ratios, fixed invalid CSS (`object-fit: contain`), added explicit `@page` physical dimensions, disabled print while rendering, added popup-blocker error messages, and logged print jobs to IndexedDB.

### Phase 5–9: Performance, Philippine Photobooth Features, Kiosk, & Business Console
- [x] **File Validation & Bounded Caching**: `validateUploadedImageFile` + bounded LRU-style caches (`MAX_IMAGE_CACHE_SIZE = 48`, `MAX_OVERLAY_CACHE = 24`).
- [x] **Booth Styles & Event Branding**: Added Wedding, Birthday/Fiesta, Corporate, Glam Vogue presets in `templates.js`; created `eventConfig.js` supporting client names, event date, hashtag, footer text, and transparent PNG logo overlay.
- [x] **Custom Frame Designer**: Created `FrameDesignerModal.jsx` (transparent PNG upload, 1–8 slots, visual positioning/sizing/radius, save to IndexedDB).
- [x] **Glam Mode**: Added non-destructive `softGlow` portrait smoothing pass in `photoRenderer.js` + Quick Glam presets in `StudioEditorModal.jsx`.
- [x] **Digital Guestbook & QR Delivery**: Created `qrSvg.js` (offline SVG QR encoder), `deliveryService.js`, and `GuestDeliveryModal.jsx` (honest local-only warning vs. configured LAN/Cloud delivery endpoint upload + guestbook signatures stored in IndexedDB).
- [x] **Kiosk & PIN-Protected Operator Mode**: Created `KioskAttractScreen.jsx` and `OperatorPanelModal.jsx` with inactivity timeout auto-return, guest session isolation, storage monitor, and retention purge.
- [x] **Offline PWA Support**: Added `public/manifest.webmanifest`, `public/sw.js`, and production SW registration in `src/main.jsx`.
- [x] **Business Management Console**: Created `businessStore.js` and `BusinessManagerModal.jsx` (Bookings + overlap detection, PHP ₱ Quotations, GCash/Maya/Bank/Cash payment logs, and real analytics derived strictly from persisted records).

### Phase 10: Automated Regression, Pixel-Level & Integration Tests
- [x] `test/persistence.test.js` (Mock IndexedDB, Blob reload, orphan GC, backup import, retention purge)
- [x] `test/captureSession.test.js` (100 start/cancel cycles, concurrent lock, partial slot counting)
- [x] `test/historyManager.test.js` (Baseline undo, redo branching, 50-edit capacity bounding)
- [x] `test/pixelAndPrint.test.js` (Pixel-level `pngjs` quadrant 90° rotation & mirror, 4x6/2x6/A4 aspect verification, PNG `pHYs` 300 DPI chunk CRC32 test)
- [x] `test/businessAndQr.test.js` (PHP quotes, overlap detection, real analytics, QR matrix finder verification)

---

## Hardware & External Constraints Requiring Manual / External Setup
- **Physical Camera / iPad Safari Hardware**: Live `getUserMedia`, `ImageCapture.takePhoto()`, `MediaRecorder` codec output, and physical printer driver 100%-scale borderless output require manual verification on target devices (iPadOS Safari, Windows/macOS Chrome/Edge).
- **Cross-Device QR Delivery**: Browser IndexedDB cannot serve files to guest phones; cross-device QR scanning requires running a configured LAN companion or cloud upload endpoint (`POST` multipart `file` + `token` returning `{"downloadUrl": "..."}`).
