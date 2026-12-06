import React, { useState, useRef, useEffect } from 'react';
import {
  Layers,
  Upload,
  Plus,
  Trash2,
  Save,
  X,
  Check,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import { validateUploadedImageFile, revokeTrackedUrl } from '../utils/mediaManager.js';
import { generateCutoutSlots } from '../utils/geometry.js';
import { saveCustomTemplate } from '../utils/storage.js';

const CANVAS_PRESETS = [
  { id: 'strip', name: '2×6" Classic Strip', width: 1200, height: 3600 },
  { id: 'postcard', name: '4×6" Portrait Card', width: 1200, height: 1800 },
  { id: 'landscape', name: '4×6" Landscape Card', width: 1800, height: 1200 },
  { id: 'square', name: 'Square Block', width: 2000, height: 2200 },
];

export default function FrameDesignerModal({ isOpen, onClose, onSaveTemplate }) {
  const fileInputRef = useRef(null);
  const previewCanvasRef = useRef(null);

  const [name, setName] = useState('Custom Event Frame');
  const [category, setCategory] = useState('custom');
  const [layoutPreset, setLayoutPreset] = useState('strip');
  const [baseWidth, setBaseWidth] = useState(1200);
  const [baseHeight, setBaseHeight] = useState(3600);
  const [overlayDataUrl, setOverlayDataUrl] = useState(null);
  const [defaultPaper, setDefaultPaper] = useState('#ffffff');
  const [cutouts, setCutouts] = useState(() =>
    generateCutoutSlots({ count: 4, baseWidth: 1200, baseHeight: 3600, layout: 'strip' })
  );
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  const handlePresetChange = (presetId) => {
    const p = CANVAS_PRESETS.find((x) => x.id === presetId) || CANVAS_PRESETS[0];
    setLayoutPreset(p.id);
    setBaseWidth(p.width);
    setBaseHeight(p.height);
    const nextSlots = generateCutoutSlots({
      count: cutouts.length || 4,
      baseWidth: p.width,
      baseHeight: p.height,
      layout: p.id === 'landscape' || p.id === 'square' ? 'grid' : 'strip',
      paddingX: Math.round(p.width * 0.06),
      paddingY: Math.round(p.height * 0.04),
      footerHeight: Math.round(p.height * 0.08),
      gap: Math.round(Math.min(p.width, p.height) * 0.03),
      radius: 14,
    });
    setCutouts(nextSlots);
    setSelectedIdx(0);
  };

  const handleOverlayUpload = async (e) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const validation = await validateUploadedImageFile(file, {
        maxSizeBytes: 25 * 1024 * 1024,
        requireTransparencySupport: true,
      });
      if (!validation.valid) {
        setErrorMsg(validation.error);
        return;
      }
      if (validation.objectUrl) revokeTrackedUrl(validation.objectUrl);

      const reader = new FileReader();
      reader.onload = (ev) => {
        const dataUrl = ev.target?.result;
        setOverlayDataUrl(dataUrl);
        // Adapt dimensions naturally to uploaded frame image aspect
        const w = validation.width;
        const h = validation.height;
        setBaseWidth(w);
        setBaseHeight(h);
        const aspect = w / h;
        const layout = aspect > 0.75 ? 'grid' : 'strip';
        setCutouts(
          generateCutoutSlots({
            count: cutouts.length || 4,
            baseWidth: w,
            baseHeight: h,
            layout,
            paddingX: Math.round(w * 0.06),
            paddingY: Math.round(h * 0.04),
            footerHeight: Math.round(h * 0.14),
            gap: Math.round(w * 0.03),
            radius: 12,
          })
        );
      };
      reader.readAsDataURL(file);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to read frame overlay PNG.');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSetSlotCount = (newCount) => {
    const safeCount = Math.max(1, Math.min(8, newCount));
    const isGrid = layoutPreset === 'square' || layoutPreset === 'landscape' || safeCount === 6;
    const regenerated = generateCutoutSlots({
      count: safeCount,
      baseWidth,
      baseHeight,
      layout: isGrid ? 'grid' : 'strip',
      paddingX: Math.round(baseWidth * 0.06),
      paddingY: Math.round(baseHeight * 0.04),
      footerHeight: Math.round(baseHeight * 0.08),
      gap: Math.round(Math.min(baseWidth, baseHeight) * 0.03),
      radius: 14,
    });
    setCutouts(regenerated);
    setSelectedIdx(0);
  };

  const updateSlot = (idx, patch) => {
    setCutouts((prev) =>
      prev.map((c, i) => (i === idx ? { ...c, ...patch } : c))
    );
  };

  // Live designer canvas render
  useEffect(() => {
    if (!isOpen || !previewCanvasRef.current) return;
    const canvas = previewCanvasRef.current;
    const scale = Math.min(1, 900 / Math.max(baseWidth, baseHeight));
    const cw = Math.max(100, Math.round(baseWidth * scale));
    const ch = Math.max(100, Math.round(baseHeight * scale));
    canvas.width = cw;
    canvas.height = ch;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = defaultPaper;
    ctx.fillRect(0, 0, cw, ch);

    cutouts.forEach((c, idx) => {
      const sx = c.x * scale;
      const sy = c.y * scale;
      const sw = c.width * scale;
      const sh = c.height * scale;
      const sr = (c.radius || 0) * scale;

      ctx.save();
      ctx.beginPath();
      if (sr > 0 && typeof ctx.roundRect === 'function') {
        ctx.roundRect(sx, sy, sw, sh, sr);
      } else {
        ctx.rect(sx, sy, sw, sh);
      }
      ctx.fillStyle = idx === selectedIdx ? 'rgba(244, 63, 94, 0.25)' : 'rgba(148, 163, 184, 0.35)';
      ctx.fill();
      ctx.lineWidth = idx === selectedIdx ? 3 : 1.5;
      ctx.strokeStyle = idx === selectedIdx ? '#f43f5e' : '#64748b';
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.font = `700 ${Math.max(12, Math.round(sw * 0.12))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`#${idx + 1}`, sx + sw / 2, sy + sh / 2);
      ctx.restore();
    });

    if (overlayDataUrl) {
      const img = new Image();
      img.onload = () => {
        ctx.drawImage(img, 0, 0, cw, ch);
      };
      img.src = overlayDataUrl;
    }
  }, [isOpen, baseWidth, baseHeight, cutouts, selectedIdx, defaultPaper, overlayDataUrl]);

  if (!isOpen) return null;

  const activeSlot = cutouts[selectedIdx] || cutouts[0];

  const handleSave = async () => {
    setErrorMsg(null);
    if (!cutouts || cutouts.length === 0) {
      setErrorMsg('Template must have at least 1 cutout slot.');
      return;
    }
    setIsSaving(true);
    try {
      const targetScale = 1200 / baseWidth;
      const newTemplate = {
        id: `custom_${Date.now()}`,
        name: name.trim() || 'Custom Frame',
        subtitle: `${cutouts.length}-Cut Custom Layout`,
        category,
        slotCount: cutouts.length,
        layout: layoutPreset === 'landscape' || layoutPreset === 'square' ? 'grid' : 'strip',
        src: overlayDataUrl || null,
        baseWidth,
        baseHeight,
        exportWidth: Math.round(baseWidth * (baseWidth < 1000 ? targetScale : 1)),
        exportHeight: Math.round(baseHeight * (baseWidth < 1000 ? targetScale : 1)),
        tag: 'Designer',
        accentColor: '#ec4899',
        defaultPaper,
        cutouts: cutouts.map((c, idx) => ({ ...c, index: idx })),
      };
      const saved = await saveCustomTemplate(newTemplate);
      if (onSaveTemplate) onSaveTemplate(saved);
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to save custom frame.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-55 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md animate-fade-in select-none">
      <div className="relative w-full max-w-5xl h-[92vh] max-h-[820px] bg-studio-950 border border-studio-700 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-studio-900/70">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-rose-500 to-purple-500 flex items-center justify-center text-white">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">Custom Frame & Slot Designer</h2>
              <p className="text-xs text-slate-400">Upload transparent PNG overlays & customize 1–8 photo cutouts</p>
            </div>
          </div>

          <button onClick={onClose} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Preview Area */}
          <div className="flex-1 bg-black/70 p-4 flex items-center justify-center overflow-hidden">
            <div
              className="relative max-h-full max-w-full h-full rounded-xl overflow-hidden shadow-2xl border border-white/20 bg-white flex items-center justify-center"
              style={{ aspectRatio: `${baseWidth} / ${baseHeight}` }}
            >
              <canvas ref={previewCanvasRef} className="w-full h-full object-contain" />
            </div>
          </div>

          {/* Controls */}
          <div className="w-full md:w-96 bg-studio-900 border-t md:border-t-0 md:border-l border-white/10 p-5 flex flex-col justify-between overflow-y-auto gap-4">
            <div className="flex flex-col gap-3.5 text-xs">
              {errorMsg && (
                <div className="flex items-center gap-1.5 p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div>
                <label className="text-[11px] font-bold text-slate-300 block mb-1">Template Name</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
                  maxLength={28}
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] font-bold text-slate-300 block mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full bg-studio-950 border border-white/15 rounded-xl px-2 py-2 text-xs text-white"
                  >
                    <option value="wedding">Wedding</option>
                    <option value="birthday">Birthday & Fiesta</option>
                    <option value="corporate">Corporate</option>
                    <option value="glam">Glam & Studio</option>
                    <option value="minimalist">Minimalist</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-300 block mb-1">Base Paper</label>
                  <input
                    type="color"
                    value={defaultPaper}
                    onChange={(e) => setDefaultPaper(e.target.value)}
                    className="w-full h-9 bg-studio-950 border border-white/15 rounded-xl p-1 cursor-pointer"
                  />
                </div>
              </div>

              {/* Transparent PNG Upload */}
              <div>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full py-2 px-3 bg-white/5 hover:bg-white/10 border border-white/15 rounded-xl font-bold text-slate-200 flex items-center justify-center gap-2"
                >
                  <Upload className="w-3.5 h-3.5 text-accent-cyan" />
                  <span>{overlayDataUrl ? 'Replace Transparent PNG Overlay' : 'Upload Transparent PNG Overlay'}</span>
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/webp"
                  className="hidden"
                  onChange={handleOverlayUpload}
                />
              </div>

              {/* Paper Dimensions */}
              <div>
                <span className="text-[11px] font-bold text-slate-300 block mb-1">Aspect Preset</span>
                <div className="grid grid-cols-2 gap-1.5">
                  {CANVAS_PRESETS.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => handlePresetChange(p.id)}
                      className={`py-1.5 px-2 rounded-xl font-semibold text-[11px] border ${
                        layoutPreset === p.id
                          ? 'bg-rose-500/20 border-rose-400 text-white'
                          : 'bg-black/30 border-white/10 text-slate-300'
                      }`}
                    >
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Cutout Slot Count */}
              <div>
                <span className="text-[11px] font-bold text-slate-300 block mb-1">Photo Slots ({cutouts.length})</span>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 6].map((cnt) => (
                    <button
                      key={cnt}
                      onClick={() => handleSetSlotCount(cnt)}
                      className={`flex-1 py-1.5 rounded-xl font-bold border ${
                        cutouts.length === cnt
                          ? 'bg-rose-500 text-white border-rose-400'
                          : 'bg-black/30 text-slate-300 border-white/10'
                      }`}
                    >
                      {cnt}
                    </button>
                  ))}
                </div>
              </div>

              {/* Edit Individual Slot */}
              {activeSlot && (
                <div className="p-3 rounded-2xl bg-black/40 border border-white/10 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-rose-300">Edit Slot #{selectedIdx + 1}</span>
                    <div className="flex items-center gap-1">
                      {cutouts.map((_, i) => (
                        <button
                          key={i}
                          onClick={() => setSelectedIdx(i)}
                          className={`w-5 h-5 rounded text-[10px] font-bold ${
                            i === selectedIdx ? 'bg-rose-500 text-white' : 'bg-white/10 text-slate-300'
                          }`}
                        >
                          {i + 1}
                        </button>
                      ))}
                    </div>
                  </div>

                  {[
                    { label: 'X Position', key: 'x', min: 0, max: Math.max(100, baseWidth - 50) },
                    { label: 'Y Position', key: 'y', min: 0, max: Math.max(100, baseHeight - 50) },
                    { label: 'Slot Width', key: 'width', min: 80, max: baseWidth },
                    { label: 'Slot Height', key: 'height', min: 80, max: baseHeight },
                    { label: 'Corner Radius', key: 'radius', min: 0, max: 60 },
                  ].map((ctrl) => (
                    <div key={ctrl.key}>
                      <div className="flex justify-between text-[10px] text-slate-400">
                        <span>{ctrl.label}</span>
                        <span className="font-mono text-white">{Math.round(activeSlot[ctrl.key] || 0)}px</span>
                      </div>
                      <input
                        type="range"
                        min={ctrl.min}
                        max={ctrl.max}
                        value={activeSlot[ctrl.key] || 0}
                        onChange={(e) => updateSlot(selectedIdx, { [ctrl.key]: Number(e.target.value) })}
                        className="w-full accent-rose-500"
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <button
              onClick={handleSave}
              disabled={isSaving}
              className="w-full py-3 bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white rounded-2xl font-bold text-xs flex items-center justify-center gap-2 shadow-lg"
            >
              <Save className="w-4 h-4" />
              <span>{isSaving ? 'Saving Frame...' : 'Save Custom Frame to Library'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
