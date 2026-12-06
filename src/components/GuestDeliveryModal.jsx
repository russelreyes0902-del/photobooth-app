import React, { useState, useEffect } from 'react';
import {
  QrCode,
  MessageSquareHeart,
  X,
  Check,
  AlertCircle,
  ExternalLink,
  Copy,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { renderQrSvg } from '../utils/qrSvg.js';
import {
  generateSessionToken,
  isValidDeliveryEndpoint,
  publishToDeliveryBackend,
} from '../utils/deliveryService.js';
import { putStoreRecord, getAllStoreRecords } from '../utils/storage.js';

export default function GuestDeliveryModal({
  isOpen,
  onClose,
  stripCanvas,
  eventConfig,
  projectId = null,
}) {
  const [guestName, setGuestName] = useState('');
  const [guestMessage, setGuestMessage] = useState('');
  const [guestbookSaved, setGuestbookSaved] = useState(false);

  const [sessionToken] = useState(() => generateSessionToken());
  const [isUploading, setIsUploading] = useState(false);
  const [deliveryResult, setDeliveryResult] = useState(null);
  const [qrSvgHtml, setQrSvgHtml] = useState(null);
  const [deliveryError, setDeliveryError] = useState(null);
  const [recentMessages, setRecentMessages] = useState([]);

  const endpointUrl = eventConfig?.deliveryEndpointUrl || '';
  const hasBackend = isValidDeliveryEndpoint(endpointUrl);

  const loadGuestbook = async () => {
    try {
      const list = await getAllStoreRecords('guestbook');
      setRecentMessages((list || []).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).slice(0, 8));
    } catch (e) {}
  };

  useEffect(() => {
    if (isOpen) {
      setGuestbookSaved(false);
      setDeliveryError(null);
      loadGuestbook();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveGuestbook = async (e) => {
    e.preventDefault();
    if (!guestMessage.trim()) return;
    try {
      await putStoreRecord('guestbook', {
        id: `gb_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        projectId,
        sessionToken,
        guestName: guestName.trim() || 'Booth Guest',
        message: guestMessage.trim(),
        eventName: eventConfig?.eventName || 'RetroBooth Event',
        createdAt: Date.now(),
      });
      setGuestbookSaved(true);
      setGuestMessage('');
      setGuestName('');
      loadGuestbook();
    } catch (err) {
      setDeliveryError('Could not save guestbook note locally.');
    }
  };

  const handlePublishForQr = async () => {
    setDeliveryError(null);
    if (!stripCanvas) {
      setDeliveryError('No rendered photo strip available to upload.');
      return;
    }
    setIsUploading(true);
    try {
      const pngBlob = await new Promise((resolve) => stripCanvas.toBlob(resolve, 'image/png', 1.0));
      const res = await publishToDeliveryBackend({
        endpointUrl,
        pngBlob,
        sessionToken,
        expirationHours: eventConfig?.deliveryExpirationHours || 24,
        maxDownloads: eventConfig?.deliveryMaxDownloads || 10,
        eventMeta: eventConfig,
        guestMessage: guestMessage.trim(),
      });
      setDeliveryResult(res);
      setQrSvgHtml(renderQrSvg(res.downloadUrl, 220));
    } catch (err) {
      setDeliveryError(err?.message || 'Upload to delivery backend failed.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-55 flex items-center justify-center p-3 sm:p-6 bg-black/85 backdrop-blur-md animate-fade-in select-none">
      <div className="relative w-full max-w-3xl max-h-[90vh] bg-studio-950 border border-studio-700 rounded-3xl shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-studio-900/70">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-emerald-500 to-teal-500 flex items-center justify-center text-white">
              <QrCode className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-white">Guest Delivery & Digital Guestbook</h2>
              <p className="text-xs text-slate-400">Session Access Code: <strong className="text-emerald-400 font-mono">{sessionToken}</strong></p>
            </div>
          </div>

          <button onClick={onClose} className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* LEFT: CROSS-DEVICE QR DELIVERY */}
          <div className="flex flex-col gap-3 p-4 rounded-2xl bg-studio-900/80 border border-white/10">
            <div className="flex items-center gap-2 text-emerald-400">
              <QrCode className="w-4 h-4" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider">Phone QR Delivery</h3>
            </div>

            {deliveryResult && qrSvgHtml ? (
              <div className="flex flex-col items-center gap-3 text-center">
                <div
                  className="p-3 bg-white rounded-2xl shadow-lg"
                  dangerouslySetInnerHTML={{ __html: qrSvgHtml }}
                />
                <p className="text-xs text-slate-200 font-semibold">
                  Scan QR on your phone to download!
                </p>
                <div className="flex items-center gap-2 text-[10px] text-slate-400">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Token {deliveryResult.token} • Max {deliveryResult.maxDownloads} downloads</span>
                </div>
                <div className="w-full flex items-center gap-1.5 bg-black/40 p-2 rounded-xl border border-white/10">
                  <input
                    readOnly
                    value={deliveryResult.downloadUrl}
                    className="flex-1 bg-transparent text-[11px] font-mono text-emerald-300 outline-none"
                  />
                  <button
                    onClick={() => navigator.clipboard?.writeText?.(deliveryResult.downloadUrl)}
                    className="p-1.5 hover:bg-white/10 rounded text-slate-300"
                    title="Copy link"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <a
                    href={deliveryResult.downloadUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="p-1.5 hover:bg-white/10 rounded text-slate-300"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              </div>
            ) : hasBackend ? (
              <div className="flex flex-col gap-3">
                <p className="text-xs text-slate-300 leading-relaxed">
                  Upload this photo strip securely with a unique token to generate a scannable QR code for guest phones.
                </p>
                <div className="text-[11px] font-mono text-slate-400 bg-black/40 p-2 rounded-xl border border-white/5 truncate">
                  Server: {endpointUrl}
                </div>
                {deliveryError && (
                  <div className="flex items-start gap-1.5 p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
                    <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <span>{deliveryError}</span>
                  </div>
                )}
                <button
                  onClick={handlePublishForQr}
                  disabled={isUploading}
                  className="w-full py-2.5 bg-gradient-to-r from-emerald-500 to-teal-500 text-white rounded-xl text-xs font-bold shadow-lg disabled:opacity-50"
                >
                  {isUploading ? 'Uploading Strip...' : 'Generate Scannable QR Code'}
                </button>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-200 leading-relaxed">
                <div className="flex items-center gap-1.5 font-bold text-amber-300">
                  <AlertCircle className="w-4 h-4" />
                  <span>Local-Only Mode Active</span>
                </div>
                <p className="text-[11px]">
                  This booth runs locally in browser storage (<code className="text-amber-100">IndexedDB</code>). A local Blob URL cannot be scanned from a guest&apos;s phone camera.
                </p>
                <p className="text-[11px] text-amber-300/90">
                  To enable cross-device QR downloads at events, configure a LAN Companion Server or Cloud Delivery API URL inside <strong>Operator Settings</strong>.
                </p>
              </div>
            )}
          </div>

          {/* RIGHT: DIGITAL GUESTBOOK */}
          <div className="flex flex-col gap-3 p-4 rounded-2xl bg-studio-900/80 border border-white/10">
            <div className="flex items-center gap-2 text-rose-400">
              <MessageSquareHeart className="w-4 h-4" />
              <h3 className="text-xs font-extrabold uppercase tracking-wider">Leave a Guestbook Note</h3>
            </div>

            <form onSubmit={handleSaveGuestbook} className="flex flex-col gap-2">
              <input
                type="text"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Your Name (e.g. Marco & Bea)"
                maxLength={40}
                className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
              />
              <textarea
                rows={3}
                value={guestMessage}
                onChange={(e) => setGuestMessage(e.target.value)}
                placeholder="Write a sweet message for the hosts!"
                maxLength={220}
                className="w-full bg-studio-950 border border-white/15 rounded-xl px-3 py-2 text-xs text-white resize-none"
              />
              <button
                type="submit"
                disabled={!guestMessage.trim()}
                className="w-full py-2.5 bg-rose-500 hover:bg-rose-600 disabled:opacity-40 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Sign Digital Guestbook</span>
              </button>
              {guestbookSaved && (
                <div className="flex items-center gap-1 text-xs font-bold text-emerald-400">
                  <Check className="w-3.5 h-3.5" />
                  <span>Thank you! Message saved to the event guestbook album.</span>
                </div>
              )}
            </form>

            {recentMessages.length > 0 && (
              <div className="mt-2 border-t border-white/10 pt-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                  Recent Event Wishes ({recentMessages.length})
                </span>
                <div className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                  {recentMessages.map((m) => (
                    <div key={m.id} className="p-2 rounded-xl bg-black/40 border border-white/5 text-[11px]">
                      <span className="font-bold text-rose-300">{m.guestName}: </span>
                      <span className="text-slate-300">{m.message}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
