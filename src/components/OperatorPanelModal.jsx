import React, { useState, useEffect, useRef } from 'react';
import {
  Lock,
  Unlock,
  X,
  Save,
  Sparkles,
  Upload,
  Trash2,
  HardDrive,
  Briefcase,
  MessageSquareHeart,
  QrCode,
  Printer,
  Check,
  AlertCircle,
  Layers,
} from 'lucide-react';
import { verifyOperatorPin, saveEventConfig } from '../utils/eventConfig.js';
import { validateUploadedImageFile, revokeTrackedUrl } from '../utils/mediaManager.js';
import { getStorageEstimate, purgeProjectsOlderThan, getAllStoreRecords } from '../utils/storage.js';
import { PRINT_FORMATS } from '../utils/printLayout.js';

export default function OperatorPanelModal({
  isOpen,
  onClose,
  eventConfig,
  onUpdateEventConfig,
  onOpenBusinessManager,
  onOpenFrameDesigner,
  onStartKioskMode,
}) {
  const [isUnlocked, setIsUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(null);

  const [activeTab, setActiveTab] = useState('branding'); // 'branding' | 'kiosk' | 'delivery' | 'guestbook'
  const [draft, setDraft] = useState(eventConfig || {});
  const [storageInfo, setStorageInfo] = useState({ usageMb: '0', quotaMb: '0', percentUsed: 0 });
  const [guestbook, setGuestbook] = useState([]);
  const [statusMsg, setStatusMsg] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);

  const logoInputRef = useRef(null);

  useEffect(() => {
    if (isOpen) {
      setIsUnlocked(false);
      setPinInput('');
      setPinError(null);
      setDraft(eventConfig || {});
      setStatusMsg(null);
      setErrorMsg(null);
    }
  }, [isOpen, eventConfig]);

  useEffect(() => {
    if (isOpen && isUnlocked) {
      getStorageEstimate().then(setStorageInfo).catch(() => {});
      getAllStoreRecords('guestbook')
        .then((list) => setGuestbook((list || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))))
        .catch(() => {});
    }
  }, [isOpen, isUnlocked]);

  if (!isOpen) return null;

  const handlePinSubmit = (e) => {
    e.preventDefault();
    if (verifyOperatorPin(pinInput, eventConfig?.operatorPin || '1234')) {
      setIsUnlocked(true);
      setPinError(null);
    } else {
      setPinError('Incorrect Operator PIN (default is 1234).');
    }
  };

  const handleLogoUpload = async (e) => {
    setErrorMsg(null);
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const res = await validateUploadedImageFile(file, {
        maxSizeBytes: 8 * 1024 * 1024,
        requireTransparencySupport: true,
      });
      if (!res.valid) {
        setErrorMsg(res.error);
        return;
      }
      if (res.objectUrl) revokeTrackedUrl(res.objectUrl);
      const reader = new FileReader();
      reader.onload = (ev) => {
        setDraft((prev) => ({ ...prev, logoDataUrl: ev.target?.result }));
      };
      reader.readAsDataURL(file);
    } catch (err) {
      setErrorMsg('Failed to read logo file.');
    } finally {
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  };

  const handleSave = () => {
    setErrorMsg(null);
    try {
      const saved = saveEventConfig(draft);
      if (onUpdateEventConfig) onUpdateEventConfig(saved);
      setStatusMsg('Operator & event settings saved!');
      setTimeout(() => setStatusMsg(null), 2500);
    } catch (err) {
      setErrorMsg(err?.message || 'Failed to save operator configuration.');
    }
  };

  const handlePurgeOld = async () => {
    const days = Number(draft.retentionDays) || 30;
    if (!window.confirm(`Delete saved non-favorite sessions older than ${days} days?`)) return;
    const removed = await purgeProjectsOlderThan(days, { keepFavorites: true });
    const est = await getStorageEstimate();
    setStorageInfo(est);
    setStatusMsg(`Purged ${removed} expired session(s).`);
    setTimeout(() => setStatusMsg(null), 3000);
  };

  const handleExportGuestbook = () => {
    const blob = new Blob([JSON.stringify(guestbook, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `retrobooth-guestbook-${Date.now()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="fixed inset-0 z-55 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md animate-fade-in select-none">
      <div className="relative w-full max-w-3xl max-h-[90vh] bg-studio-950 border border-studio-700 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-studio-900/70">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 to-rose-500 flex items-center justify-center text-white">
              {isUnlocked ? <Unlock className="w-4 h-4" /> : <Lock className="w-4 h-4" />}
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">Operator & Event Control</h2>
              <p className="text-xs text-slate-400">Protected booth branding, kiosk lock, retention & business tools</p>
            </div>
          </div>

          <button onClick={onClose} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {!isUnlocked ? (
          <form onSubmit={handlePinSubmit} className="p-8 flex flex-col items-center justify-center gap-4 text-center">
            <Lock className="w-10 h-10 text-amber-400" />
            <div>
              <h3 className="text-base font-bold text-white">Enter Operator PIN</h3>
              <p className="text-xs text-slate-400 mt-1">Default PIN is <code className="text-amber-300">1234</code> (changeable once unlocked).</p>
            </div>
            <input
              type="password"
              inputMode="numeric"
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="••••"
              autoFocus
              className="w-44 text-center text-xl tracking-[0.4em] font-mono bg-studio-900 border border-white/20 rounded-2xl px-4 py-3 text-white focus:outline-none focus:border-rose-500"
            />
            {pinError && <p className="text-xs text-rose-400 font-semibold">{pinError}</p>}
            <button
              type="submit"
              className="px-8 py-2.5 bg-gradient-to-r from-rose-500 to-pink-500 text-white rounded-xl text-xs font-bold shadow-lg"
            >
              Unlock Operator Controls
            </button>
          </form>
        ) : (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Sub-Nav Tabs + Quick Launchers */}
            <div className="px-6 py-3 border-b border-white/10 bg-studio-900/40 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {[
                  { id: 'branding', label: 'Event Branding' },
                  { id: 'kiosk', label: 'Kiosk & Print' },
                  { id: 'delivery', label: 'QR Delivery & Storage' },
                  { id: 'guestbook', label: `Guestbook (${guestbook.length})` },
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                      activeTab === t.id ? 'bg-rose-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {onOpenFrameDesigner && (
                  <button
                    onClick={() => {
                      onClose();
                      onOpenFrameDesigner();
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-500/20 hover:bg-purple-500/30 border border-purple-500/30 text-purple-200 rounded-xl text-xs font-bold"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Frame Designer</span>
                  </button>
                )}
                {onOpenBusinessManager && (
                  <button
                    onClick={() => {
                      onClose();
                      onOpenBusinessManager();
                    }}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/30 text-amber-200 rounded-xl text-xs font-bold"
                  >
                    <Briefcase className="w-3.5 h-3.5" />
                    <span>Business Console</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs">
              {statusMsg && (
                <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-semibold">
                  <Check className="w-4 h-4" />
                  <span>{statusMsg}</span>
                </div>
              )}
              {errorMsg && (
                <div className="flex items-center gap-1.5 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 font-semibold">
                  <AlertCircle className="w-4 h-4" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {activeTab === 'branding' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-slate-300 block mb-1">Event Name</label>
                    <input
                      type="text"
                      value={draft.eventName || ''}
                      onChange={(e) => setDraft({ ...draft, eventName: e.target.value })}
                      className="w-full bg-studio-900 border border-white/15 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-300 block mb-1">Client / Couple Names</label>
                    <input
                      type="text"
                      value={draft.clientNames || ''}
                      onChange={(e) => setDraft({ ...draft, clientNames: e.target.value })}
                      placeholder="e.g. Marco & Bea"
                      className="w-full bg-studio-900 border border-white/15 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-300 block mb-1">Event Date Label</label>
                    <input
                      type="text"
                      value={draft.eventDate || ''}
                      onChange={(e) => setDraft({ ...draft, eventDate: e.target.value })}
                      placeholder="e.g. December 12, 2026"
                      className="w-full bg-studio-900 border border-white/15 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-300 block mb-1">Event Hashtag</label>
                    <input
                      type="text"
                      value={draft.hashtag || ''}
                      onChange={(e) => setDraft({ ...draft, hashtag: e.target.value })}
                      placeholder="#MarcoAndBea2026"
                      className="w-full bg-studio-900 border border-white/15 rounded-xl px-3 py-2 text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-bold text-slate-300 block mb-1">Custom Strip Footer Text</label>
                    <input
                      type="text"
                      value={draft.footerText || ''}
                      onChange={(e) => setDraft({ ...draft, footerText: e.target.value })}
                      placeholder="Leave blank to auto-format Client Names • Date • Hashtag"
                      className="w-full bg-studio-900 border border-white/15 rounded-xl px-3 py-2 text-white"
                    />
                  </div>

                  {/* Logo Overlay Upload */}
                  <div className="sm:col-span-2 p-3 rounded-2xl bg-studio-900/70 border border-white/10 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      {draft.logoDataUrl ? (
                        <img src={draft.logoDataUrl} alt="Event Logo" className="h-10 w-16 object-contain bg-black/40 rounded-lg p-1" />
                      ) : (
                        <div className="h-10 w-16 rounded-lg bg-black/40 border border-white/10 flex items-center justify-center text-[10px] text-slate-500">
                          No Logo
                        </div>
                      )}
                      <div>
                        <span className="font-bold text-white block">Transparent Event / Sponsor Logo (PNG)</span>
                        <span className="text-[10px] text-slate-400">Appears centered near the strip footer & attract screen</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => logoInputRef.current?.click()}
                        className="px-3 py-1.5 bg-white/10 hover:bg-white/15 rounded-xl font-bold text-white flex items-center gap-1"
                      >
                        <Upload className="w-3.5 h-3.5 text-accent-cyan" />
                        <span>Upload</span>
                      </button>
                      {draft.logoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setDraft({ ...draft, logoDataUrl: null })}
                          className="p-1.5 text-rose-400 hover:bg-white/10 rounded-lg"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/png,image/webp"
                        className="hidden"
                        onChange={handleLogoUpload}
                      />
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'kiosk' && (
                <div className="space-y-3">
                  <label className="flex items-center justify-between p-3 rounded-2xl bg-studio-900 border border-white/10 cursor-pointer">
                    <div>
                      <span className="font-bold text-white block">Enable Guest Kiosk Mode</span>
                      <span className="text-[10px] text-slate-400">Shows full-screen Attract Screen & isolates each guest session automatically</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.kioskEnabled)}
                      onChange={(e) => setDraft({ ...draft, kioskEnabled: e.target.checked })}
                      className="accent-rose-500 w-4 h-4"
                    />
                  </label>

                  <label className="flex items-center justify-between p-3 rounded-2xl bg-studio-900 border border-white/10 cursor-pointer">
                    <div>
                      <span className="font-bold text-white block">Glam Booth Default Portrait Softening</span>
                      <span className="text-[10px] text-slate-400">Applies gentle reversible portrait soft glow & monochrome/warm look by default</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={Boolean(draft.glamModeDefault)}
                      onChange={(e) => setDraft({ ...draft, glamModeDefault: e.target.checked })}
                      className="accent-rose-500 w-4 h-4"
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-slate-300 block mb-1">Operator PIN</label>
                      <input
                        type="text"
                        value={draft.operatorPin || '1234'}
                        onChange={(e) => setDraft({ ...draft, operatorPin: e.target.value })}
                        maxLength={8}
                        className="w-full bg-studio-900 border border-white/15 rounded-xl px-3 py-2 font-mono text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-300 block mb-1">Inactivity Timeout (sec)</label>
                      <input
                        type="number"
                        min={15}
                        max={600}
                        value={draft.inactivityTimeoutSec || 90}
                        onChange={(e) => setDraft({ ...draft, inactivityTimeoutSec: Number(e.target.value) })}
                        className="w-full bg-studio-900 border border-white/15 rounded-xl px-3 py-2 text-white"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-300 block mb-1">Default Print Layout</label>
                      <select
                        value={draft.defaultPrintFormat || '4x6-duo'}
                        onChange={(e) => setDraft({ ...draft, defaultPrintFormat: e.target.value })}
                        className="w-full bg-studio-900 border border-white/15 rounded-xl px-2 py-2 text-white"
                      >
                        {Object.values(PRINT_FORMATS).map((f) => (
                          <option key={f.id} value={f.id}>{f.name}</option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {onStartKioskMode && (
                    <button
                      type="button"
                      onClick={() => {
                        handleSave();
                        onClose();
                        onStartKioskMode();
                      }}
                      className="w-full py-2.5 bg-gradient-to-r from-purple-500 to-rose-500 text-white rounded-xl font-bold flex items-center justify-center gap-2"
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>Save & Launch Kiosk Attract Screen Now</span>
                    </button>
                  )}
                </div>
              )}

              {activeTab === 'delivery' && (
                <div className="space-y-3">
                  <div className="p-3 rounded-2xl bg-studio-900 border border-white/10 space-y-2">
                    <div className="flex items-center gap-2 text-emerald-400 font-bold">
                      <QrCode className="w-4 h-4" />
                      <span>Cross-Device QR Delivery Backend (Optional)</span>
                    </div>
                    <p className="text-[11px] text-slate-400">
                      Configure a LAN Companion Server or Cloud Upload Endpoint (`POST` multipart `file` + `token`, returns JSON `{"{"}"downloadUrl": "..."{"}"}`). Leave blank for offline local-only mode.
                    </p>
                    <input
                      type="url"
                      value={draft.deliveryEndpointUrl || ''}
                      onChange={(e) => setDraft({ ...draft, deliveryEndpointUrl: e.target.value })}
                      placeholder="e.g. http://192.168.1.50:4000/api/upload"
                      className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 font-mono text-white"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[10px] text-slate-400">Link Expiration (Hours)</label>
                        <input
                          type="number"
                          min={1}
                          max={720}
                          value={draft.deliveryExpirationHours || 24}
                          onChange={(e) => setDraft({ ...draft, deliveryExpirationHours: Number(e.target.value) })}
                          className="w-full bg-studio-950 border border-white/15 rounded-xl px-2 py-1.5 text-white"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400">Max Downloads per QR</label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={draft.deliveryMaxDownloads || 10}
                          onChange={(e) => setDraft({ ...draft, deliveryMaxDownloads: Number(e.target.value) })}
                          className="w-full bg-studio-950 border border-white/15 rounded-xl px-2 py-1.5 text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Storage & Retention */}
                  <div className="p-3 rounded-2xl bg-studio-900 border border-white/10 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-accent-cyan font-bold">
                        <HardDrive className="w-4 h-4" />
                        <span>Device Storage & Customer Retention</span>
                      </div>
                      <span className="font-mono text-slate-300">{storageInfo.usageMb} MB used</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] text-slate-300">Auto-purge policy (days):</span>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={draft.retentionDays || 30}
                        onChange={(e) => setDraft({ ...draft, retentionDays: Number(e.target.value) })}
                        className="w-20 bg-studio-950 border border-white/15 rounded-xl px-2 py-1 text-white"
                      />
                      <button
                        type="button"
                        onClick={handlePurgeOld}
                        className="ml-auto px-3 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-300 rounded-xl font-bold"
                      >
                        Purge Expired Sessions
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {activeTab === 'guestbook' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">Saved Digital Guestbook Signatures</span>
                    {guestbook.length > 0 && (
                      <button
                        type="button"
                        onClick={handleExportGuestbook}
                        className="px-3 py-1.5 bg-white/10 hover:bg-white/15 rounded-xl font-bold text-accent-cyan"
                      >
                        Export Guestbook JSON
                      </button>
                    )}
                  </div>

                  {guestbook.length === 0 ? (
                    <div className="p-6 text-center text-slate-500 bg-studio-900 rounded-2xl border border-white/5">
                      <MessageSquareHeart className="w-8 h-8 mx-auto mb-2 opacity-50" />
                      <p>No guestbook messages recorded yet.</p>
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {guestbook.map((g) => (
                        <div key={g.id} className="p-3 rounded-xl bg-studio-900 border border-white/10">
                          <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                            <span className="font-bold text-rose-300 text-xs">{g.guestName}</span>
                            <span>{new Date(g.createdAt).toLocaleString()}</span>
                          </div>
                          <p className="text-slate-200">{g.message}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-white/10 bg-studio-900/60 flex justify-end gap-2">
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold"
              >
                Close
              </button>
              <button
                onClick={handleSave}
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-lg"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save Operator Settings</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
