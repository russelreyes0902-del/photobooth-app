import React, { useState, useRef, useEffect } from 'react';
import { 
  Printer, 
  Download, 
  Scissors, 
  X, 
  AlertCircle,
  Copy,
  Check,
  RotateCcw,
} from 'lucide-react';
import { PRINT_FORMATS, calculatePrintSheetPlacements } from '../utils/printLayout.js';
import { injectPngDpi } from '../utils/pngDpi.js';
import { putStoreRecord, getAllStoreRecords } from '../utils/storage.js';

export default function PrintStudioModal({
  isOpen,
  onClose,
  stripCanvas,
  projectTitle = 'RetroBooth Strip',
  defaultFormat = '4x6-duo',
}) {
  const [paperFormat, setPaperFormat] = useState(defaultFormat || '4x6-duo');
  const [includeCutMarks, setIncludeCutMarks] = useState(true);
  const [copyCount, setCopyCount] = useState(1);
  const [isRendering, setIsRendering] = useState(false);
  const [isSheetReady, setIsSheetReady] = useState(false);
  const [renderError, setRenderError] = useState(null);
  const [printJobs, setPrintJobs] = useState([]);
  const [statusMessage, setStatusMessage] = useState(null);
  const printCanvasRef = useRef(null);

  const currentSpec = PRINT_FORMATS[paperFormat] || PRINT_FORMATS['4x6-duo'];

  useEffect(() => {
    if (defaultFormat && PRINT_FORMATS[defaultFormat]) {
      setPaperFormat(defaultFormat);
    }
  }, [defaultFormat]);

  // Load recent print jobs history cleanly from IndexedDB
  const refreshPrintJobs = async () => {
    try {
      const jobs = await getAllStoreRecords('printJobs');
      setPrintJobs((jobs || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 6));
    } catch (e) {}
  };

  useEffect(() => {
    if (isOpen) {
      setRenderError(null);
      setStatusMessage(null);
      refreshPrintJobs();
    }
  }, [isOpen]);

  // Render print sheet canvas whenever strip or layout format changes
  useEffect(() => {
    if (!isOpen) return;

    const renderSheet = () => {
      setIsSheetReady(false);
      setRenderError(null);

      try {
        setIsRendering(true);
        if (!stripCanvas || stripCanvas.width <= 0 || stripCanvas.height <= 0) {
          setRenderError('Source photo strip canvas is empty or not ready.');
          return;
        }

        const canvas = printCanvasRef.current;
        if (!canvas) return;

        const { spec, placements, cutLines } = calculatePrintSheetPlacements(
          paperFormat,
          stripCanvas.width,
          stripCanvas.height
        );

        canvas.width = spec.width;
        canvas.height = spec.height;

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setRenderError('Could not initialize 2D print context.');
          return;
        }

        // White paper base
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, spec.width, spec.height);

        // Draw each aspect-preserved strip inside its target grid cell
        for (const box of placements) {
          ctx.drawImage(stripCanvas, box.x, box.y, box.width, box.height);
        }

        // Draw dashed cut guides
        if (includeCutMarks && cutLines.length > 0) {
          ctx.save();
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = Math.max(2, Math.round(spec.width * 0.0015));
          ctx.setLineDash([14, 14]);
          for (const line of cutLines) {
            ctx.beginPath();
            ctx.moveTo(line.x1, line.y1);
            ctx.lineTo(line.x2, line.y2);
            ctx.stroke();
          }

          ctx.fillStyle = '#64748b';
          ctx.font = `700 ${Math.round(Math.max(18, spec.width * 0.015))}px monospace`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          for (const line of cutLines) {
            if (line.orientation === 'vertical') {
              ctx.fillText('✂ CUT', line.x1, Math.round(spec.height * 0.5));
            }
          }
          ctx.restore();
        }

        setIsSheetReady(true);
      } catch (err) {
        console.warn('Print render error:', err);
        setRenderError(err?.message || 'Failed to render printable sheet.');
      } finally {
        setIsRendering(false);
      }
    };

    renderSheet();
  }, [isOpen, stripCanvas, paperFormat, includeCutMarks]);

  if (!isOpen) return null;

  const logPrintJob = async (status, copies, errorMsg = null) => {
    try {
      await putStoreRecord('printJobs', {
        id: `print_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        title: projectTitle,
        format: currentSpec.id,
        formatName: currentSpec.name,
        copies,
        status,
        errorMsg,
        createdAt: Date.now(),
      });
      refreshPrintJobs();
    } catch (e) {}
  };

  const handlePrint = async (overrideCopies = copyCount) => {
    setRenderError(null);
    if (isRendering || !isSheetReady) return;

    const canvas = printCanvasRef.current;
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
      setRenderError('Printable sheet canvas is invalid.');
      await logPrintJob('failed', overrideCopies, 'Empty print canvas');
      return;
    }

    let dataUrl = '';
    try {
      dataUrl = canvas.toDataURL('image/png', 1.0);
    } catch (err) {
      setRenderError('Failed to serialize print sheet for browser print.');
      await logPrintJob('failed', overrideCopies, err?.message);
      return;
    }

    const printWindow = window.open('', '_blank', 'width=900,height=1100');
    if (!printWindow) {
      setRenderError('Pop-up blocked by browser. Allow pop-ups for this site or download the 300-DPI PNG below.');
      await logPrintJob('failed', overrideCopies, 'Popup blocked');
      return;
    }

    const pageMarkup = Array.from({ length: Math.max(1, overrideCopies) })
      .map(
        () => `
        <div class="sheet-page">
          <img src="${dataUrl}" />
        </div>`
      )
      .join('\n');

    printWindow.document.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Print Sheet (${currentSpec.name}) - RetroBooth Studio</title>
          <style>
            @page {
              size: ${currentSpec.pageCssSize};
              margin: 0mm;
            }
            * { box-sizing: border-box; }
            html, body {
              margin: 0;
              padding: 0;
              background: #ffffff;
            }
            .sheet-page {
              width: ${currentSpec.physicalWidthIn}in;
              height: ${currentSpec.physicalHeightIn}in;
              display: flex;
              align-items: center;
              justify-content: center;
              page-break-after: always;
              break-after: page;
              overflow: hidden;
            }
            .sheet-page:last-child {
              page-break-after: auto;
              break-after: auto;
            }
            img {
              width: 100%;
              height: 100%;
              object-fit: contain;
              display: block;
            }
          </style>
        </head>
        <body>
          ${pageMarkup}
          <script>
            window.addEventListener('load', function() {
              setTimeout(function() {
                window.focus();
                window.print();
              }, 150);
            });
          </script>
        </body>
      </html>
    `);
    printWindow.document.close();

    await logPrintJob('completed', overrideCopies);
    setStatusMessage(`Sent ${overrideCopies} copy sheet(s) to browser print dialog.`);
    setTimeout(() => setStatusMessage(null), 3000);
  };

  const handleDownloadPrintFile = async () => {
    setRenderError(null);
    if (isRendering || !isSheetReady) return;
    const canvas = printCanvasRef.current;
    if (!canvas || canvas.width <= 0 || canvas.height <= 0) {
      setRenderError('Printable sheet canvas is not ready.');
      return;
    }

    try {
      const rawBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png', 1.0));
      if (!rawBlob) throw new Error('PNG encoding failed.');

      const dpiBlob = await injectPngDpi(rawBlob, currentSpec.dpi);
      const url = URL.createObjectURL(dpiBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `retrobooth-print-300dpi-${paperFormat}-${Date.now()}.png`;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        try {
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        } catch (e) {}
      }, 60000);

      await logPrintJob('exported-png', copyCount);
      setStatusMessage(`Downloaded ${currentSpec.width}×${currentSpec.height} PNG (300 DPI metadata embedded).`);
      setTimeout(() => setStatusMessage(null), 3500);
    } catch (e) {
      setRenderError(e?.message || 'Could not export print PNG.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md animate-fade-in select-none">
      <div className="relative w-full max-w-4xl h-[90vh] max-h-[780px] bg-studio-950 border border-studio-700 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-studio-900/60">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-rose-500 to-pink-500 flex items-center justify-center text-white">
              <Printer className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">Print Studio & Photolab Sheet</h2>
              <p className="text-xs text-slate-400">
                {currentSpec.width}×{currentSpec.height}px • {currentSpec.physicalWidthIn}"×{currentSpec.physicalHeightIn}" @ 300 DPI pHYs
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          
          {/* Canvas Print Preview — aspect ratio matches actual paper sheet! */}
          <div className="flex-1 bg-black/60 p-4 flex items-center justify-center relative overflow-hidden">
            <div
              className="relative max-h-full max-w-full h-full rounded-xl overflow-hidden shadow-2xl border border-white/20 bg-white flex items-center justify-center"
              style={{ aspectRatio: `${currentSpec.width} / ${currentSpec.height}` }}
            >
              <canvas
                ref={printCanvasRef}
                className="w-full h-full object-contain"
              />
              {isRendering && (
                <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                  <div className="w-7 h-7 border-2 border-rose-500/30 border-t-rose-500 rounded-full animate-spin" />
                </div>
              )}
            </div>
          </div>

          {/* Right Layout & Action Panel */}
          <div className="w-full md:w-80 bg-studio-900/90 border-t md:border-t-0 md:border-l border-white/10 p-5 flex flex-col justify-between overflow-y-auto gap-4">
            <div className="flex flex-col gap-3.5">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-400 block mb-2">
                  Paper Layout Format
                </span>

                <div className="flex flex-col gap-2">
                  {Object.values(PRINT_FORMATS).map((f) => (
                    <button
                      key={f.id}
                      onClick={() => setPaperFormat(f.id)}
                      className={`p-2.5 rounded-2xl text-left border transition-all ${
                        paperFormat === f.id
                          ? 'bg-rose-500/20 border-rose-400 text-white shadow-sm'
                          : 'bg-black/30 border-white/5 text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      <span className="text-xs font-bold block">{f.name}</span>
                      <span className="text-[10px] text-slate-400 block mt-0.5">{f.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Copy Quantity Selector */}
              <div className="flex items-center justify-between p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="flex items-center gap-2">
                  <Copy className="w-3.5 h-3.5 text-accent-cyan" />
                  <span className="text-xs font-bold text-slate-200">Print Copies</span>
                </div>
                <div className="flex items-center gap-1">
                  {[1, 2, 4].map((n) => (
                    <button
                      key={n}
                      onClick={() => setCopyCount(n)}
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${
                        copyCount === n
                          ? 'bg-rose-500 text-white'
                          : 'bg-white/5 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {n}×
                    </button>
                  ))}
                </div>
              </div>

              {/* Cut marks toggle */}
              <div className="flex items-center justify-between p-3 rounded-2xl bg-black/40 border border-white/5">
                <div className="flex items-center gap-2">
                  <Scissors className="w-4 h-4 text-accent-amber" />
                  <span className="text-xs font-bold text-slate-200">Dashed Cut Guides</span>
                </div>
                <input
                  type="checkbox"
                  checked={includeCutMarks}
                  onChange={(e) => setIncludeCutMarks(e.target.checked)}
                  className="accent-rose-500 w-4 h-4 cursor-pointer"
                />
              </div>

              {/* Honest DPI note */}
              <div className="p-2.5 rounded-2xl bg-black/30 border border-white/5 text-[10px] text-slate-400 leading-relaxed">
                <span className="font-bold text-slate-300 block mb-0.5">Print Driver Calibration Note</span>
                Exported PNG embeds a 300 DPI <code className="text-slate-300">pHYs</code> header ({currentSpec.width}×{currentSpec.height}px). For exact physical size when printing from the browser dialog, set printer scale to <strong className="text-slate-200">100% (Actual Size)</strong> and margins to None.
              </div>

              {/* Recent Print History */}
              {printJobs.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Recent Print Log
                  </span>
                  <div className="space-y-1 max-h-24 overflow-y-auto">
                    {printJobs.map((job) => (
                      <div key={job.id} className="flex items-center justify-between px-2 py-1 rounded-lg bg-black/30 text-[10px] text-slate-300">
                        <span className="truncate flex-1">{job.formatName} ({job.copies}×)</span>
                        <span className={job.status === 'failed' ? 'text-rose-400 font-bold' : 'text-emerald-400 font-bold'}>
                          {job.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Alerts & Actions */}
            <div className="flex flex-col gap-2 pt-3 border-t border-white/10">
              {renderError && (
                <div className="flex items-start gap-1.5 p-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-300">
                  <AlertCircle className="w-3.5 h-3.5 flex-shrink-0 mt-0.5" />
                  <span>{renderError}</span>
                </div>
              )}
              {statusMessage && (
                <div className="flex items-center gap-1.5 p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-[11px] text-emerald-300">
                  <Check className="w-3.5 h-3.5 flex-shrink-0" />
                  <span>{statusMessage}</span>
                </div>
              )}

              <button
                onClick={() => handlePrint(copyCount)}
                disabled={isRendering || !isSheetReady}
                className="w-full py-3 bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-xl font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-rose-500/25 active:scale-95 transition-all"
              >
                <Printer className="w-4 h-4" />
                <span>Print Document ({copyCount}×)</span>
              </button>

              <button
                onClick={handleDownloadPrintFile}
                disabled={isRendering || !isSheetReady}
                className="w-full py-2.5 bg-studio-800 hover:bg-studio-700 disabled:opacity-40 disabled:cursor-not-allowed text-slate-200 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 border border-white/10 active:scale-95 transition-all"
              >
                <Download className="w-3.5 h-3.5 text-accent-cyan" />
                <span>Download 300-DPI Print PNG</span>
              </button>
            </div>

          </div>

        </div>

      </div>
    </div>
  );
}
