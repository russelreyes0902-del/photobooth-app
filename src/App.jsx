import React, { useState, useEffect, useCallback } from 'react';
import { useCamera } from './hooks/useCamera.js';
import CameraViewfinder from './components/CameraViewfinder.jsx';
import TemplateSelector from './components/TemplateSelector.jsx';
import FilterControls from './components/FilterControls.jsx';
import PhotoStripCanvas from './components/PhotoStripCanvas.jsx';
import PhotoReviewModal from './components/PhotoReviewModal.jsx';
import StudioEditorModal from './components/StudioEditorModal.jsx';
import ExportModal from './components/ExportModal.jsx';
import LocalGalleryModal from './components/LocalGalleryModal.jsx';
import PrintStudioModal from './components/PrintStudioModal.jsx';
import FrameDesignerModal from './components/FrameDesignerModal.jsx';
import GuestDeliveryModal from './components/GuestDeliveryModal.jsx';
import KioskAttractScreen from './components/KioskAttractScreen.jsx';
import OperatorPanelModal from './components/OperatorPanelModal.jsx';
import BusinessManagerModal from './components/BusinessManagerModal.jsx';
import { BUILTIN_TEMPLATES, getTemplateById } from './utils/templates.js';
import { getFilterById } from './utils/filters.js';
import { getAllCustomTemplates } from './utils/storage.js';
import { countCapturedPhotos } from './utils/captureSession.js';
import { revokeTrackedUrl, revokeOwnedUrls } from './utils/mediaManager.js';
import { loadEventConfig } from './utils/eventConfig.js';
import { 
  Sparkles, 
  Layers, 
  Image as ImageIcon, 
  X, 
  FolderOpen, 
  SlidersHorizontal, 
  Lock,
  WifiOff,
  RotateCcw,
} from 'lucide-react';

