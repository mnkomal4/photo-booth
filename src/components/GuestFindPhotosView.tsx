import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FolderArchive,
  Heart,
  Loader2,
  Maximize2,
  QrCode,
  RefreshCw,
  Share2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { usePlatform } from '../context/PlatformContext';
import { apiRequest } from '../lib/api';
import type { GuestMatchedPhoto } from '../types/platform';

interface ValidatedEventSession {
  guestSessionToken: string;
  expiresAt: string;
  event: {
    id: string;
    title: string;
    coupleNames: string;
    eventDate: string;
    venue: string | null;
    watermarkEnabled: boolean;
    allowGuestDownloads: boolean;
    indexedPhotoCount: number;
  };
  branding: {
    companyName: string;
    logoUrl: string | null;
    welcomeTitle: string;
    welcomeMessage: string;
    selfieRetentionMinutes: number;
  };
}

type GuestStep = 'qr_entry' | 'camera_capture' | 'matching' | 'results';

declare global {
  interface Window {
    FaceDetector?: new (opts?: { fastMode?: boolean; maxDetectedFaces?: number }) => {
      detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<Array<{ boundingBox: DOMRectReadOnly }>>;
    };
  }
}

export function GuestFindPhotosView() {
  const { qrTokenFromUrl, branding, systemStatus, navigate } = usePlatform();

  const [step, setStep] = useState<GuestStep>('qr_entry');
  const [tokenInput, setTokenInput] = useState(qrTokenFromUrl);
  const [validatingQr, setValidatingQr] = useState(false);
  const [qrError, setQrError] = useState<string | null>(null);
  const [session, setSession] = useState<ValidatedEventSession | null>(null);

  // Camera & Biometric Consent state
  const [consentGranted, setConsentGranted] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [faceGuideStatus, setFaceGuideStatus] = useState<'idle' | 'searching' | 'aligned' | 'multiple'>('idle');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [capturedSelfie, setCapturedSelfie] = useState<string | null>(null);

  // Results & Gallery state
  const [matchError, setMatchError] = useState<string | null>(null);
  const [matches, setMatches] = useState<GuestMatchedPhoto[]>([]);
  const [uncertainCount, setUncertainCount] = useState(0);
  const [noFaceMessage, setNoFaceMessage] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  const [showFavOnly, setShowFavOnly] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [zipBusy, setZipBusy] = useState(false);
  const [privacyNotice, setPrivacyNotice] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const stableAlignedFramesRef = useRef<number>(0);

  const stopCamera = useCallback(() => {
    if (detectTimerRef.current) {
      window.clearInterval(detectTimerRef.current);
      detectTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setCountdown(null);
    setFaceGuideStatus('idle');
    stableAlignedFramesRef.current = 0;
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  const validateQrToken = useCallback(async (rawInput: string) => {
    let token = rawInput.trim();
    if (!token) {
      setQrError('Please scan your wedding QR code or paste the invite link/token.');
      return;
    }
    // Extract ?token=... if user pasted a full wedding QR URL
    if (token.includes('token=')) {
      try {
        const parsed = new URL(token);
        token = parsed.searchParams.get('token') || token;
      } catch {
        const match = token.match(/token=([^&]+)/);
        if (match) token = decodeURIComponent(match[1]);
      }
    }

    setValidatingQr(true);
    setQrError(null);
    try {
      const data = await apiRequest<ValidatedEventSession>('/api/guest/validate-qr', {
        method: 'POST',
        body: { token },
      });
      setSession(data);
      setStep('camera_capture');
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'Unable to validate wedding QR code.');
    } finally {
      setValidatingQr(false);
    }
  }, []);

  // Auto-validate if guest arrived directly from scanning a wedding QR code
  useEffect(() => {
    if (qrTokenFromUrl) {
      setTokenInput(qrTokenFromUrl);
      void validateQrToken(qrTokenFromUrl);
    }
  }, [qrTokenFromUrl, validateQrToken]);

  const captureFrameFromVideo = useCallback(() => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    const maxW = 960;
    const scale = Math.min(1, maxW / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Mirror to match live selfie preview
    ctx.translate(canvas.width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    stopCamera();
    setCapturedSelfie(dataUrl);
  }, [stopCamera]);

  const beginAutoCountdown = useCallback(() => {
    if (countdownTimerRef.current) return;
    setCountdown(3);
    let remaining = 3;
    countdownTimerRef.current = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        if (countdownTimerRef.current) {
          window.clearInterval(countdownTimerRef.current);
          countdownTimerRef.current = null;
        }
        setCountdown(null);
        captureFrameFromVideo();
      } else {
        setCountdown(remaining);
      }
    }, 850);
  }, [captureFrameFromVideo]);

  const startCamera = async () => {
    if (!consentGranted) {
      setCameraError('Please check the biometric processing consent box first.');
      return;
    }
    setCameraError(null);
    setCapturedSelfie(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not available in this browser. You can upload an existing selfie below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setFaceGuideStatus('searching');

      // Attach stream once video element mounts
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
      });

      // Face positioning detector loop
      const nativeDetector =
        typeof window.FaceDetector === 'function'
          ? new window.FaceDetector({ fastMode: true, maxDetectedFaces: 3 })
          : null;

      const probeCanvas = document.createElement('canvas');
      probeCanvas.width = 160;
      probeCanvas.height = 120;
      const probeCtx = probeCanvas.getContext('2d', { willReadFrequently: true });

      detectTimerRef.current = window.setInterval(async () => {
        const video = videoRef.current;
        if (!video || video.readyState < 2 || !video.videoWidth) return;

        try {
          if (nativeDetector) {
            const faces = await nativeDetector.detect(video);
            if (faces.length === 0) {
              setFaceGuideStatus('searching');
              stableAlignedFramesRef.current = 0;
            } else if (faces.length > 1) {
              setFaceGuideStatus('multiple');
              stableAlignedFramesRef.current = 0;
            } else {
              const box = faces[0].boundingBox;
              const cx = (box.x + box.width / 2) / video.videoWidth;
              const cy = (box.y + box.height / 2) / video.videoHeight;
              const sizeRatio = box.width / video.videoWidth;
              const centered = cx > 0.28 && cx < 0.72 && cy > 0.2 && cy < 0.78 && sizeRatio > 0.16;
              if (centered) {
                setFaceGuideStatus('aligned');
                stableAlignedFramesRef.current += 1;
                if (stableAlignedFramesRef.current >= 3) {
                  beginAutoCountdown();
                }
              } else {
                setFaceGuideStatus('searching');
                stableAlignedFramesRef.current = 0;
              }
            }
          } else if (probeCtx) {
            // Fallback real frame clarity & centered subject luminance check when FaceDetector API is unsupported
            probeCtx.drawImage(video, 0, 0, 160, 120);
            const centerData = probeCtx.getImageData(48, 28, 64, 64).data;
            let lumaSum = 0;
            let skinLike = 0;
            for (let i = 0; i < centerData.length; i += 4) {
              const r = centerData[i];
              const g = centerData[i + 1];
              const b = centerData[i + 2];
              lumaSum += 0.299 * r + 0.587 * g + 0.114 * b;
              if (r > 75 && g > 35 && b > 20 && r > g && r > b && Math.abs(r - g) > 12) {
                skinLike++;
              }
            }
            const totalPixels = centerData.length / 4;
            const avgLuma = lumaSum / totalPixels;
            const skinRatio = skinLike / totalPixels;
            if (avgLuma > 45 && avgLuma < 235 && skinRatio > 0.14) {
              setFaceGuideStatus('aligned');
              stableAlignedFramesRef.current += 1;
              if (stableAlignedFramesRef.current >= 4) {
                beginAutoCountdown();
              }
            } else {
              setFaceGuideStatus('searching');
              stableAlignedFramesRef.current = 0;
            }
          }
        } catch {
          // Keep manual capture working seamlessly
        }
      }, 450);
    } catch (err) {
      setCameraError(
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Camera permission was declined. You can grant camera permission or upload an existing selfie below.'
          : 'Unable to access front-facing camera. Please upload an existing selfie instead.'
      );
    }
  };

  const handleSelfieUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!consentGranted) {
      setCameraError('Please check the biometric processing consent box before uploading your selfie.');
      return;
    }
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setCameraError('Please choose a valid JPEG, PNG, or WebP photograph.');
      return;
    }
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCapturedSelfie(reader.result);
        setCameraError(null);
      }
    };
    reader.readAsDataURL(file);
  };

  const submitSelfieForMatching = async () => {
    if (!session || !capturedSelfie || !consentGranted) return;
    setStep('matching');
    setMatchError(null);
    setNoFaceMessage(null);

    try {
      const res = await apiRequest<{
        noFaceInSelfie?: boolean;
        matches: GuestMatchedPhoto[];
        uncertainCount?: number;
        message?: string;
        selfieDeletedImmediately?: boolean;
      }>('/api/guest/match-selfie', {
        method: 'POST',
        guestSessionToken: session.guestSessionToken,
        body: {
          imageDataUrl: capturedSelfie,
          consentGranted: true,
        },
      });

      if (res.noFaceInSelfie) {
        setNoFaceMessage(res.message || 'No face detected. Please retake your selfie.');
        setMatches([]);
      } else {
        setMatches(res.matches ?? []);
        setUncertainCount(res.uncertainCount ?? 0);
      }
      setSelectedIds(new Set());
      setStep('results');
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'AI photo matching failed. Please try again.');
      setStep('camera_capture');
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleFavorite = (id: string) => {
    setFavorites((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const downloadSinglePhoto = async (photo: GuestMatchedPhoto) => {
    if (!session) return;
    try {
      void apiRequest('/api/guest/download-log', {
        method: 'POST',
        guestSessionToken: session.guestSessionToken,
        body: { photoId: photo.id },
      });
      const res = await fetch(photo.hdUrl);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = photo.filename || `${photo.id}.jpg`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // Fallback direct link
      const a = document.createElement('a');
      a.href = photo.hdUrl;
      a.download = photo.filename;
      a.click();
    }
  };

  const downloadBulkZip = async () => {
    if (!session) return;
    const ids = selectedIds.size > 0 ? Array.from(selectedIds) : matches.map((m) => m.id);
    if (ids.length === 0) return;

    setZipBusy(true);
    try {
      const blob = await apiRequest<Blob>('/api/guest/bulk-zip', {
        method: 'POST',
        guestSessionToken: session.guestSessionToken,
        body: { photoIds: ids },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${session.event.title.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}-photos.zip`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Unable to generate ZIP archive.');
    } finally {
      setZipBusy(false);
    }
  };

  const requestPrivacyDeletion = async () => {
    if (!session) return;
    try {
      const res = await apiRequest<{ message: string }>('/api/guest/privacy-delete', {
        method: 'DELETE',
        guestSessionToken: session.guestSessionToken,
      });
      setPrivacyNotice(res.message);
      setSession(null);
      setMatches([]);
      setCapturedSelfie(null);
      setStep('qr_entry');
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Unable to process deletion request.');
    }
  };

  const displayedPhotos = showFavOnly ? matches.filter((m) => favorites.has(m.id)) : matches;

  // Lightbox keyboard navigation
  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') setLightboxIdx((i) => (i === null ? null : (i + 1) % displayedPhotos.length));
      if (e.key === 'ArrowLeft')
        setLightboxIdx((i) => (i === null ? null : (i - 1 + displayedPhotos.length) % displayedPhotos.length));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxIdx, displayedPhotos.length]);

  return (
    <div className="max-w-6xl mx-auto px-6 lg:px-10 py-14 min-h-[78vh]">
      {privacyNotice && (
        <div className="mb-8 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center justify-between gap-4">
          <span className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            {privacyNotice}
          </span>
          <button type="button" onClick={() => setPrivacyNotice(null)} className="text-xs underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* ============================================================
          STEP 1: QR CODE VALIDATION
         ============================================================ */}
      {step === 'qr_entry' && (
        <div className="max-w-xl mx-auto">
          <div className="text-center mb-10">
            <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#7C6BA6] mb-3">
              {branding.company_name} · Guest Access
            </p>
            <h1 className="font-editorial text-4xl lg:text-5xl font-semibold text-[#0D1526] mb-3">
              {branding.welcome_title || 'Find Your Wedding Memories'}
            </h1>
            <p className="text-sm text-[#4A5366] leading-relaxed">
              Scan the private QR code displayed at your wedding venue, or paste the invite link below to verify your event.
            </p>
          </div>

          <div className="bg-white border border-[#E5E0D8] rounded-2xl p-8">
            <div className="flex items-center gap-3 mb-6 pb-5 border-b border-[#F0ECE4]">
              <div className="w-11 h-11 rounded-xl bg-[#F6F4F0] flex items-center justify-center text-[#0D1526]">
                <QrCode className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-[#0D1526]">Verify Wedding QR Token</h2>
                <p className="text-xs text-[#6B7280]">
                  A valid QR code identifies your event without exposing anyone else’s private photos.
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void validateQrToken(tokenInput);
              }}
              className="space-y-4"
            >
              <div>
                <label htmlFor="qr-token-input" className="block text-xs font-medium text-[#3E4758] mb-1.5">
                  Wedding QR Link or Access Token
                </label>
                <input
                  id="qr-token-input"
                  type="text"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Paste https://.../find?token=... or your event QR token"
                  className="w-full px-4 py-3 text-sm rounded-lg border border-[#D8D2C8] bg-[#FCFBFA] focus:outline-none focus:border-[#0D1526]"
                />
              </div>

              {qrError && (
                <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                  {qrError}
                </div>
              )}

              {systemStatus && !systemStatus.supabase.connected && (
                <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Supabase is not connected yet.{' '}
                  <button
                    type="button"
                    onClick={() => navigate('setup')}
                    className="font-semibold underline cursor-pointer"
                  >
                    Complete Supabase Setup
                  </button>{' '}
                  to create events and generate live wedding QR codes.
                </div>
              )}

              <button
                type="submit"
                disabled={validatingQr}
                className="w-full py-3.5 text-sm font-semibold text-white rounded-lg transition-opacity disabled:opacity-60 cursor-pointer flex items-center justify-center gap-2"
                style={{ backgroundColor: branding.primary_color || '#0D1526' }}
              >
                {validatingQr ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Validating Wedding QR...
                  </>
                ) : (
                  'Continue to Selfie Discovery'
                )}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================
          STEP 2: BIOMETRIC CONSENT & AUTOMATIC CAMERA CAPTURE
         ============================================================ */}
      {step === 'camera_capture' && session && (
        <div className="max-w-2xl mx-auto">
          <div className="text-center mb-8">
            <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#7C6BA6] mb-2">
              {session.branding.companyName} · {session.event.eventDate}
              {session.event.venue ? ` · ${session.event.venue}` : ''}
            </p>
            <h1 className="font-editorial text-4xl font-semibold text-[#0D1526] mb-2">
              {session.event.title}
            </h1>
            <p className="text-sm font-medium text-[#9C7F54] mb-4">{session.event.coupleNames}</p>
            <h2 className="text-lg font-semibold text-[#0D1526]">
              {session.branding.welcomeTitle || 'Find Your Wedding Memories'}
            </h2>
            <p className="text-sm text-[#4A5366] mt-1">
              {session.branding.welcomeMessage || 'Allow camera access to take your selfie and find your photographs.'}
            </p>
          </div>

          <div className="bg-white border border-[#E5E0D8] rounded-2xl p-6 lg:p-8 space-y-6">
            {/* Explicit Biometric Consent */}
            <label className="flex items-start gap-3 p-4 rounded-xl bg-[#F6F4F0] border border-[#E5E0D8] cursor-pointer">
              <input
                type="checkbox"
                checked={consentGranted}
                onChange={(e) => setConsentGranted(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#0D1526]"
              />
              <span className="text-xs text-[#3E4758] leading-relaxed">
                <strong className="text-[#0D1526]">Biometric Processing Consent:</strong> I consent to using my selfie to match my face strictly within <strong>{session.event.title}</strong>.{' '}
                {session.branding.selfieRetentionMinutes === 0
                  ? 'My temporary selfie is deleted immediately after matching and my facial vector is never retained.'
                  : `My temporary selfie is purged automatically within ${session.branding.selfieRetentionMinutes} minutes.`}
              </span>
            </label>

            {matchError && (
              <div className="p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {matchError}
              </div>
            )}

            {cameraError && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {cameraError}
              </div>
            )}

            {/* Live Camera Preview or Captured Selfie Preview */}
            {!cameraActive && !capturedSelfie && (
              <div className="py-10 px-6 text-center rounded-xl border border-dashed border-[#D2C9BA] bg-[#FCFBFA]">
                <div className="w-14 h-14 mx-auto rounded-full bg-[#E8E3F5] text-[#0D1526] flex items-center justify-center mb-4">
                  <Camera className="w-6 h-6" />
                </div>
                <p className="text-sm font-semibold text-[#0D1526] mb-1">Camera stays off until you allow access</p>
                <p className="text-xs text-[#6B7280] max-w-md mx-auto mb-6">
                  When ready, we open your front-facing camera with a face alignment guide and automatically capture once centered.
                </p>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={startCamera}
                    disabled={!consentGranted}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white rounded-lg disabled:opacity-45 cursor-pointer"
                    style={{ backgroundColor: branding.primary_color || '#0D1526' }}
                  >
                    <Camera className="w-4 h-4" />
                    Allow Camera &amp; Start
                  </button>

                  <label
                    className={`inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold rounded-lg border border-[#0D1526]/20 bg-white text-[#0D1526] ${
                      consentGranted ? 'cursor-pointer hover:bg-[#F6F4F0]' : 'opacity-45 pointer-events-none'
                    }`}
                  >
                    <Upload className="w-4 h-4" />
                    Upload Existing Selfie
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handleSelfieUpload}
                      className="hidden"
                      disabled={!consentGranted}
                    />
                  </label>
                </div>
              </div>
            )}

            {cameraActive && (
              <div className="space-y-4">
                <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-[#0D1526]">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />

                  {/* Face Positioning Guide Oval */}
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                    <div
                      className={`w-52 h-68 sm:w-56 sm:h-72 rounded-full border-2 transition-colors duration-200 ${
                        faceGuideStatus === 'aligned'
                          ? 'border-emerald-400 shadow-[0_0_0_9999px_rgba(13,21,38,0.42)]'
                          : faceGuideStatus === 'multiple'
                          ? 'border-amber-400 shadow-[0_0_0_9999px_rgba(13,21,38,0.48)]'
                          : 'border-white/80 shadow-[0_0_0_9999px_rgba(13,21,38,0.48)]'
                      }`}
                    />
                  </div>

                  {/* Countdown Display */}
                  {countdown !== null && (
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <span className="font-editorial text-7xl font-bold text-white drop-shadow-lg">
                        {countdown}
                      </span>
                    </div>
                  )}

                  {/* Clean Guide Instruction Strip */}
                  <div className="absolute bottom-3 inset-x-4 text-center">
                    <p className="inline-block px-4 py-1.5 rounded-lg bg-[#0D1526]/85 text-white text-xs font-medium">
                      {faceGuideStatus === 'aligned'
                        ? countdown !== null
                          ? `Hold steady — capturing in ${countdown}...`
                          : 'Face aligned — preparing automatic capture'
                        : faceGuideStatus === 'multiple'
                        ? 'Multiple faces detected — please frame only your face'
                        : 'Position your face inside the oval in clear lighting'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="px-4 py-2.5 text-xs font-semibold rounded-lg border border-[#E5E0D8] text-[#4A5366] hover:bg-[#F6F4F0] cursor-pointer"
                  >
                    Cancel Camera
                  </button>
                  <button
                    type="button"
                    onClick={captureFrameFromVideo}
                    className="inline-flex items-center gap-2 px-6 py-2.5 text-sm font-semibold rounded-lg text-white cursor-pointer"
                    style={{ backgroundColor: branding.primary_color || '#0D1526' }}
                  >
                    <Camera className="w-4 h-4" />
                    Capture Manually
                  </button>
                </div>
              </div>
            )}

            {capturedSelfie && (
              <div className="space-y-4">
                <div className="aspect-[4/3] max-w-md mx-auto rounded-xl overflow-hidden border border-[#E5E0D8] bg-[#0D1526]">
                  <img
                    src={capturedSelfie}
                    alt="Captured guest selfie preview"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setCapturedSelfie(null);
                      void startCamera();
                    }}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold rounded-lg border border-[#0D1526]/20 bg-white text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer"
                  >
                    <RefreshCw className="w-4 h-4" />
                    Retake Selfie
                  </button>
                  <button
                    type="button"
                    onClick={submitSelfieForMatching}
                    className="inline-flex items-center gap-2 px-7 py-3 text-sm font-semibold rounded-lg text-white cursor-pointer"
                    style={{ backgroundColor: branding.primary_color || '#0D1526' }}
                  >
                    Find My Wedding Photos
                  </button>
                </div>
              </div>
            )}

            <div className="pt-4 border-t border-[#F0ECE4] flex items-center justify-between text-xs text-[#6B7280]">
              <span>Indexed photographs in this event: {session.event.indexedPhotoCount}</span>
              <button
                type="button"
                onClick={requestPrivacyDeletion}
                className="underline hover:text-[#0D1526] cursor-pointer"
              >
                Delete My Session Data
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================
          STEP 3: AI MATCHING ANIMATION
         ============================================================ */}
      {step === 'matching' && (
        <div className="max-w-lg mx-auto py-24 text-center">
          <div className="w-16 h-16 mx-auto mb-6 rounded-full border-2 border-[#C9A97E] border-t-[#0D1526] animate-spin" />
          <h2 className="font-editorial text-3xl lg:text-4xl font-semibold text-[#0D1526] mb-3">
            AI is finding your wedding memories…
          </h2>
          <p className="text-sm text-[#4A5366]">
            Comparing your facial biometric profile securely against indexed photographs from {session?.event.title}.
          </p>
        </div>
      )}

      {/* ============================================================
          STEP 4: PRIVATE MATCHED GUEST PHOTO GALLERY
         ============================================================ */}
      {step === 'results' && session && (
        <div>
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 pb-8 border-b border-[#E5E0D8]">
            <div>
              <p className="text-xs font-medium tracking-[0.16em] uppercase text-[#7C6BA6] mb-2">
                {session.branding.companyName} · {session.event.title}
              </p>
              <h1 className="font-editorial text-4xl lg:text-5xl font-semibold text-[#0D1526]">
                {matches.length > 0 ? 'We found your photographs!' : 'No matching photos found. Try another selfie.'}
              </h1>
              <p className="text-sm text-[#4A5366] mt-2">
                {matches.length > 0
                  ? `${matches.length} matched HD ${matches.length === 1 ? 'photograph' : 'photographs'} · Ranked by biometric confidence${
                      uncertainCount > 0 ? ` · ${uncertainCount} uncertain frames excluded for privacy` : ''
                    }`
                  : noFaceMessage || 'Ensure clear front lighting with your full face visible and try again.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCapturedSelfie(null);
                  setStep('camera_capture');
                }}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg border border-[#0D1526]/20 bg-white text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retake Selfie
              </button>

              {matches.length > 0 && session.event.allowGuestDownloads && (
                <button
                  type="button"
                  onClick={downloadBulkZip}
                  disabled={zipBusy}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold rounded-lg text-white disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  style={{ backgroundColor: branding.primary_color || '#0D1526' }}
                >
                  <FolderArchive className="w-3.5 h-3.5" />
                  {zipBusy
                    ? 'Preparing ZIP...'
                    : selectedIds.size > 0
                    ? `Download Selected ZIP (${selectedIds.size})`
                    : `Download All ZIP (${matches.length})`}
                </button>
              )}

              <button
                type="button"
                onClick={requestPrivacyDeletion}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 cursor-pointer whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete My Data
              </button>
            </div>
          </div>

          {matches.length > 0 && (
            <>
              {/* Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-4 py-5">
                <div className="flex items-center gap-2 p-1 bg-[#F0ECE4] rounded-lg">
                  <button
                    type="button"
                    onClick={() => setShowFavOnly(false)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      !showFavOnly ? 'bg-white text-[#0D1526] shadow-xs' : 'text-[#4A5366]'
                    }`}
                  >
                    All Matched ({matches.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowFavOnly(true)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                      showFavOnly ? 'bg-white text-[#0D1526] shadow-xs' : 'text-[#4A5366]'
                    }`}
                  >
                    Favourites ({favorites.size})
                  </button>
                </div>

                <div className="flex items-center gap-4 text-xs text-[#4A5366]">
                  <button
                    type="button"
                    onClick={() =>
                      setSelectedIds(
                        selectedIds.size === displayedPhotos.length
                          ? new Set()
                          : new Set(displayedPhotos.map((p) => p.id))
                      )
                    }
                    className="underline hover:text-[#0D1526] cursor-pointer"
                  >
                    {selectedIds.size === displayedPhotos.length ? 'Clear Selection' : 'Select All'}
                  </button>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(
                      `I found ${matches.length} wedding memories from ${session.event.title} via ${session.branding.companyName}!`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 hover:underline"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    Share on WhatsApp
                  </a>
                </div>
              </div>

              {/* HD Responsive Photo Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {displayedPhotos.map((photo, index) => {
                  const isSelected = selectedIds.has(photo.id);
                  const isFav = favorites.has(photo.id);
                  return (
                    <article
                      key={photo.id}
                      className={`group bg-white border rounded-xl overflow-hidden transition-all ${
                        isSelected ? 'border-[#0D1526] ring-1 ring-[#0D1526]' : 'border-[#E5E0D8]'
                      }`}
                    >
                      <div className="relative aspect-[4/3] bg-[#ECE8E0] overflow-hidden">
                        <img
                          src={photo.previewUrl}
                          alt={photo.title}
                          loading="lazy"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover cursor-pointer transition-transform duration-500 group-hover:scale-[1.02]"
                          onClick={() => setLightboxIdx(index)}
                        />

                        {photo.watermarkEnabled && (
                          <div className="absolute bottom-2 right-2 px-2 py-0.5 bg-[#0D1526]/70 text-[10px] text-white/90 tracking-wider uppercase pointer-events-none">
                            {session.branding.companyName}
                          </div>
                        )}

                        <div className="absolute top-3 left-3 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleSelect(photo.id)}
                            aria-label="Select photograph"
                            className={`w-7 h-7 rounded-md flex items-center justify-center border transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#0D1526] border-[#0D1526] text-white'
                                : 'bg-white/90 border-[#0D1526]/20 text-transparent hover:text-[#0D1526]'
                            }`}
                          >
                            <Check className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="absolute top-3 right-3 flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleFavorite(photo.id)}
                            aria-label="Toggle favourite"
                            className={`w-8 h-8 rounded-full flex items-center justify-center bg-white/90 cursor-pointer ${
                              isFav ? 'text-rose-600' : 'text-[#4A5366] hover:text-rose-600'
                            }`}
                          >
                            <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setLightboxIdx(index)}
                            aria-label="Full screen preview"
                            className="w-8 h-8 rounded-full flex items-center justify-center bg-white/90 text-[#0D1526] cursor-pointer"
                          >
                            <Maximize2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#0D1526] truncate">{photo.title}</p>
                          <p className="text-xs text-[#6B7280] font-mono-tabular mt-0.5">
                            Match {Math.round(photo.confidence * 100)}%
                          </p>
                        </div>
                        {session.event.allowGuestDownloads && (
                          <button
                            type="button"
                            onClick={() => downloadSinglePhoto(photo)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md border border-[#E5E0D8] text-[#0D1526] hover:bg-[#F6F4F0] cursor-pointer shrink-0"
                          >
                            <Download className="w-3.5 h-3.5" />
                            HD
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </>
          )}
        </div>
      )}

      {/* Fullscreen Lightbox Viewer */}
      {lightboxIdx !== null && displayedPhotos[lightboxIdx] && session && (
        <div
          className="fixed inset-0 z-50 bg-[#0D1526]/95 flex flex-col justify-between p-4 lg:p-8"
          role="dialog"
          aria-modal="true"
        >
          <div className="flex items-center justify-between text-white">
            <div className="text-sm">
              <span className="font-semibold">{displayedPhotos[lightboxIdx].title}</span>
              <span className="text-white/60 ml-3 font-mono-tabular text-xs">
                {lightboxIdx + 1} / {displayedPhotos.length} · {Math.round(displayedPhotos[lightboxIdx].confidence * 100)}% match
              </span>
            </div>
            <div className="flex items-center gap-3">
              {session.event.allowGuestDownloads && (
                <button
                  type="button"
                  onClick={() => downloadSinglePhoto(displayedPhotos[lightboxIdx])}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#E8DCC8] text-[#0D1526] cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download HD
                </button>
              )}
              <button
                type="button"
                onClick={() => setLightboxIdx(null)}
                aria-label="Close preview"
                className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          <div className="relative flex-1 flex items-center justify-center my-4 min-h-0">
            <button
              type="button"
              onClick={() =>
                setLightboxIdx((lightboxIdx - 1 + displayedPhotos.length) % displayedPhotos.length)
              }
              className="absolute left-2 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              aria-label="Previous photograph"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>

            <img
              src={displayedPhotos[lightboxIdx].hdUrl}
              alt={displayedPhotos[lightboxIdx].title}
              referrerPolicy="no-referrer"
              className="max-h-full max-w-full object-contain rounded-lg"
            />

            <button
              type="button"
              onClick={() => setLightboxIdx((lightboxIdx + 1) % displayedPhotos.length)}
              className="absolute right-2 p-3 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
              aria-label="Next photograph"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
