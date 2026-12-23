import { useState, useEffect, useRef, useCallback } from 'react';
import { playCountdownBeep, playShutterSound } from '../utils/audio.js';
import { LiveSessionRecorder } from '../utils/liveSessionRecorder.js';
import {
  calculateViewfinderCrop,
  resolveViewfinderAspectRatio,
  resolveCaptureRotationDeg,
} from '../utils/geometry.js';
import { detectCapabilities } from '../utils/capabilities.js';
import { CaptureSessionController } from '../utils/captureSession.js';
import { createTrackedObjectUrl, revokeTrackedUrl } from '../utils/mediaManager.js';

const CAPTURE_ROTATION_KEY = 'retrobooth_capture_rotation';

function isIOSOrIPadOS() {
  return (
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
  );
}

function renderVideoToUprightCanvas(video, rotationDeg) {
  const vw = video.videoWidth || 1920;
  const vh = video.videoHeight || 1080;
  const norm = ((Number(rotationDeg) || 0) % 360 + 360) % 360;
  if (norm === 0) {
    return { source: video, width: vw, height: vh };
  }
  const swap = norm === 90 || norm === 270;
  const outW = swap ? vh : vw;
  const outH = swap ? vw : vh;
  const tmp = document.createElement('canvas');
  tmp.width = outW;
  tmp.height = outH;
  const tctx = tmp.getContext('2d');
  if (!tctx) return { source: video, width: vw, height: vh };
  tctx.translate(outW / 2, outH / 2);
  tctx.rotate((norm * Math.PI) / 180);
  tctx.drawImage(video, -vw / 2, -vh / 2, vw, vh);
  return { source: tmp, width: outW, height: outH };
}