export default function App() {
  const camera = useCamera();

  // Event & Operator Configuration
  const [eventConfig, setEventConfig] = useState(() => loadEventConfig());
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [isKioskAttractOpen, setIsKioskAttractOpen] = useState(() => Boolean(loadEventConfig().kioskEnabled));

  // Project Identity & Hydration
  const [activeProjectId, setActiveProjectId] = useState(null);
  const [loadedProject, setLoadedProject] = useState(null);

  // Selected template & styling
  const [selectedTemplateId, setSelectedTemplateId] = useState('denim');
  const [paperColor, setPaperColor] = useState('#ffffff');
  const [paperPattern, setPaperPattern] = useState('none');
  const [activeFilterId, setActiveFilterId] = useState('clean-original');
  const [filterIntensity, setFilterIntensity] = useState(100);
  const [customTemplates, setCustomTemplates] = useState([]);

  // Captured photos & Live Recorded Session Video
  const [photos, setPhotos] = useState([]);
  const [sessionVideo, setSessionVideo] = useState(null);

  // Design adjustments & layers
  const [adjustments, setAdjustments] = useState(() =>
    loadEventConfig().glamModeDefault ? { softGlow: 35, exposure: 6, temperature: 4 } : {}
  );
  const [photoTransforms, setPhotoTransforms] = useState({});
  const [borders, setBorders] = useState({ width: 0, color: '#ffffff', radius: 14 });
  const [stickers, setStickers] = useState([]);
  const [texts, setTexts] = useState([]);

  // Active Modals
  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isGalleryOpen, setIsGalleryOpen] = useState(false);
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [isFrameDesignerOpen, setIsFrameDesignerOpen] = useState(false);
  const [isGuestDeliveryOpen, setIsGuestDeliveryOpen] = useState(false);
  const [isOperatorOpen, setIsOperatorOpen] = useState(false);
  const [isBusinessOpen, setIsBusinessOpen] = useState(false);
  const [printCanvasTarget, setPrintCanvasTarget] = useState(null);
  const [deliveryCanvasTarget, setDeliveryCanvasTarget] = useState(null);
  const [mobileDrawer, setMobileDrawer] = useState(null); // 'templates' | 'strip' | null

  // Online / Offline connectivity listener
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Load custom templates from IndexedDB on initial mount
  useEffect(() => {
    const loadSavedTemplates = async () => {
      try {
        const saved = await getAllCustomTemplates();
        if (Array.isArray(saved) && saved.length > 0) {
          setCustomTemplates(saved);
        }
      } catch (e) {
        console.warn('Failed to load saved custom templates:', e);
      }
    };
    loadSavedTemplates();
  }, []);

  // Active template object (checks library AND loadedProject.customTemplate snapshot!)
  const activeTemplate =
    customTemplates.find((t) => t.id === selectedTemplateId) ||
    (loadedProject?.customTemplate?.id === selectedTemplateId ? loadedProject.customTemplate : null) ||
    getTemplateById(selectedTemplateId, customTemplates) ||
    BUILTIN_TEMPLATES[0];

  // Explicit user template selection syncs compatible captureCount once without overriding manual counts
  const handleSelectTemplate = useCallback(
    (id) => {
      setSelectedTemplateId(id);
      const tpl =
        customTemplates.find((t) => t.id === id) ||
        getTemplateById(id, customTemplates) ||
        BUILTIN_TEMPLATES[0];
      if (tpl?.slotCount) {
        camera.setCaptureCount(tpl.slotCount);
      }
      if (tpl?.recommendedFilter) {
        setActiveFilterId(tpl.recommendedFilter);
      }
    },
    [customTemplates, camera]
  );

  // Clean up temporary runtime session media without touching saved IndexedDB projects
  const releaseTemporarySessionMedia = useCallback(() => {
    revokeOwnedUrls('camera-capture');
    revokeOwnedUrls('camera-capture-raw');
    revokeOwnedUrls('uploaded-photo');
    revokeOwnedUrls('active-project');
    revokeOwnedUrls('active-project-video');
    if (sessionVideo?.url) {
      revokeTrackedUrl(sessionVideo.url);
      try { URL.revokeObjectURL(sessionVideo.url); } catch (e) {}
    }
  }, [sessionVideo]);

  // Isolate guest session cleanly for next guest
  const handleResetPhotos = useCallback(() => {
    try {
      camera.cancelCaptureSession();
      releaseTemporarySessionMedia();
      setPhotos([]);
      setSessionVideo(null);
      setActiveProjectId(null);
      setLoadedProject(null);
      setPhotoTransforms({});
      setStickers([]);
      setTexts([]);
      setBorders({ width: 0, color: '#ffffff', radius: 14 });
      setAdjustments(eventConfig.glamModeDefault ? { softGlow: 35, exposure: 6, temperature: 4 } : {});
    } catch (err) {
      console.warn('handleResetPhotos error:', err);
    }
  }, [camera, releaseTemporarySessionMedia, eventConfig.glamModeDefault]);

  // Kiosk inactivity timer -> returns to Attract Screen and isolates temporary session
  useEffect(() => {
    if (!eventConfig.kioskEnabled || isKioskAttractOpen || isOperatorOpen || isBusinessOpen) {
      return;
    }

    const timeoutMs = Math.max(15, Number(eventConfig.inactivityTimeoutSec) || 90) * 1000;
    let timer = null;

    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        setIsReviewOpen(false);
        setIsEditorOpen(false);
        setIsExportOpen(false);
        setIsPrintOpen(false);
        setIsGuestDeliveryOpen(false);
        setIsGalleryOpen(false);
        handleResetPhotos();
        setIsKioskAttractOpen(true);
      }, timeoutMs);
    };

    const events = ['pointerdown', 'keydown', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [eventConfig.kioskEnabled, eventConfig.inactivityTimeoutSec, isKioskAttractOpen, isOperatorOpen, isBusinessOpen, handleResetPhotos]);

  // Handle individual burst photo captured safely
  const handlePhotoCaptured = useCallback((photoFrame, shotIndex) => {
    try {
      if (!photoFrame) return;
      setPhotos((prev) => {
        const next = [...prev];
        next[shotIndex] = photoFrame;
        return next;
      });
    } catch (err) {
      console.warn('handlePhotoCaptured error:', err);
    }
  }, []);

  // Handle complete burst finished
  const handleBurstComplete = useCallback((capturedPhotos, recordedVideo) => {
    try {
      if (Array.isArray(capturedPhotos) && capturedPhotos.length > 0) {
        setPhotos(capturedPhotos);
        if (recordedVideo) {
          setSessionVideo(recordedVideo);
        }
        setTimeout(() => {
          setIsReviewOpen(true);
        }, 450);
      }
    } catch (err) {
      console.warn('handleBurstComplete error:', err);
    }
  }, []);

  // Trigger burst capture
  const handleStartBurst = useCallback(() => {
    try {
      releaseTemporarySessionMedia();
      setPhotos(new Array(camera.captureCount || activeTemplate?.slotCount || 4).fill(null));
      setSessionVideo(null);
      setActiveProjectId(null);
      setLoadedProject(null);
      const activeFilterObj = getFilterById(activeFilterId);
      camera.startBurstCapture(
        handlePhotoCaptured,
        handleBurstComplete,
        activeFilterObj,
        camera.captureCount || activeTemplate?.slotCount || 4
      );
    } catch (err) {
      console.error('handleStartBurst error:', err);
    }
  }, [camera, releaseTemporarySessionMedia, handlePhotoCaptured, handleBurstComplete, activeFilterId, activeTemplate?.slotCount]);

  // Handle manual single shot capture
  const handleManualCapture = useCallback(async () => {
    try {
      const targetCount = camera.captureCount || 4;
      let nextIndex = -1;
      for (let i = 0; i < targetCount; i++) {
        if (!photos[i] || photos[i].isMissingMedia) {
          nextIndex = i;
          break;
        }
      }
      if (nextIndex === -1) nextIndex = 0;

      const frame = await camera.capturePhoto(nextIndex);
      if (frame) {
        setPhotos((prev) => {
          const next = [...prev];
          if (next[nextIndex]?.dataUrl) revokeTrackedUrl(next[nextIndex].dataUrl);
          next[nextIndex] = frame;
          if (countCapturedPhotos(next) >= targetCount) {
            setTimeout(() => setIsReviewOpen(true), 450);
          }
          return next;
        });
      }
    } catch (e) {
      console.warn('Manual capture error:', e);
    }
  }, [camera, photos]);

  // Individual Shot Retake
  const handleRetakeShot = useCallback(
    async (slotIndex) => {
      try {
        const photo = await camera.retakeSingleShot(slotIndex);
        if (photo) {
          setPhotos((prev) => {
            const next = [...prev];
            if (next[slotIndex]?.dataUrl) revokeTrackedUrl(next[slotIndex].dataUrl);
            next[slotIndex] = photo;
            return next;
          });
        }
      } catch (e) {
        console.warn('Retake shot error:', e);
      }
    },
    [camera]
  );

  // Individual Shot Replace
  const handleReplaceShot = useCallback((slotIndex, newPhoto) => {
    setPhotos((prev) => {
      const next = [...prev];
      if (next[slotIndex]?.dataUrl && next[slotIndex].dataUrl !== newPhoto?.dataUrl) {
        revokeTrackedUrl(next[slotIndex].dataUrl);
      }
      next[slotIndex] = newPhoto;
      return next;
    });
  }, []);

  // Individual Shot Delete
  const handleDeleteShot = useCallback((slotIndex) => {
    setPhotos((prev) => {
      const next = [...prev];
      if (next[slotIndex]?.dataUrl) revokeTrackedUrl(next[slotIndex].dataUrl);
      next[slotIndex] = null;
      return next;
    });
  }, []);

  // Swap / Reorder Shots
  const handleSwapShots = useCallback((idxA, idxB) => {
    setPhotos((prev) => {
      const next = [...prev];
      const temp = next[idxA];
      next[idxA] = next[idxB];
      next[idxB] = temp;
      return next;
    });
  }, []);

  // Full Project Hydration when loading from Local Gallery
  const handleLoadProject = useCallback((project) => {
    try {
      if (!project) return;
      setActiveProjectId(project.id || null);
      setLoadedProject(project);
      setPhotos(project.photos || []);
      setSessionVideo(project.sessionVideo || null);

      if (project.customTemplate) {
        setCustomTemplates((prev) => {
          if (prev.some((t) => t.id === project.customTemplate.id)) return prev;
          return [project.customTemplate, ...prev];
        });
      }

      setSelectedTemplateId(project.templateId || 'denim');
      setPaperColor(project.paperColor || '#ffffff');
      setPaperPattern(project.paperPattern || 'none');
      setActiveFilterId(project.filterId || 'clean-original');
      setFilterIntensity(project.filterIntensity ?? 100);
      setAdjustments(project.adjustments || {});
      setPhotoTransforms(project.photoTransforms || {});
      setBorders(project.borders || { width: 0, color: '#ffffff', radius: 14 });
      setStickers(project.stickers || []);
      setTexts(project.texts || []);
      setIsEditorOpen(true);
    } catch (e) {
      console.warn('handleLoadProject error:', e);
    }
  }, []);

  // Sync design changes back from StudioEditorModal
  const handleApplyEditorDesign = useCallback((designConfig) => {
    if (!designConfig) return;
    if (designConfig.projectId) setActiveProjectId(designConfig.projectId);
    if (designConfig.template?.id) setSelectedTemplateId(designConfig.template.id);
    if (designConfig.paperColor) setPaperColor(designConfig.paperColor);
    if (designConfig.paperPattern) setPaperPattern(designConfig.paperPattern);
    if (designConfig.filterId) setActiveFilterId(designConfig.filterId);
    if (designConfig.filterIntensity !== undefined) setFilterIntensity(designConfig.filterIntensity);
    if (designConfig.adjustments) setAdjustments(designConfig.adjustments);
    if (designConfig.photoTransforms) setPhotoTransforms(designConfig.photoTransforms);
    if (designConfig.borders) setBorders(designConfig.borders);
    if (designConfig.stickers) setStickers(designConfig.stickers);
    if (designConfig.texts) setTexts(designConfig.texts);
  }, []);

  // Open Print Studio
  const handleOpenPrintStudio = useCallback((canvas) => {
    if (canvas) {
      setPrintCanvasTarget(canvas);
      setIsPrintOpen(true);
    }
  }, []);

  // Open Guest Delivery & Digital Guestbook
  const handleOpenGuestDelivery = useCallback((canvas) => {
    setDeliveryCanvasTarget(canvas || null);
    setIsGuestDeliveryOpen(true);
  }, []);

  const filledPhotoCount = countCapturedPhotos(photos);

  return (
    <div className="relative w-screen h-[100dvh] max-h-[100dvh] flex flex-col bg-studio-950 text-slate-100 overflow-hidden font-sans">
      
      {/* TOP COMPACT APP HEADER */}
      <header className="w-full h-12 flex-shrink-0 px-4 flex items-center justify-between border-b border-white/5 bg-studio-900/60 backdrop-blur-md z-20">
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-xl bg-gradient-to-tr from-rose-500 to-pink-500 flex items-center justify-center text-white shadow-md shadow-rose-500/30">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-extrabold tracking-tight font-display flex items-center gap-1.5">
              <span>RETROBOOTH</span>
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30">
                {activeTemplate?.slotCount ? `${activeTemplate.slotCount}-CUT` : 'STUDIO'}
              </span>
            </h1>
            {!isOnline && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30">
                <WifiOff className="w-3 h-3" />
                <span>Offline Local</span>
              </span>
            )}
          </div>
        </div>

        {/* Event Name or Current Theme pill */}
        <div className="hidden md:flex items-center gap-2">
          <span className="text-[11px] text-slate-400">
            {eventConfig.clientNames || eventConfig.eventName || 'Theme'}:
          </span>
          <span className="text-xs font-semibold text-rose-300 bg-white/5 px-2.5 py-1 rounded-xl border border-white/10">
            {activeTemplate?.name}
          </span>
        </div>

        {/* Top Right Quick Actions */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {eventConfig.kioskEnabled && filledPhotoCount > 0 && (
            <button
              onClick={() => {
                handleResetPhotos();
                setIsKioskAttractOpen(true);
              }}
              className="flex items-center gap-1 px-2.5 py-1 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded-xl text-xs font-bold transition-all"
              title="Finish current guest & reset for next guest"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Next Guest</span>
            </button>
          )}

          {!eventConfig.kioskEnabled && (
            <button
              onClick={() => setIsGalleryOpen(true)}
              title="Local Gallery & Saved Sessions"
              className="flex items-center gap-1.5 px-2.5 py-1 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white rounded-xl text-xs font-semibold border border-white/10 transition-all active:scale-95"
            >
              <FolderOpen className="w-3.5 h-3.5 text-accent-cyan" />
              <span className="hidden sm:inline">Gallery</span>
            </button>
          )}

          <button
            onClick={() => setIsOperatorOpen(true)}
            title="Operator Controls & Business Console (PIN Protected)"
            className="flex items-center gap-1 px-2.5 py-1 bg-white/5 hover:bg-white/10 text-slate-300 hover:text-white rounded-xl text-xs font-semibold border border-white/10 transition-all active:scale-95"
          >
            <Lock className="w-3.5 h-3.5 text-amber-400" />
            <span className="hidden lg:inline">Operator</span>
          </button>

          {filledPhotoCount > 0 && (
            <button
              onClick={() => setIsEditorOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1 bg-studio-800 hover:bg-studio-700 text-slate-200 border border-white/10 rounded-xl text-xs font-bold transition-all active:scale-95"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-accent-amber" />
              <span>Editor</span>
            </button>
          )}

          {filledPhotoCount > 0 && (
            <button
              onClick={() => setIsExportOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1 bg-gradient-to-r from-rose-500 to-pink-500 text-white rounded-xl text-xs font-bold shadow-md hover:opacity-90 transition-opacity active:scale-95"
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>
          )}
        </div>
      </header>

      {/* MAIN VIEWPORT CONTAINER */}
      <main className="flex-1 w-full min-h-0 overflow-hidden">
        <div className="flex flex-col md:grid md:grid-cols-12 h-full gap-2.5 md:gap-3.5 p-2 md:p-3.5 min-h-0">
          
          {/* LEFT / HERO COLUMN: Viewfinder & Filter Bar */}
          <div className="flex-1 md:col-span-7 lg:col-span-8 h-full flex flex-col gap-2 md:gap-3 min-h-0">
            <div className="flex-1 min-h-0">
              <CameraViewfinder
                camera={camera}
                activeFilterId={activeFilterId}
                onStartBurst={handleStartBurst}
                onManualCapture={handleManualCapture}
                photos={photos}
                photosCount={filledPhotoCount}
              />
            </div>

            <div className="flex-shrink-0">
              <FilterControls
                activeFilterId={activeFilterId}
                onSelectFilter={setActiveFilterId}
              />
            </div>

            {/* Mobile-Only Bottom Navigation Dock */}
            <div className="flex-shrink-0 grid grid-cols-3 gap-2 pb-0.5 md:hidden">
              <button
                onClick={() => setMobileDrawer('templates')}
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-2xl bg-studio-900 border border-studio-700/80 text-xs font-bold text-slate-200 active:bg-studio-800"
              >
                <Layers className="w-3.5 h-3.5 text-accent-pink" />
                <span>Frames</span>
              </button>

              <button
                onClick={() => setMobileDrawer('strip')}
                className="relative flex items-center justify-center gap-1.5 py-2 px-2 rounded-2xl bg-studio-900 border border-studio-700/80 text-xs font-bold text-slate-200 active:bg-studio-800"
              >
                <ImageIcon className="w-3.5 h-3.5 text-accent-cyan" />
                <span>Strip</span>
                {filledPhotoCount > 0 && (
                  <span className="w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] flex items-center justify-center font-mono">
                    {filledPhotoCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => (eventConfig.kioskEnabled ? setIsOperatorOpen(true) : setIsGalleryOpen(true))}
                className="flex items-center justify-center gap-1.5 py-2 px-2 rounded-2xl bg-studio-900 border border-studio-700/80 text-xs font-bold text-slate-200 active:bg-studio-800"
              >
                {eventConfig.kioskEnabled ? (
                  <>
                    <Lock className="w-3.5 h-3.5 text-accent-amber" />
                    <span>Operator</span>
                  </>
                ) : (
                  <>
                    <FolderOpen className="w-3.5 h-3.5 text-accent-amber" />
                    <span>Gallery</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* RIGHT COLUMN (Desktop / iPad): Template Selection & Live Strip Preview */}
          <div className="hidden md:flex md:col-span-5 lg:col-span-4 h-full flex-col gap-3 min-h-0">
            <div className="flex-shrink-0">
              <TemplateSelector
                selectedTemplateId={selectedTemplateId}
                onSelectTemplate={handleSelectTemplate}
                selectedPaperColor={paperColor}
                onSelectPaperColor={setPaperColor}
                customTemplates={customTemplates}
                onAddCustomTemplate={(t) => setCustomTemplates((prev) => [t, ...prev])}
                onDeleteCustomTemplate={(id) => setCustomTemplates((prev) => prev.filter((t) => t.id !== id))}
                onOpenFrameDesigner={() => setIsFrameDesignerOpen(true)}
              />
            </div>

            <div className="flex-1 min-h-0">
              <PhotoStripCanvas
                template={activeTemplate}
                photos={photos}
                filterId={activeFilterId}
                filterIntensity={filterIntensity}
                adjustments={adjustments}
                photoTransforms={photoTransforms}
                paperColor={paperColor}
                paperPattern={paperPattern}
                borders={borders}
                stickers={stickers}
                texts={texts}
                eventMeta={eventConfig}
                onResetPhotos={handleResetPhotos}
                onOpenEditor={() => setIsEditorOpen(true)}
                onOpenExport={() => setIsExportOpen(true)}
              />
            </div>
          </div>

        </div>
      </main>

      {/* MOBILE BOTTOM SHEET / DRAWER */}
      {mobileDrawer && (
        <div className="fixed inset-0 z-40 md:hidden flex flex-col justify-end bg-black/70 backdrop-blur-sm animate-fade-in">
          <div className="flex-1" onClick={() => setMobileDrawer(null)} />

          <div className="w-full max-h-[82dvh] bg-studio-900 border-t border-studio-700 rounded-t-3xl p-4 flex flex-col gap-3 shadow-2xl animate-slide-up overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-white/5">
              <span className="text-sm font-bold text-white capitalize">
                {mobileDrawer === 'templates' ? 'Choose Photobooth Frame' : 'Live Strip Preview'}
              </span>
              <button
                onClick={() => setMobileDrawer(null)}
                className="p-1.5 rounded-full bg-white/10 text-slate-300 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {mobileDrawer === 'templates' ? (
              <TemplateSelector
                selectedTemplateId={selectedTemplateId}
                onSelectTemplate={(id) => {
                  handleSelectTemplate(id);
                  setMobileDrawer(null);
                }}
                selectedPaperColor={paperColor}
                onSelectPaperColor={setPaperColor}
                customTemplates={customTemplates}
                onAddCustomTemplate={(t) => setCustomTemplates((prev) => [t, ...prev])}
                onDeleteCustomTemplate={(id) => setCustomTemplates((prev) => prev.filter((t) => t.id !== id))}
                onOpenFrameDesigner={() => {
                  setMobileDrawer(null);
                  setIsFrameDesignerOpen(true);
                }}
              />
            ) : (
              <div className="h-[60vh]">
                <PhotoStripCanvas
                  template={activeTemplate}
                  photos={photos}
                  filterId={activeFilterId}
                  filterIntensity={filterIntensity}
                  adjustments={adjustments}
                  photoTransforms={photoTransforms}
                  paperColor={paperColor}
                  paperPattern={paperPattern}
                  borders={borders}
                  stickers={stickers}
                  texts={texts}
                  eventMeta={eventConfig}
                  onResetPhotos={handleResetPhotos}
                  onOpenEditor={() => {
                    setMobileDrawer(null);
                    setIsEditorOpen(true);
                  }}
                  onOpenExport={() => {
                    setMobileDrawer(null);
                    setIsExportOpen(true);
                  }}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODALS */}
      <PhotoReviewModal
        isOpen={isReviewOpen}
        onClose={() => setIsReviewOpen(false)}
        photos={photos}
        captureCount={camera.captureCount || activeTemplate?.slotCount || 4}
        onRetakeShot={handleRetakeShot}
        onReplaceShot={handleReplaceShot}
        onDeleteShot={handleDeleteShot}
        onSwapShots={handleSwapShots}
        onContinueToEditor={() => {
          setIsReviewOpen(false);
          setIsEditorOpen(true);
        }}
      />

      <StudioEditorModal
        isOpen={isEditorOpen}
        onClose={() => setIsEditorOpen(false)}
        initialProject={loadedProject}
        projectId={activeProjectId}
        photos={photos}
        sessionVideo={sessionVideo}
        template={activeTemplate}
        customTemplates={customTemplates}
        filterId={activeFilterId}
        filterIntensity={filterIntensity}
        adjustments={adjustments}
        photoTransforms={photoTransforms}
        paperColor={paperColor}
        paperPattern={paperPattern}
        borders={borders}
        stickers={stickers}
        texts={texts}
        eventMeta={eventConfig}
        onApplyDesign={handleApplyEditorDesign}
        onOpenExport={(designConfig) => {
          handleApplyEditorDesign(designConfig);
          setIsEditorOpen(false);
          setIsExportOpen(true);
        }}
        onSaveToGallerySuccess={(saved) => {
          if (saved?.id) setActiveProjectId(saved.id);
        }}
      />

      <ExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        template={activeTemplate}
        photos={photos}
        sessionVideo={sessionVideo}
        filterId={activeFilterId}
        filterIntensity={filterIntensity}
        adjustments={adjustments}
        photoTransforms={photoTransforms}
        paperColor={paperColor}
        paperPattern={paperPattern}
        borders={borders}
        stickers={stickers}
        texts={texts}
        eventMeta={eventConfig}
        onUpdateFilter={setActiveFilterId}
        onOpenPrintStudio={handleOpenPrintStudio}
        onOpenGuestDelivery={handleOpenGuestDelivery}
      />

      <LocalGalleryModal
        isOpen={isGalleryOpen}
        onClose={() => setIsGalleryOpen(false)}
        onLoadProject={handleLoadProject}
        onOpenExport={() => setIsExportOpen(true)}
      />

      <PrintStudioModal
        isOpen={isPrintOpen}
        onClose={() => setIsPrintOpen(false)}
        stripCanvas={printCanvasTarget}
        projectTitle={eventConfig?.eventName || activeTemplate?.name || 'RetroBooth Strip'}
        defaultFormat={eventConfig?.defaultPrintFormat || '4x6-duo'}
      />

      <FrameDesignerModal
        isOpen={isFrameDesignerOpen}
        onClose={() => setIsFrameDesignerOpen(false)}
        onSaveTemplate={(savedTpl) => {
          setCustomTemplates((prev) => [savedTpl, ...prev]);
          handleSelectTemplate(savedTpl.id);
        }}
      />

      <GuestDeliveryModal
        isOpen={isGuestDeliveryOpen}
        onClose={() => setIsGuestDeliveryOpen(false)}
        stripCanvas={deliveryCanvasTarget}
        eventConfig={eventConfig}
        projectId={activeProjectId}
      />

      <KioskAttractScreen
        isOpen={isKioskAttractOpen}
        eventConfig={eventConfig}
        onStartSession={() => {
          handleResetPhotos();
          setIsKioskAttractOpen(false);
        }}
        onOpenOperator={() => setIsOperatorOpen(true)}
      />

      <OperatorPanelModal
        isOpen={isOperatorOpen}
        onClose={() => setIsOperatorOpen(false)}
        eventConfig={eventConfig}
        onUpdateEventConfig={(next) => setEventConfig(next)}
        onOpenBusinessManager={() => setIsBusinessOpen(true)}
        onOpenFrameDesigner={() => setIsFrameDesignerOpen(true)}
        onStartKioskMode={() => {
          handleResetPhotos();
          setIsKioskAttractOpen(true);
        }}
      />

      <BusinessManagerModal
        isOpen={isBusinessOpen}
        onClose={() => setIsBusinessOpen(false)}
      />

    </div>
  );
}
