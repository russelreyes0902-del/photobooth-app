import React from 'react';
import { Sparkles, Camera, Lock, Play } from 'lucide-react';
import { isDataUrl } from '../utils/mediaManager.js';

export default function KioskAttractScreen({
  isOpen,
  eventConfig,
  onStartSession,
  onOpenOperator,
}) {
  if (!isOpen) return null;

  const title = eventConfig?.clientNames || eventConfig?.eventName || 'RetroBooth Studio';
  const subtitle = eventConfig?.attractSubtitle || 'Step inside, strike your poses, and take home instant prints!';
  const ctaText = eventConfig?.attractTitle || 'TAP TO START';

  return (
    <div
      onClick={onStartSession}
      className="fixed inset-0 z-50 flex flex-col items-center justify-between p-6 sm:p-10 bg-gradient-to-br from-studio-950 via-[#151120] to-studio-950 text-white select-none cursor-pointer overflow-hidden animate-fade-in"
    >
      {/* Subtle decorative glow */}
      <div className="pointer-events-none absolute -top-32 -left-32 w-96 h-96 rounded-full bg-rose-500/15 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -right-32 w-96 h-96 rounded-full bg-purple-500/15 blur-3xl" />

      {/* Top Bar */}
      <div className="w-full flex items-center justify-between z-10">
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 border border-white/10 text-xs font-bold text-rose-300">
          <Sparkles className="w-3.5 h-3.5" />
          <span>KIOSK READY</span>
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation();
            if (onOpenOperator) onOpenOperator();
          }}
          title="Operator Settings (PIN Protected)"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] font-semibold text-slate-400 hover:text-white transition-all"
        >
          <Lock className="w-3 h-3" />
          <span>Operator</span>
        </button>
      </div>

      {/* Center Hero */}
      <div className="flex flex-col items-center text-center max-w-2xl gap-5 z-10">
        {eventConfig?.logoDataUrl && isDataUrl(eventConfig.logoDataUrl) ? (
          <img
            src={eventConfig.logoDataUrl}
            alt="Event Logo"
            className="max-h-24 max-w-xs object-contain drop-shadow-2xl"
          />
        ) : (
          <div className="w-16 h-16 rounded-3xl bg-gradient-to-tr from-rose-500 to-pink-500 flex items-center justify-center shadow-2xl shadow-rose-500/40">
            <Camera className="w-8 h-8 text-white" />
          </div>
        )}

        <div>
          {eventConfig?.eventDate && (
            <span className="text-xs font-bold uppercase tracking-[0.2em] text-amber-300 block mb-2">
              {eventConfig.eventDate}
            </span>
          )}
          <h1 className="text-4xl sm:text-6xl font-black tracking-tight font-display bg-gradient-to-r from-white via-rose-100 to-pink-200 bg-clip-text text-transparent">
            {title}
          </h1>
          {eventConfig?.hashtag && (
            <p className="text-sm sm:text-base font-bold text-rose-400 mt-2">{eventConfig.hashtag}</p>
          )}
          <p className="text-sm sm:text-base text-slate-300 mt-3 max-w-lg mx-auto leading-relaxed">
            {subtitle}
          </p>
        </div>

        {/* 3-Step Mini Guide */}
        <div className="grid grid-cols-3 gap-3 w-full max-w-md text-[11px] text-slate-300 mt-2">
          <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
            <span className="text-rose-400 font-black block text-sm mb-0.5">01</span>
            <span>Choose Frame</span>
          </div>
          <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
            <span className="text-amber-400 font-black block text-sm mb-0.5">02</span>
            <span>Pose & Snap</span>
          </div>
          <div className="p-3 rounded-2xl bg-white/5 border border-white/10">
            <span className="text-emerald-400 font-black block text-sm mb-0.5">03</span>
            <span>Print & Save</span>
          </div>
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation();
            onStartSession();
          }}
          className="mt-4 px-10 py-5 rounded-full bg-gradient-to-r from-rose-500 to-pink-500 hover:from-rose-600 hover:to-pink-600 text-white font-black text-lg tracking-wider shadow-[0_0_50px_rgba(244,63,94,0.5)] flex items-center gap-3 active:scale-95 transition-all animate-pulse"
        >
          <Play className="w-6 h-6 fill-current" />
          <span>{ctaText}</span>
        </button>
      </div>

      {/* Bottom Footer */}
      <div className="text-[11px] text-slate-500 z-10">
        Tap anywhere on screen to begin your session • RetroBooth Studio
      </div>
    </div>
  );
}