export function useCamera() {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const cameraRequestIdRef = useRef(0);
  const captureControllerRef = useRef(new CaptureSessionController());
  const activeLiveRecorderRef = useRef(null);

  const [stream, setStream] = useState(null);
  const [devices, setDevices] = useState([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState('');
  const [facingMode, setFacingMode] = useState('user'); // 'user' | 'environment'
  const [isMirrored, setIsMirrored] = useState(true);
  const [framingMode, setFramingMode] = useState('1x'); // '1x' | '0.5x'
  const [hasHardwareUltraWide, setHasHardwareUltraWide] = useState(false);
  const [hasNativeZoomSupport, setHasNativeZoomSupport] = useState(false);
  const [ultraWideDeviceId, setUltraWideDeviceId] = useState(null);

  // Quality profile & iPad orientation compensation
  const [captureQuality, setCaptureQuality] = useState('high'); // 'auto' | 'high' | 'max'
  const [activeResolution, setActiveResolution] = useState(null); // { width, height }
  const [captureRotation, setCaptureRotationState] = useState(() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(CAPTURE_ROTATION_KEY) : null;
      if (saved === '0' || saved === '90' || saved === '180' || saved === '270') return Number(saved);
    } catch (e) {}
    return 'auto';
  });

  const setCaptureRotation = useCallback((val) => {
    const next = val === 'auto' ? 'auto' : Number(val);
    setCaptureRotationState(next);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CAPTURE_ROTATION_KEY, String(next));
      }
    } catch (e) {}
  }, []);

  // Lifecycle & Error states
  const [isLoading, setIsLoading] = useState(true);
  const [hasPermission, setHasPermission] = useState(false);
  const [errorDetails, setErrorDetails] = useState(null); // { type, message }

  // Photoshoot setup
  const [captureCount, setCaptureCount] = useState(4); // 1, 2, 3, 4, 6
  const [captureMode, setCaptureMode] = useState('auto'); // 'auto' | 'manual'
  const [countdownDelay, setCountdownDelay] = useState(3); // 0, 3, 5, 10 seconds

  // Runtime capture state
  const [isCapturingBurst, setIsCapturingBurst] = useState(false);
  const [activeShotIndex, setActiveShotIndex] = useState(0);
  const [burstProgress, setBurstProgress] = useState(0);
  const [countdown, setCountdown] = useState(null);
  const [isFlashing, setIsFlashing] = useState(false);

  // Framing scale calculation:
  // If user selected 0.5x (wide) framing: scale 1.0 (uncropped full FOV)
  // If user selected 1x framing: crop 1.38x to match standard portrait framing
  const lensZoomScale = framingMode === '1x' ? 1.38 : 1.0;

  // Enumerate video devices and detect physical capabilities
  const refreshDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) {
        setHasHardwareUltraWide(false);
        return;
      }
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = allDevices.filter(d => d.kind === 'videoinput');
      setDevices(videoInputs);

      // Check for explicit hardware ultra-wide label
      const ultraWide = videoInputs.find(d => {
        const lbl = (d.label || '').toLowerCase();
        return (
          lbl.includes('ultra') ||
          lbl.includes('0.5') ||
          lbl.includes('wide-angle') ||
          lbl.includes('ultrawide')
        );
      });

      if (ultraWide) {
        setHasHardwareUltraWide(true);
        setUltraWideDeviceId(ultraWide.deviceId);
      } else {
        setHasHardwareUltraWide(false);
        setUltraWideDeviceId(null);
      }
    } catch (err) {
      console.warn('Error enumerating devices safely:', err);
      setHasHardwareUltraWide(false);
    }
  }, []);

  // Apply native WebRTC hardware zoom constraint if supported
  const applyNativeZoomIfSupported = useCallback(async (mediaStream, mode) => {
    try {
      if (!mediaStream) return;
      const track = mediaStream.getVideoTracks()?.[0];
      if (!track || typeof track.getCapabilities !== 'function') return;

      const capabilities = track.getCapabilities();
      if (capabilities.zoom) {
        setHasNativeZoomSupport(true);
        const minZ = capabilities.zoom.min || 1.0;
        const maxZ = capabilities.zoom.max || 3.0;
        const targetZoom = mode === '0.5x' ? minZ : Math.min(maxZ, 1.4);
        await track.applyConstraints({
          advanced: [{ zoom: targetZoom }],
        });
      } else {
        setHasNativeZoomSupport(false);
      }
    } catch (e) {
      setHasNativeZoomSupport(false);
    }
  }, []);

  // Start or restart camera stream
  const startCamera = useCallback(async () => {
    const requestId = ++cameraRequestIdRef.current;
    setIsLoading(true);
    setErrorDetails(null);

    const caps = detectCapabilities();

    // Check secure context
    if (!caps.isSecure) {
      if (requestId !== cameraRequestIdRef.current) return;
      setHasPermission(false);
      setIsLoading(false);
      setErrorDetails({
        type: 'insecure_context',
        message: 'Camera access requires a secure HTTPS connection or localhost.',
      });
      return;
    }

    if (!caps.hasMediaDevices) {
      if (requestId !== cameraRequestIdRef.current) return;
      setHasPermission(false);
      setIsLoading(false);
      setErrorDetails({
        type: 'unsupported_api',
        message: 'Camera API (navigator.mediaDevices.getUserMedia) is not supported in this browser.',
      });
      return;
    }

    // Safely stop previous stream tracks before allocating a new one
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => {
          try { track.stop(); } catch (e) {}
        });
        streamRef.current = null;
      }
    } catch (e) {}

    let newStream = null;

    // Orientation-matched Quality resolution profile
    const isLandscapeViewport =
      typeof window !== 'undefined' ? window.innerWidth >= window.innerHeight : true;
    const idealLong = captureQuality === 'max' ? 3840 : 1920;
    const idealShort = captureQuality === 'max' ? 2160 : 1080;
    const idealWidth = isLandscapeViewport ? idealLong : idealShort;
    const idealHeight = isLandscapeViewport ? idealShort : idealLong;

    const targetDeviceId = selectedDeviceId || (framingMode === '0.5x' && ultraWideDeviceId ? ultraWideDeviceId : '');

    try {
      const constraints = {
        audio: false,
        video: targetDeviceId
          ? { deviceId: { exact: targetDeviceId }, width: { ideal: idealWidth }, height: { ideal: idealHeight } }
          : {
              facingMode,
              width: { ideal: idealWidth },
              height: { ideal: idealHeight },
            },
      };

      newStream = await navigator.mediaDevices.getUserMedia(constraints);
    } catch (err1) {
      // Fallback 1: Preserve explicit device selection while relaxing resolution constraints!
      try {
        if (targetDeviceId) {
          newStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { deviceId: { exact: targetDeviceId } },
          });
        } else {
          newStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: { facingMode },
          });
        }
      } catch (err2) {
        // Fallback 2: Only try generic camera when user did NOT explicitly lock a deviceId
        if (selectedDeviceId) {
          if (requestId !== cameraRequestIdRef.current) return;
          const isPermDenied = err2.name === 'NotAllowedError' || err2.name === 'PermissionDeniedError';
          setHasPermission(false);
          setIsLoading(false);
          setErrorDetails({
            type: isPermDenied ? 'permission_denied' : 'device_unavailable',
            message: isPermDenied
              ? 'Camera permission was denied. Please allow camera permissions in browser settings.'
              : 'The selected camera device is unavailable or disconnected. Choose another camera or reset to Default Cam.',
          });
          await refreshDevices();
          return;
        }

        try {
          newStream = await navigator.mediaDevices.getUserMedia({
            audio: false,
            video: true,
          });
        } catch (err3) {
          if (requestId !== cameraRequestIdRef.current) return;

          let errType = 'unknown';
          let errMsg = err3.message || 'Unable to access camera device.';

          if (err3.name === 'NotAllowedError' || err3.name === 'PermissionDeniedError') {
            errType = 'permission_denied';
            errMsg = 'Camera permission was denied. Please allow camera permissions in browser settings.';
          } else if (err3.name === 'NotFoundError' || err3.name === 'DevicesNotFoundError') {
            errType = 'not_found';
            errMsg = 'No camera device was detected on your system.';
          } else if (err3.name === 'NotReadableError' || err3.name === 'TrackStartError') {
            errType = 'in_use';
            errMsg = 'Camera is already in use by another application. Please close other camera apps and retry.';
          } else if (err3.name === 'OverconstrainedError') {
            errType = 'overconstrained';
            errMsg = 'The requested camera resolution is not supported by your camera hardware.';
          }

          setHasPermission(false);
          setIsLoading(false);
          setErrorDetails({ type: errType, message: errMsg });
          return;
        }
      }
    }

    // Verify this is still the active request
    if (requestId !== cameraRequestIdRef.current) {
      if (newStream) {
        newStream.getTracks().forEach(t => { try { t.stop(); } catch (e) {} });
      }
      return;
    }

    try {
      streamRef.current = newStream;
      setStream(newStream);

      const track = newStream.getVideoTracks()?.[0];
      if (track) {
        const settings = track.getSettings?.() || {};
        if (settings.width && settings.height) {
          setActiveResolution({ width: settings.width, height: settings.height });
        }

        // Detect disconnect or permission revocation during active session
        track.onended = () => {
          if (streamRef.current === newStream && requestId === cameraRequestIdRef.current) {
            setHasPermission(false);
            setErrorDetails({
              type: 'disconnected',
              message: 'Camera stream ended or device was disconnected. Tap Retry to reconnect.',
            });
          }
        };
      }

      await applyNativeZoomIfSupported(newStream, framingMode);

      if (videoRef.current) {
        videoRef.current.srcObject = newStream;
        try {
          await videoRef.current.play();
        } catch (playErr) {
          console.debug('Autoplay initiated on stream attach', playErr);
        }
      }

      setHasPermission(true);
      setIsLoading(false);
      await refreshDevices();
    } catch (postAttachErr) {
      console.warn('Post-stream attach error:', postAttachErr);
      setIsLoading(false);
    }
  }, [selectedDeviceId, facingMode, framingMode, ultraWideDeviceId, captureQuality, refreshDevices, applyNativeZoomIfSupported]);

  // Initial mount & devicechange / visibility lifecycle
  useEffect(() => {
    startCamera();

    const handleDeviceChange = () => {
      refreshDevices();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        const activeTrack = streamRef.current?.getVideoTracks?.()?.[0];
        if (!activeTrack || activeTrack.readyState === 'ended') {
          startCamera();
        } else if (videoRef.current && videoRef.current.paused) {
          videoRef.current.play().catch(() => {});
        }
      }
    };

    let orientationTimer = null;
    const handleOrientationChange = () => {
      if (orientationTimer) clearTimeout(orientationTimer);
      orientationTimer = setTimeout(() => {
        if (captureControllerRef.current.isBusy()) return;
        const vid = videoRef.current;
        const vw = vid?.videoWidth || 0;
        const vh = vid?.videoHeight || 0;
        if (vw > 0 && vh > 0) {
          const isStreamLandscape = vw >= vh;
          const isNowLandscape = window.innerWidth >= window.innerHeight;
          if (isStreamLandscape !== isNowLandscape) {
            startCamera();
          }
        }
      }, 350);
    };

    try {
      navigator.mediaDevices?.addEventListener?.('devicechange', handleDeviceChange);
      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('orientationchange', handleOrientationChange);
    } catch (e) {}

    return () => {
      try {
        if (orientationTimer) clearTimeout(orientationTimer);
        navigator.mediaDevices?.removeEventListener?.('devicechange', handleDeviceChange);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        window.removeEventListener('orientationchange', handleOrientationChange);
        if (streamRef.current) {
          streamRef.current.getTracks().forEach(t => {
            try { t.stop(); } catch (e) {}
          });
          streamRef.current = null;
        }
      } catch (e) {}
    };
  }, [startCamera, refreshDevices]);

  // Flip front / rear camera
  const toggleFacingMode = useCallback(() => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);
    setSelectedDeviceId('');
    setIsMirrored(nextMode === 'user');
  }, [facingMode]);

  // Toggle framing mode (1x vs 0.5x)
  const toggleFramingMode = useCallback(() => {
    const nextFraming = framingMode === '1x' ? '0.5x' : '1x';
    setFramingMode(nextFraming);

    if (streamRef.current) {
      applyNativeZoomIfSupported(streamRef.current, nextFraming);
    }
  }, [framingMode, applyNativeZoomIfSupported]);

  // Toggle mirror
  const toggleMirror = useCallback(() => {
    setIsMirrored(prev => !prev);
  }, []);

  /**
   * HIGH-FIDELITY STILL CAPTURE
   * Preferred: Native ImageCapture.takePhoto() when supported by the active track.
   * Fallback: High-resolution video frame grab onto Canvas.
   */
  const capturePhoto = useCallback(async (slotIndex = 0) => {
    const video = videoRef.current;
    const track = streamRef.current?.getVideoTracks()?.[0];

    const targetAspectRatio = resolveViewfinderAspectRatio({
      clientWidth: video?.clientWidth || 0,
      clientHeight: video?.clientHeight || 0,
      viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 0,
      viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 0,
    });

    // PATH 1: Native ImageCapture API (Highest Photographic Quality)
    if (typeof window !== 'undefined' && 'ImageCapture' in window && track && track.readyState === 'live') {
      try {
        const imageCapture = new ImageCapture(track);
        const photoBlob = await imageCapture.takePhoto();

        if (photoBlob && photoBlob.size > 0) {
          const blobUrl = createTrackedObjectUrl(photoBlob, 'camera-capture-raw');
          const img = await new Promise((res, rej) => {
            const im = new Image();
            im.onload = () => res(im);
            im.onerror = rej;
            im.src = blobUrl;
          });

          const nw = img.naturalWidth || img.width;
          const nh = img.naturalHeight || img.height;

          const crop = calculateViewfinderCrop(nw, nh, lensZoomScale, targetAspectRatio);
          const needsAspectOrFraming =
            isMirrored ||
            (lensZoomScale && lensZoomScale !== 1.0) ||
            crop.outputWidth !== nw ||
            crop.outputHeight !== nh;

          // Crop/transform at sensor resolution so orientation, mirror, and FOV match viewfinder
          if (needsAspectOrFraming) {
            const highResCanvas = document.createElement('canvas');
            highResCanvas.width = crop.outputWidth;
            highResCanvas.height = crop.outputHeight;
            const hrCtx = highResCanvas.getContext('2d', { willReadFrequently: true });

            if (hrCtx) {
              hrCtx.save();
              if (isMirrored) {
                hrCtx.translate(crop.outputWidth, 0);
                hrCtx.scale(-1, 1);
              }
              hrCtx.drawImage(
                img,
                crop.sx,
                crop.sy,
                crop.sw,
                crop.sh,
                0,
                0,
                crop.outputWidth,
                crop.outputHeight
              );
              hrCtx.restore();

              const processedBlob = await new Promise((resolve) => {
                highResCanvas.toBlob((b) => resolve(b), 'image/jpeg', 0.96);
              });

              if (processedBlob) {
                revokeTrackedUrl(blobUrl);
                const processedUrl = createTrackedObjectUrl(processedBlob, 'camera-capture');
                return {
                  id: `photo_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
                  slotIndex,
                  blob: processedBlob,
                  dataUrl: processedUrl,
                  width: crop.outputWidth,
                  height: crop.outputHeight,
                  mimeType: 'image/jpeg',
                  captureMethod: 'image-capture-framed',
                  timestamp: Date.now(),
                  cameraLabel: track.label || '',
                };
              }
            }
            // Do not return raw uncropped/portrait photoBlob when framing crop was required
            revokeTrackedUrl(blobUrl);
            throw new Error('Failed to crop ImageCapture blob to match viewfinder framing; falling back to video frame.');
          }

          return {
            id: `photo_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
            slotIndex,
            blob: photoBlob,
            dataUrl: blobUrl,
            width: nw,
            height: nh,
            mimeType: photoBlob.type || 'image/jpeg',
            captureMethod: 'image-capture',
            timestamp: Date.now(),
            cameraLabel: track.label || '',
          };
        }
      } catch (nativeErr) {
        console.debug('Native ImageCapture.takePhoto not available or failed, falling back to frame grab:', nativeErr);
      }
    }

    // PATH 2: Native-resolution Canvas Frame Grab rotated upright & matched to Viewfinder Aspect Ratio
    try {
      if (!video) return null;
      const rawW = video.videoWidth || 1920;
      const rawH = video.videoHeight || 1080;
      if (rawW <= 0 || rawH <= 0) return null;

      const isLandscapeViewport =
        typeof window !== 'undefined' ? window.innerWidth >= window.innerHeight : true;
      const rotationDeg = resolveCaptureRotationDeg({
        rawWidth: rawW,
        rawHeight: rawH,
        isLandscapeViewport,
        isIOSOrIPadOS: isIOSOrIPadOS(),
        manualRotation: captureRotation,
      });

      const upright = renderVideoToUprightCanvas(video, rotationDeg);
      const crop = calculateViewfinderCrop(upright.width, upright.height, lensZoomScale, targetAspectRatio);

      const canvas = document.createElement('canvas');
      canvas.width = crop.outputWidth;
      canvas.height = crop.outputHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;

      ctx.save();
      if (isMirrored) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }

      ctx.drawImage(upright.source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, canvas.width, canvas.height);
      ctx.restore();

      const blob = await new Promise((resolve) => {
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.95);
      });

      if (!blob) return null;
      const blobUrl = createTrackedObjectUrl(blob, 'camera-capture');

      return {
        id: `photo_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        slotIndex,
        blob,
        dataUrl: blobUrl,
        width: canvas.width,
        height: canvas.height,
        mimeType: 'image/jpeg',
        captureMethod: rotationDeg ? `canvas-frame-r${rotationDeg}` : 'canvas-frame',
        timestamp: Date.now(),
        cameraLabel: track?.label || '',
      };
    } catch (err) {
      console.error('Safe capturePhoto caught error:', err);
      return null;
    }
  }, [isMirrored, lensZoomScale, captureRotation]);

  // Backward compatibility alias for capturePhoto
  const grabFrame = capturePhoto;

  // Countdown & snap sequence for a single photo slot
  const captureOneShotWithCountdown = useCallback(async (slotIndex, delaySec, sessionId) => {
    const controller = captureControllerRef.current;
    const delay = Math.max(0, delaySec ?? countdownDelay ?? 3);

    if (delay > 0) {
      for (let c = delay; c > 0; c--) {
        if (!controller.isCurrent(sessionId)) return null;
        setCountdown(c);
        try { playCountdownBeep(false); } catch (e) {}
        await new Promise(r => setTimeout(r, 950));
      }

      if (!controller.isCurrent(sessionId)) return null;
      setCountdown('Smile!');
      try { playCountdownBeep(true); } catch (e) {}
      await new Promise(r => setTimeout(r, 350));
    }

    if (!controller.isCurrent(sessionId)) return null;

    // Flash & Shutter
    setIsFlashing(true);
    try { playShutterSound(); } catch (e) {}

    const photo = await capturePhoto(slotIndex);

    setTimeout(() => {
      if (controller.isCurrent(sessionId)) setIsFlashing(false);
    }, 220);

    if (!controller.isCurrent(sessionId)) {
      if (photo?.dataUrl) revokeTrackedUrl(photo.dataUrl);
      return null;
    }

    setCountdown(null);
    return photo;
  }, [countdownDelay, capturePhoto]);

  // Cancel an active capture session cleanly (invalidates session token & cleans recorder)
  const cancelCaptureSession = useCallback(() => {
    captureControllerRef.current.cancel();
    if (activeLiveRecorderRef.current) {
      try {
        activeLiveRecorderRef.current.cleanupTracks();
        if (activeLiveRecorderRef.current.mediaRecorder?.state !== 'inactive') {
          activeLiveRecorderRef.current.mediaRecorder.stop();
        }
      } catch (e) {}
      activeLiveRecorderRef.current = null;
    }
    setIsCapturingBurst(false);
    setCountdown(null);
    setIsFlashing(false);
  }, []);

  // Retake an individual shot without losing the other slots
  const retakeSingleShot = useCallback(async (slotIndex) => {
    const controller = captureControllerRef.current;
    const { acquired, sessionId } = controller.begin('retake');
    if (!acquired) return null;

    setIsCapturingBurst(true);
    setActiveShotIndex(slotIndex);

    try {
      const photo = await captureOneShotWithCountdown(slotIndex, countdownDelay, sessionId);
      return controller.isCurrent(sessionId) ? photo : null;
    } finally {
      if (controller.finish(sessionId)) {
        setIsCapturingBurst(false);
        setCountdown(null);
        setIsFlashing(false);
      }
    }
  }, [countdownDelay, captureOneShotWithCountdown]);

  // Burst capture sequence with Live Video Recording
  const startBurstCapture = useCallback(async (onPhotoCaptured, onComplete, activeFilterObj = null, totalShotsParam = null) => {
    const controller = captureControllerRef.current;
    const { acquired, sessionId } = controller.begin('burst');
    if (!acquired) return;

    let liveRecorder = null;
    const totalShots = totalShotsParam || captureCount || 4;

    try {
      setIsCapturingBurst(true);
      setBurstProgress(0);

      // Initialize live session video recorder matched to visible viewfinder aspect ratio
      if (videoRef.current) {
        const targetAspectRatio = resolveViewfinderAspectRatio({
          clientWidth: videoRef.current.clientWidth || 0,
          clientHeight: videoRef.current.clientHeight || 0,
          viewportWidth: typeof window !== 'undefined' ? window.innerWidth : 0,
          viewportHeight: typeof window !== 'undefined' ? window.innerHeight : 0,
        });
        liveRecorder = new LiveSessionRecorder({
          videoEl: videoRef.current,
          isMirrored,
          lensZoomScale,
          targetAspectRatio,
          captureRotation,
          activeFilter: activeFilterObj,
        });
        activeLiveRecorderRef.current = liveRecorder;
        liveRecorder.start();
      }

      // Fixed-size slot array initialized with nulls
      const capturedPhotos = new Array(totalShots).fill(null);

      for (let shot = 0; shot < totalShots; shot++) {
        if (!controller.isCurrent(sessionId)) break;

        setActiveShotIndex(shot);
        setBurstProgress(shot);

        if (liveRecorder) {
          liveRecorder.updateState({
            shot: shot + 1,
            countdown: countdownDelay,
            isFlashing: false,
            lensZoomScale,
            isMirrored,
            activeFilter: activeFilterObj,
          });
        }

        // Countdown delay loop
        const delay = Math.max(0, countdownDelay ?? 3);
        if (delay > 0) {
          for (let c = delay; c > 0; c--) {
            if (!controller.isCurrent(sessionId)) break;
            setCountdown(c);
            if (liveRecorder) {
              liveRecorder.updateState({ countdown: c, isFlashing: false });
            }
            try { playCountdownBeep(false); } catch (e) {}
            await new Promise(r => setTimeout(r, 950));
          }

          if (!controller.isCurrent(sessionId)) break;
          setCountdown('Smile!');
          if (liveRecorder) {
            liveRecorder.updateState({ countdown: 'Smile!', isFlashing: false });
          }
          try { playCountdownBeep(true); } catch (e) {}
          await new Promise(r => setTimeout(r, 350));
        }

        if (!controller.isCurrent(sessionId)) break;

        // Screen flash & shutter sound
        setIsFlashing(true);
        if (liveRecorder) {
          liveRecorder.updateState({ isFlashing: true, countdown: null });
        }
        try { playShutterSound(); } catch (e) {}

        // Capture photo
        const photo = await capturePhoto(shot);
        if (!controller.isCurrent(sessionId)) {
          if (photo?.dataUrl) revokeTrackedUrl(photo.dataUrl);
          break;
        }

        if (photo) {
          capturedPhotos[shot] = photo;
          if (onPhotoCaptured) {
            try { onPhotoCaptured(photo, shot); } catch (cbErr) {}
          }
        }

        // Flash decay
        setTimeout(() => {
          if (controller.isCurrent(sessionId)) {
            setIsFlashing(false);
            if (liveRecorder) {
              liveRecorder.updateState({ isFlashing: false });
            }
          }
        }, 220);

        setCountdown(null);

        // Inter-shot breather
        if (shot < totalShots - 1 && controller.isCurrent(sessionId)) {
          await new Promise(r => setTimeout(r, 800));
        }
      }

      // Stop live video recorder
      let recordedVideo = null;
      if (liveRecorder) {
        if (controller.isCurrent(sessionId)) {
          await new Promise(r => setTimeout(r, 500));
          recordedVideo = await liveRecorder.stop();
        } else {
          liveRecorder.cleanupTracks();
        }
        if (activeLiveRecorderRef.current === liveRecorder) {
          activeLiveRecorderRef.current = null;
        }
      }

      if (!controller.isCurrent(sessionId)) return;

      setBurstProgress(totalShots);

      if (onComplete) {
        try {
          onComplete(capturedPhotos, recordedVideo);
        } catch (compErr) {
          console.warn('onComplete callback warning:', compErr);
        }
      }
    } catch (burstErr) {
      console.error('Error during burst capture sequence:', burstErr);
      if (liveRecorder) {
        try { await liveRecorder.stop(); } catch (e) {}
      }
    } finally {
      if (controller.finish(sessionId)) {
        setIsCapturingBurst(false);
        setCountdown(null);
        setIsFlashing(false);
      }
    }
  }, [captureCount, countdownDelay, capturePhoto, isMirrored, lensZoomScale]);

  const framingCapability = hasHardwareUltraWide
    ? 'hardware-ultrawide'
    : hasNativeZoomSupport
      ? 'native-zoom'
      : 'digital-crop';

  return {
    videoRef,
    stream,
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    facingMode,
    toggleFacingMode,
    isMirrored,
    toggleMirror,
    framingMode,
    setFramingMode,
    toggleFramingMode,
    lensMode: framingMode, // alias
    setLensMode: setFramingMode,
    toggleLensMode: toggleFramingMode,
    hasHardwareUltraWide,
    hasNativeZoomSupport,
    framingCapability,
    lensZoomScale,
    activeResolution,
    captureQuality,
    setCaptureQuality,
    captureRotation,
    setCaptureRotation,
    isLoading,
    hasPermission,
    errorDetails,
    permissionError: errorDetails?.message || null,
    isHttpsNeeded: errorDetails?.type === 'insecure_context',
    retryCamera: startCamera,
    // Photoshoot Configuration
    captureCount,
    setCaptureCount,
    captureMode,
    setCaptureMode,
    countdownDelay,
    setCountdownDelay,
    // Burst & Retake
    isCapturingBurst,
    activeShotIndex,
    burstProgress,
    countdown,
    isFlashing,
    startBurstCapture,
    cancelCaptureSession,
    retakeSingleShot,
    capturePhoto,
    grabFrame,
  };
}
