import {
  Camera,
  CameraOff,
  Check,
  ImagePlus,
  Layers,
  Loader2,
  Monitor,
  Music,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { formatSeconds } from '../lib/audio';
import { captureCenterCroppedWebp, cropUploadedImageToWebp } from '../lib/camera';
import { POSE_EXAMPLE_IMAGES, POSE_PROMPTS, type PosePrompt } from '../lib/poses';
import type { CapturedFrame } from '../types';

interface CameraBoothProps {
  role: 'A' | 'B';
  songTitle: string;
  songArtist: string;
  audioUrl: string | null;
  /** Starting second inside the song chosen in SongPicker */
  startSec?: number;
  /** Total duration of the song preview / clip in seconds (typically 30s or 18s) */
  durationSec?: number;
  /** For Person B, Person A's 4 frames appear on the left half */
  partnerPhotoUrls?: [string, string, string, string];
  partnerLabel?: string;
  frames: (CapturedFrame | null)[];
  onFramesChange: (frames: (CapturedFrame | null)[]) => void;
  onComplete: () => void;
  onBack?: () => void;
  ctaLabel: string;
  submitting?: boolean;
  submitError?: string | null;
}

type PaceMode = 'song' | 'five' | 'ten';

function StarMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={className}>
      <path d="M12 1.8l2.9 7.1 7.6.6-5.8 5 1.8 7.5L12 18l-6.5 4 1.8-7.5-5.8-5 7.6-.6L12 1.8z" />
    </svg>
  );
}

/**
 * Right-sized, natural hand-proportion alignment guides placed along the center seam.
 * Sized realistically so your actual hand at arm's length matches easily.
 */
function SeamPoseGuide({
  pose,
  side,
  showMirrorHint = false,
}: {
  pose: PosePrompt['id'];
  side: 'A' | 'B';
  showMirrorHint?: boolean;
}) {
  const isRightSide = side === 'B';
  const mirror = isRightSide ? '-scale-x-100' : '';

  if (pose === 'heart') {
    return (
      <>
        {/* User's compact, natural hand-sized half-heart right against the seam */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 flex items-center ${
            isRightSide ? 'left-0 justify-start' : 'right-0 justify-end'
          }`}
          style={{ paddingTop: '10%' }}
        >
          <svg
            viewBox="0 0 46 68"
            fill="none"
            className={`h-[34%] w-auto opacity-95 drop-shadow-[0_1px_6px_rgba(0,0,0,0.92)] ${mirror}`}
          >
            {/* Natural compact half-heart curve */}
            <path
              d="M45 20 C38 6 14 7 11 26 C8 43 27 56 45 64"
              stroke="#FFFFFF"
              strokeWidth="3.2"
              strokeLinecap="round"
            />
            {/* Tiny finger touch-point dots at the top & bottom seam edges */}
            <circle cx="44" cy="20" r="2.8" fill="#FFFFFF" />
            <circle cx="44" cy="63" r="2.8" fill="#FFFFFF" />
          </svg>
        </div>

        {/* Faint matching half preview on the opposite side of the seam so users see the exact size */}
        {showMirrorHint && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 flex items-center opacity-28 ${
              isRightSide ? 'right-full justify-end' : 'left-full justify-start'
            }`}
            style={{ paddingTop: '10%' }}
          >
            <svg
              viewBox="0 0 46 68"
              fill="none"
              className={`h-[34%] w-auto ${isRightSide ? '' : '-scale-x-100'}`}
            >
              <path
                d="M45 20 C38 6 14 7 11 26 C8 43 27 56 45 64"
                stroke="#FFFFFF"
                strokeWidth="2.4"
                strokeDasharray="4 4"
                strokeLinecap="round"
              />
            </svg>
          </div>
        )}
      </>
    );
  }

  if (pose === 'peace') {
    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute bottom-3 flex items-end ${
          isRightSide ? 'left-3' : 'right-3'
        }`}
      >
        <svg
          viewBox="0 0 56 76"
          fill="none"
          className={`h-[32%] max-h-[82px] min-h-[48px] w-auto opacity-88 drop-shadow-[0_1px_6px_rgba(0,0,0,0.92)] ${mirror}`}
        >
          <path
            d="M21 37 L13 11 C11 7 17 6 19 10 L27 31 L33 9 C35 5 41 7 39 11 L33 36 C39 36 43 41 42 49 L39 60 C37 67 30 70 23 69 C16 68 12 63 13 55 L14 43 C15 39 18 37 21 37 Z"
            fill="rgba(255,255,255,0.10)"
            stroke="#FFFFFF"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  if (pose === 'lean') {
    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0 flex items-end ${
          isRightSide ? 'left-0 justify-start' : 'right-0 justify-end'
        }`}
      >
        <svg
          viewBox="0 0 110 120"
          fill="none"
          className={`h-[90%] w-auto opacity-82 drop-shadow-[0_2px_6px_rgba(0,0,0,0.92)] ${mirror}`}
        >
          {/* Full head-and-shoulders curve proportioned realistically for a seated person */}
          <path
            d="M108 16 C80 12 52 28 46 56 C41 78 52 96 72 103 C42 106 16 112 4 120"
            stroke="#FFFFFF"
            strokeWidth="3.2"
            strokeDasharray="7 5"
            strokeLinecap="round"
          />
          {/* Clean gentle tilt arrow pointing into the center line */}
          <path
            d="M16 56 L36 56 M29 49 L37 56 L29 63"
            stroke="#FFFFFF"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  // Blow a kiss — clear open cupped hand with soft kiss trail + heart heading toward the center seam
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-y-0 flex items-center ${
        isRightSide ? 'left-2 justify-start' : 'right-2 justify-end'
      }`}
      style={{ paddingTop: '6%' }}
    >
      <svg
        viewBox="0 0 92 84"
        fill="none"
        className={`h-[38%] max-h-[104px] min-h-[58px] w-auto opacity-92 drop-shadow-[0_2px_6px_rgba(0,0,0,0.92)] ${mirror}`}
      >
        {/* Cupped hand blowing a kiss toward the center seam */}
        <path
          d="M10 66 C14 55 24 47 36 47 C42 47 47 49 51 53 C46 56 42 57 36 58 L46 61 C42 66 30 72 16 72 C11 72 8 70 10 66 Z"
          fill="rgba(255,255,255,0.14)"
          stroke="#FFFFFF"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Kiss breeze trail toward center line */}
        <path
          d="M52 44 C56 40 60 36 65 32"
          stroke="rgba(255,255,255,0.75)"
          strokeWidth="2"
          strokeDasharray="3 4"
          strokeLinecap="round"
        />
        {/* Floating heart heading into the seam */}
        <path
          d="M76 28 C76 20 66 19 66 26 C66 31 76 38 76 38 C76 38 86 31 86 26 C86 19 76 20 76 28 Z"
          fill="rgba(255,255,255,0.28)"
          stroke="#FFFFFF"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

/**
 * Crisp circular countdown badge centered over the active camera viewfinder.
 */
function CountdownOverlay({
  secondsLeft,
  totalSeconds,
  poseLabel,
}: {
  secondsLeft: number;
  totalSeconds: number;
  poseLabel: string;
}) {
  const displayNum = Math.max(1, Math.ceil(secondsLeft));
  const progress = Math.max(0, Math.min(1, secondsLeft / Math.max(0.5, totalSeconds)));
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference * (1 - progress);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/22"
    >
      <div className="relative flex h-24 w-24 items-center justify-center sm:h-28 sm:w-28">
        <svg viewBox="0 0 88 88" className="absolute inset-0 h-full w-full -rotate-90">
          <circle
            cx="44"
            cy="44"
            r={radius}
            fill="rgba(12,12,11,0.56)"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="4.5"
          />
          <circle
            cx="44"
            cy="44"
            r={radius}
            fill="none"
            stroke="#FAF6EE"
            strokeWidth="4.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
          />
        </svg>
        <span className="relative font-mono text-4xl font-bold tabular-nums text-[#FAF6EE] drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] sm:text-5xl">
          {displayNum}
        </span>
      </div>
      <span className="rounded-sm bg-black/55 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#FAF6EE] backdrop-blur-sm">
        {poseLabel}
      </span>
    </div>
  );
}

export function CameraBooth({
  role,
  songTitle,
  songArtist,
  audioUrl,
  startSec = 0,
  durationSec = 30,
  partnerPhotoUrls,
  partnerLabel = 'Partner',
  frames,
  onFramesChange,
  onComplete,
  onBack,
  ctaLabel,
  submitting = false,
  submitError = null,
}: CameraBoothProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const framesRef = useRef<(CapturedFrame | null)[]>(frames);
  const fileInputsRef = useRef<(HTMLInputElement | null)[]>([null, null, null, null]);
  const batchInputRef = useRef<HTMLInputElement | null>(null);
  const cancelledRef = useRef(false);

  const [cameraState, setCameraState] = useState<'starting' | 'ready' | 'blocked'>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [paceMode, setPaceMode] = useState<PaceMode>('song');
  const [isRunning, setIsRunning] = useState(false);
  const [activePoseIndex, setActivePoseIndex] = useState<number>(0);
  const [retakeIndex, setRetakeIndex] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [stageFlashKey, setStageFlashKey] = useState<number>(0);
  const [flashRow, setFlashRow] = useState<{ index: number; key: number } | null>(null);
  const [ghostSeam, setGhostSeam] = useState(true);
  const [showGuides, setShowGuides] = useState(true);
  const [showExample, setShowExample] = useState(true);
  const [bwPreview, setBwPreview] = useState(true);
  const [isSongPlaying, setIsSongPlaying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [batchUploading, setBatchUploading] = useState(false);

  // Evenly split remaining song length across the 4 poses
  const remainingSongSec = Math.max(10, Math.round((durationSec - startSec) * 10) / 10);
  const autoSongPerPose = Number((remainingSongSec / 4).toFixed(1));
  const paceSeconds =
    paceMode === 'song' ? autoSongPerPose : paceMode === 'five' ? 5 : 10;

  useEffect(() => {
    framesRef.current = frames;
  }, [frames]);

  const playFromOffset = (el: HTMLAudioElement, seekAt: number) => {
    const safeSeek = Math.min(Math.max(0, durationSec - 0.5), Math.max(0, seekAt));
    const applySeek = () => {
      try {
        if (Number.isFinite(el.duration) && el.duration > 1) {
          el.currentTime = Math.min(el.duration - 0.5, safeSeek);
        } else {
          el.currentTime = safeSeek;
        }
      } catch {
        // Ignore seek errors on streaming sources
      }
    };
    if (el.readyState >= 1) {
      applySeek();
    } else {
      el.addEventListener('loadedmetadata', applySeek, { once: true });
    }
    return el.play();
  };

  // Preload single shared song; only loop if the user manually picked a timer longer than the clip
  useEffect(() => {
    if (!audioUrl) {
      audioRef.current = null;
      setIsSongPlaying(false);
      return;
    }
    const el = new Audio(audioUrl);
    el.preload = 'auto';
    el.addEventListener('play', () => setIsSongPlaying(true));
    el.addEventListener('pause', () => setIsSongPlaying(false));
    el.addEventListener('ended', () => {
      if (!cancelledRef.current && paceMode !== 'song') {
        void playFromOffset(el, startSec).catch(() => setIsSongPlaying(false));
      } else {
        setIsSongPlaying(false);
      }
    });
    audioRef.current = el;

    // For the partner opening a shared link, try starting the song immediately
    // (if the browser blocks autoplay, the Play button right in the header starts it in one tap)
    if (role === 'B') {
      void playFromOffset(el, startSec).catch(() => setIsSongPlaying(false));
    }

    return () => {
      el.pause();
      audioRef.current = null;
      setIsSongPlaying(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioUrl, startSec, paceMode, role]);

  const toggleSongPreview = () => {
    const el = audioRef.current;
    if (!el) return;
    if (isSongPlaying) {
      el.pause();
      return;
    }
    void playFromOffset(el, startSec).catch(() => {
      setStatusMessage('Tap Start or Play again to hear the song.');
    });
  };

  // Start camera with audio: false (iOS Safari fix: keeps music loud out of bottom speaker)
  const startCamera = async () => {
    setCameraState('starting');
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('blocked');
      setCameraError('Camera unavailable. Upload a photo on any frame below.');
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
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraState('ready');
    } catch {
      setCameraState('blocked');
      setCameraError(
        'Camera permission blocked. Open in Safari/Chrome or upload a photo on each frame.'
      );
    }
  };

  useEffect(() => {
    void startCamera();
    return () => {
      cancelledRef.current = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (audioRef.current) audioRef.current.pause();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  const stopRun = () => {
    cancelledRef.current = true;
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioRef.current) audioRef.current.pause();
    setIsRunning(false);
    setSecondsLeft(null);
    setRetakeIndex(null);
  };

  const snapFrame = async (index: number, timestamp: number) => {
    const video = videoRef.current;
    if (!video || cameraState !== 'ready') return;
    const key = Date.now() + index;
    setStageFlashKey(key);
    setFlashRow({ index, key });
    try {
      const blob = await captureCenterCroppedWebp(video, true);
      const url = URL.createObjectURL(blob);
      const next = [...framesRef.current];
      const prev = next[index];
      if (prev) URL.revokeObjectURL(prev.url);
      next[index] = { blob, url, timestamp };
      framesRef.current = next;
      onFramesChange(next);
      if (!isRunning) {
        const nextEmpty = next.findIndex((f) => !f);
        if (nextEmpty !== -1) setActivePoseIndex(nextEmpty);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not capture frame.');
    }
  };

  const runSinglePoseCountdown = (idx: number, segSec: number): Promise<void> => {
    return new Promise((resolve) => {
      setActivePoseIndex(idx);
      const start = performance.now();

      const step = () => {
        if (cancelledRef.current) {
          resolve();
          return;
        }
        const elapsed = (performance.now() - start) / 1000;
        const remaining = segSec - elapsed;
        if (remaining > 0) {
          setSecondsLeft(remaining);
          rafRef.current = requestAnimationFrame(step);
        } else {
          setSecondsLeft(null);
          void snapFrame(idx, startSec + (idx + 1) * segSec);
          window.setTimeout(() => resolve(), 350);
        }
      };

      rafRef.current = requestAnimationFrame(step);
    });
  };

  const startSequence = (onlyIndex: number | null = null) => {
    if (cameraState !== 'ready') {
      setStatusMessage('Allow camera access or tap Upload on any frame.');
      return;
    }

    setStatusMessage(null);
    cancelledRef.current = false;
    setRetakeIndex(onlyIndex);
    setIsRunning(true);

    if (onlyIndex === null && framesRef.current.some(Boolean)) {
      framesRef.current.forEach((f) => {
        if (f) URL.revokeObjectURL(f.url);
      });
      const cleared: (CapturedFrame | null)[] = [null, null, null, null];
      framesRef.current = cleared;
      onFramesChange(cleared);
    }

    // Play straight from chosen startSec inside the user gesture (safe even before metadata finishes loading)
    if (audioRef.current) {
      const seekAt =
        onlyIndex !== null && paceMode === 'song'
          ? startSec + onlyIndex * paceSeconds
          : startSec;
      void playFromOffset(audioRef.current, seekAt).catch(() => {});
    }

    void (async () => {
      if (onlyIndex !== null) {
        await runSinglePoseCountdown(onlyIndex, paceSeconds);
      } else {
        for (let i = 0; i < 4; i++) {
          if (cancelledRef.current) break;
          await runSinglePoseCountdown(i, paceSeconds);
        }
      }
      if (!cancelledRef.current) {
        stopRun();
      }
    })();
  };

  const handleGalleryUpload = async (index: number, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMessage(null);
    try {
      const blob = await cropUploadedImageToWebp(file);
      const url = URL.createObjectURL(blob);
      const next = [...framesRef.current];
      const prev = next[index];
      if (prev) URL.revokeObjectURL(prev.url);
      next[index] = { blob, url, timestamp: startSec + (index + 1) * paceSeconds };
      framesRef.current = next;
      onFramesChange(next);
      setFlashRow({ index, key: Date.now() + index });
      const nextEmpty = next.findIndex((f) => !f);
      if (nextEmpty !== -1) setActivePoseIndex(nextEmpty);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not use that photo.');
    } finally {
      const input = fileInputsRef.current[index];
      if (input) input.value = '';
    }
  };

  const handleBatchUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []).filter((f) =>
      f.type.startsWith('image/')
    );
    if (fileList.length === 0) return;
    setStatusMessage(null);
    setBatchUploading(true);
    try {
      const picked = fileList.slice(0, 4);
      const next = [...framesRef.current];
      const emptySlots = next
        .map((f, i) => (f ? -1 : i))
        .filter((i) => i !== -1);

      // Fill empty slots first; if all 4 already exist or more picked than empty, fill from slot 0
      const targetSlots =
        emptySlots.length >= picked.length
          ? emptySlots.slice(0, picked.length)
          : picked.map((_, idx) => idx);

      let added = 0;
      for (let i = 0; i < picked.length; i++) {
        const slot = targetSlots[i];
        const blob = await cropUploadedImageToWebp(picked[i]);
        const url = URL.createObjectURL(blob);
        const prev = next[slot];
        if (prev) URL.revokeObjectURL(prev.url);
        next[slot] = { blob, url, timestamp: startSec + (slot + 1) * paceSeconds };
        added++;
      }

      framesRef.current = next;
      onFramesChange(next);
      setFlashRow({ index: targetSlots[targetSlots.length - 1], key: Date.now() });
      const nextEmpty = next.findIndex((f) => !f);
      if (nextEmpty !== -1) setActivePoseIndex(nextEmpty);
      setStatusMessage(
        added === 4
          ? '4 photos added! Ready to continue or swap any pose.'
          : `Added ${added} photo${added === 1 ? '' : 's'}.`
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Could not use those photos.');
    } finally {
      setBatchUploading(false);
      if (batchInputRef.current) batchInputRef.current.value = '';
    }
  };

  const completedCount = frames.filter(Boolean).length;
  const allCaptured = completedCount === 4;
  const previewFilterClass = bwPreview ? 'grayscale contrast-[1.18]' : '';

  const targetIdx = isRunning
    ? activePoseIndex
    : !allCaptured
      ? Math.max(0, frames.findIndex((f) => !f))
      : activePoseIndex;
  const activePrompt = POSE_PROMPTS[targetIdx] || POSE_PROMPTS[0];
  const activePartnerUrl = partnerPhotoUrls?.[targetIdx];

  let statusHeadline = role === 'A' ? 'READY TO SHOOT' : 'YOUR TURN';
  let statusSub = `${activePrompt.label} — ${
    role === 'A' ? activePrompt.cueA : activePrompt.cueB
  }`;
  if (submitError) {
    statusHeadline = "THAT DIDN'T SEND";
    statusSub = submitError;
  } else if (isRunning) {
    statusHeadline =
      secondsLeft !== null
        ? `0${activePoseIndex + 1} · ${POSE_PROMPTS[activePoseIndex].label}`
        : `0${activePoseIndex + 1} · SNAP!`;
    statusSub = role === 'A' ? POSE_PROMPTS[activePoseIndex].cueA : POSE_PROMPTS[activePoseIndex].cueB;
  } else if (allCaptured) {
    statusHeadline = role === 'A' ? 'STRIP READY' : 'ALL 4 CAPTURED';
    statusSub =
      role === 'A'
        ? 'Create your share link or tap Redo on any pose.'
        : 'Open the studio to adjust filters and save your strip.';
  } else if (completedCount > 0) {
    statusHeadline = `${completedCount} OF 4 DONE`;
    statusSub = `Next: ${activePrompt.label} — ${
      role === 'A' ? activePrompt.cueA : activePrompt.cueB
    }`;
  }

  // Computes smooth fill width (0-100%) inside each of the 4 song segments
  const segmentFillPct = (idx: number) => {
    if (frames[idx] && !(isRunning && activePoseIndex === idx)) return 100;
    if (isRunning && activePoseIndex === idx) {
      if (secondsLeft === null) return 100;
      return Math.max(0, Math.min(100, ((paceSeconds - secondsLeft) / paceSeconds) * 100));
    }
    return 0;
  };

  return (
    <div className="relative mx-auto max-w-6xl rounded-2xl bg-[#F3EFE6] px-4 py-6 text-[#171614] shadow-[0_32px_90px_rgba(0,0,0,0.65)] sm:rounded-3xl sm:px-8 sm:py-9">
      <svg className="absolute h-0 w-0" aria-hidden="true">
        <defs>
          <filter id="torn-paper-edge" x="-4%" y="-2%" width="108%" height="104%">
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.045 0.09"
              numOctaves="3"
              seed="7"
              result="noise"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="noise"
              scale="5"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
      </svg>

      {/* Main layout: BIG live camera stage (left/top) + classic torn-edge strip preview (right/bottom) */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* BIG LIVE CAMERA STAGE */}
        <div className="space-y-4 lg:col-span-8">
          {/* Compact header */}
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <p className="text-[11px] font-medium text-[#171614]/58">
                close apart · {songTitle} ({formatSeconds(startSec)} → {formatSeconds(durationSec)})
              </p>
              <h2 className="mt-0.5 font-sans text-2xl font-extrabold uppercase tracking-[-0.03em] text-[#171614] sm:text-4xl">
                {statusHeadline}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              {audioUrl && (
                <button
                  type="button"
                  onClick={toggleSongPreview}
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-sm border border-[#171614]/25 bg-white/80 px-3 text-[11px] font-semibold text-[#171614] transition-colors hover:bg-white whitespace-nowrap"
                >
                  {isSongPlaying ? (
                    <>
                      <Pause className="h-3 w-3" aria-hidden="true" />
                      Pause song
                    </>
                  ) : (
                    <>
                      <Play className="h-3 w-3" aria-hidden="true" />
                      Play song
                    </>
                  )}
                </button>
              )}
              <p className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums text-[#171614]/65">
                <Music className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{paceSeconds}s / pose</span>
              </p>
            </div>
          </div>

          <p className="text-sm text-[#171614]/75">{statusSub}</p>

          {/* Laptop / screen eye-level alignment instruction */}
          <div className="flex items-start gap-2 rounded-sm border border-[#171614]/12 bg-white/55 px-3 py-2 text-xs text-[#171614]/75">
            <Monitor className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#171614]/65" aria-hidden="true" />
            <span>
              Keep your laptop screen straight at <strong className="font-semibold text-[#171614]">eye level</strong> — center your head and shoulders like the example so both halves match smoothly.
            </span>
          </div>

          {(statusMessage || cameraError) && (
            <p className="text-xs font-medium text-[#9C2F21]">
              {statusMessage || cameraError}
            </p>
          )}

          {/* Large Split Viewfinder — big enough to easily match hand poses on phone & desktop */}
          <div className="relative overflow-hidden rounded-lg bg-[#0E0E0D] shadow-[0_18px_50px_rgba(20,18,15,0.28)]">
            <div className="relative grid aspect-[8/5] w-full grid-cols-2">
              {/* Left half: User A live camera OR Partner A photo */}
              <div className="relative h-full w-full overflow-hidden bg-[#0E0E0D]">
                {role === 'A' ? (
                  cameraState !== 'blocked' ? (
                    <video
                      ref={(el) => {
                        if (el) {
                          videoRef.current = el;
                          if (streamRef.current && el.srcObject !== streamRef.current) {
                            el.srcObject = streamRef.current;
                            void el.play().catch(() => {});
                          }
                        }
                      }}
                      playsInline
                      muted
                      autoPlay
                      className={`h-full w-full -scale-x-100 object-cover ${previewFilterClass}`}
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#FAF6EE]/45">
                      <CameraOff className="h-7 w-7" aria-hidden="true" />
                      <span className="text-xs">Camera off</span>
                    </div>
                  )
                ) : activePartnerUrl ? (
                  <img
                    src={activePartnerUrl}
                    alt={`${partnerLabel} pose ${targetIdx + 1}`}
                    crossOrigin="anonymous"
                    className={`h-full w-full object-cover ${previewFilterClass}`}
                  />
                ) : (
                  <div className="h-full w-full bg-[#0E0E0D]" />
                )}

                {/* User A pose guide with tiny faint mirror hint across center seam */}
                {role === 'A' && cameraState !== 'blocked' && showGuides && !allCaptured && (
                  <SeamPoseGuide
                    pose={activePrompt.id}
                    side="A"
                    showMirrorHint
                  />
                )}
              </div>

              {/* Right half: Waiting black half OR User B live camera */}
              <div className="relative h-full w-full overflow-hidden bg-[#0E0E0D]">
                {role === 'B' ? (
                  cameraState !== 'blocked' ? (
                    <video
                      ref={(el) => {
                        if (el) {
                          videoRef.current = el;
                          if (streamRef.current && el.srcObject !== streamRef.current) {
                            el.srcObject = streamRef.current;
                            void el.play().catch(() => {});
                          }
                        }
                      }}
                      playsInline
                      muted
                      autoPlay
                      className={`h-full w-full -scale-x-100 object-cover ${previewFilterClass}`}
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-[#FAF6EE]/45">
                      <CameraOff className="h-7 w-7" aria-hidden="true" />
                      <span className="text-xs">Camera off</span>
                    </div>
                  )
                ) : showExample ? (
                  <div className="relative h-full w-full overflow-hidden bg-[#0E0E0D]">
                    <img
                      src={POSE_EXAMPLE_IMAGES[targetIdx]}
                      alt={`Example pose ${targetIdx + 1}: ${activePrompt.label}`}
                      className="h-full w-full object-cover opacity-80"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-black/35"
                    />
                    <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
                      <span className="rounded-sm bg-black/65 px-2 py-0.5 font-mono text-[10px] font-medium uppercase tracking-wider text-[#FAF6EE] backdrop-blur-sm">
                        Example · 0{targetIdx + 1}
                      </span>
                    </div>
                    <p className="pointer-events-none absolute inset-x-2.5 bottom-2.5 text-[11px] font-medium leading-snug text-[#FAF6EE] drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                      {activePrompt.label} — {activePrompt.shortTip}
                    </p>
                  </div>
                ) : (
                  <div className="flex h-full w-full items-center justify-center bg-[#0E0E0D] px-3 text-center">
                    <span className="font-mono text-[11px] text-[#FAF6EE]/22">
                      their side
                    </span>
                  </div>
                )}

                {/* Person B Ghost Seam edge */}
                {role === 'B' && cameraState !== 'blocked' && ghostSeam && activePartnerUrl && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-[30%] overflow-hidden opacity-28"
                    style={{
                      maskImage:
                        'linear-gradient(to right, rgba(0,0,0,1) 0%, rgba(0,0,0,0.4) 55%, rgba(0,0,0,0) 100%)',
                      WebkitMaskImage:
                        'linear-gradient(to right, rgba(0,0,0,1) 0%, rgba(0,0,0,0.4) 55%, rgba(0,0,0,0) 100%)',
                    }}
                  >
                    <img
                      src={activePartnerUrl}
                      alt=""
                      crossOrigin="anonymous"
                      className={`h-full w-full object-cover object-right ${previewFilterClass}`}
                    />
                  </div>
                )}

                {/* User B pose guide */}
                {role === 'B' && cameraState !== 'blocked' && showGuides && !allCaptured && (
                  <SeamPoseGuide pose={activePrompt.id} side="B" showMirrorHint={false} />
                )}

                {/* User B compact real example reference card inside camera screen */}
                {role === 'B' && showExample && !allCaptured && (
                  <div className="pointer-events-none absolute right-2 top-2 z-20 w-[34%] max-w-[132px] overflow-hidden rounded-sm border border-white/40 bg-black/75 shadow-[0_8px_24px_rgba(0,0,0,0.65)]">
                    <div className="aspect-[16/9] w-full overflow-hidden">
                      <img
                        src={POSE_EXAMPLE_IMAGES[targetIdx]}
                        alt={`Example pose ${targetIdx + 1}: ${activePrompt.label}`}
                        className="h-full w-full object-cover"
                      />
                    </div>
                    <p className="truncate px-1.5 py-0.5 text-center font-mono text-[9px] font-medium uppercase tracking-wide text-[#FAF6EE]">
                      0{targetIdx + 1} · {activePrompt.label}
                    </p>
                  </div>
                )}
              </div>

              {/* Crisp center seam */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-1/2 z-10 w-px -translate-x-1/2 bg-white/35"
              />

              {/* Subtle eye-level guide line when guides are on */}
              {showGuides && !allCaptured && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-[36%] z-10 border-t border-dashed border-white/25"
                >
                  <span className="ml-2 inline-block -translate-y-full pb-0.5 font-mono text-[9px] uppercase tracking-wider text-white/55">
                    eye level
                  </span>
                </div>
              )}

              {/* Big countdown ring over active user's half */}
              {isRunning && secondsLeft !== null && (
                <div
                  className={`pointer-events-none absolute inset-y-0 z-20 w-1/2 ${
                    role === 'A' ? 'left-0' : 'right-0'
                  }`}
                >
                  <CountdownOverlay
                    secondsLeft={secondsLeft}
                    totalSeconds={paceSeconds}
                    poseLabel={POSE_PROMPTS[activePoseIndex].label}
                  />
                </div>
              )}

              {/* Shutter flash on big stage */}
              {stageFlashKey > 0 && (
                <div
                  key={stageFlashKey}
                  aria-hidden="true"
                  className="animate-shutter-flash pointer-events-none absolute inset-0 z-30 bg-white"
                />
              )}
            </div>

            {/* 4-segment song progress bar showing the split across the 30s song */}
            <div className="grid grid-cols-4 gap-1 bg-[#171614] p-1.5">
              {POSE_PROMPTS.map((p, idx) => (
                <div key={p.id} className="space-y-1">
                  <div className="h-1.5 overflow-hidden rounded-full bg-white/15">
                    <div
                      className="h-full rounded-full bg-[#FAF6EE] transition-all duration-75"
                      style={{ width: `${segmentFillPct(idx)}%` }}
                    />
                  </div>
                  <p
                    className={`truncate text-center text-[10px] ${
                      (isRunning && activePoseIndex === idx) || (!isRunning && targetIdx === idx)
                        ? 'font-semibold text-[#FAF6EE]'
                        : 'text-[#FAF6EE]/48'
                    }`}
                  >
                    0{idx + 1} · {p.label}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Primary controls right under the big camera */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2.5">
              {isRunning ? (
                <button
                  type="button"
                  onClick={stopRun}
                  className="inline-flex min-h-[48px] items-center justify-center rounded-sm bg-[#9C2F21] px-6 text-xs font-bold uppercase tracking-wider text-[#FAF6EE]"
                >
                  Stop
                </button>
              ) : allCaptured ? (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => {
                      stopRun();
                      onComplete();
                    }}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-sm bg-[#171614] px-6 text-xs font-bold uppercase tracking-wider text-[#FAF6EE] transition-colors hover:bg-[#33302B] disabled:opacity-50"
                  >
                    {submitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    {ctaLabel}
                  </button>
                  <button
                    type="button"
                    disabled={cameraState !== 'ready' || submitting}
                    onClick={() => startSequence(null)}
                    className="min-h-[44px] border-b-2 border-[#171614] px-1 text-xs font-bold uppercase tracking-wider text-[#171614]"
                  >
                    Retake all
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={cameraState !== 'ready'}
                    onClick={() => startSequence(null)}
                    className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-sm bg-[#171614] px-6 text-xs font-bold uppercase tracking-wider text-[#FAF6EE] transition-colors hover:bg-[#33302B] disabled:opacity-40 whitespace-nowrap"
                  >
                    Start ({paceSeconds}s × 4)
                  </button>
                  <button
                    type="button"
                    disabled={cameraState !== 'ready'}
                    onClick={() => void snapFrame(targetIdx, startSec + (targetIdx + 1) * paceSeconds)}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-sm border border-[#171614]/25 bg-white/75 px-4 text-xs font-bold uppercase tracking-wider text-[#171614] transition-colors hover:bg-white disabled:opacity-40 whitespace-nowrap"
                  >
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                    Snap 0{targetIdx + 1} now
                  </button>
                  <button
                    type="button"
                    disabled={batchUploading}
                    onClick={() => batchInputRef.current?.click()}
                    className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-sm border border-[#171614] bg-[#E8D5B7] px-4 text-xs font-bold uppercase tracking-wider text-[#171614] transition-colors hover:bg-[#dfc6a1] disabled:opacity-40 whitespace-nowrap"
                  >
                    {batchUploading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Upload 4 photos
                  </button>
                </>
              )}
              {allCaptured && (
                <button
                  type="button"
                  disabled={batchUploading || submitting}
                  onClick={() => batchInputRef.current?.click()}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-sm border border-[#171614]/25 bg-white/80 px-3.5 text-xs font-bold uppercase tracking-wider text-[#171614] transition-colors hover:bg-white disabled:opacity-40 whitespace-nowrap"
                >
                  <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                  Replace photos
                </button>
              )}
              <input
                ref={batchInputRef}
                type="file"
                accept="image/*"
                multiple
                onChange={(e) => void handleBatchUpload(e)}
                className="sr-only"
              />
            </div>

            {/* Timer selector: Song auto-split (default) + quick manual overrides */}
            <div
              role="radiogroup"
              aria-label="Pose timer mode"
              className="inline-flex self-start rounded-sm border border-[#171614]/20 bg-white/70 p-0.5 sm:self-auto"
            >
              <button
                type="button"
                role="radio"
                aria-checked={paceMode === 'song'}
                disabled={isRunning}
                onClick={() => setPaceMode('song')}
                className={`min-h-[36px] px-3 text-[11px] font-semibold tabular-nums transition-colors whitespace-nowrap ${
                  paceMode === 'song'
                    ? 'bg-[#171614] text-[#FAF6EE]'
                    : 'text-[#171614]/68 hover:text-[#171614]'
                }`}
              >
                Song ({autoSongPerPose}s)
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={paceMode === 'five'}
                disabled={isRunning}
                onClick={() => setPaceMode('five')}
                className={`min-h-[36px] px-2.5 text-[11px] font-semibold tabular-nums transition-colors whitespace-nowrap ${
                  paceMode === 'five'
                    ? 'bg-[#171614] text-[#FAF6EE]'
                    : 'text-[#171614]/68 hover:text-[#171614]'
                }`}
              >
                5s
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={paceMode === 'ten'}
                disabled={isRunning}
                onClick={() => setPaceMode('ten')}
                className={`min-h-[36px] px-2.5 text-[11px] font-semibold tabular-nums transition-colors whitespace-nowrap ${
                  paceMode === 'ten'
                    ? 'bg-[#171614] text-[#FAF6EE]'
                    : 'text-[#171614]/68 hover:text-[#171614]'
                }`}
              >
                10s
              </button>
            </div>
          </div>

          {/* Quiet utility links */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-medium text-[#171614]/62">
            <button
              type="button"
              onClick={() => setShowGuides((v) => !v)}
              className="min-h-[36px] underline decoration-[#171614]/25 underline-offset-4 hover:text-[#171614]"
            >
              Guides {showGuides ? 'on' : 'off'}
            </button>

            <button
              type="button"
              onClick={() => setShowExample((v) => !v)}
              className="min-h-[36px] underline decoration-[#171614]/25 underline-offset-4 hover:text-[#171614]"
            >
              Example {showExample ? 'on' : 'off'}
            </button>

            <button
              type="button"
              onClick={() => setBwPreview((v) => !v)}
              className="min-h-[36px] underline decoration-[#171614]/25 underline-offset-4 hover:text-[#171614]"
            >
              {bwPreview ? 'B&W classic' : 'Color'}
            </button>

            {role === 'B' && (
              <button
                type="button"
                onClick={() => setGhostSeam((v) => !v)}
                className="inline-flex min-h-[36px] items-center gap-1 underline decoration-[#171614]/25 underline-offset-4 hover:text-[#171614]"
              >
                <Layers className="h-3 w-3" aria-hidden="true" />
                Ghost {ghostSeam ? 'on' : 'off'}
              </button>
            )}

            {onBack && !isRunning && (
              <button
                type="button"
                onClick={() => {
                  stopRun();
                  onBack();
                }}
                className="min-h-[36px] underline decoration-[#171614]/25 underline-offset-4 hover:text-[#171614]"
              >
                Change song
              </button>
            )}

            <span className="ml-auto hidden font-mono text-[11px] tabular-nums text-[#171614]/45 sm:inline">
              {songArtist}
              {retakeIndex !== null ? ` · redoing 0${retakeIndex + 1}` : ` · ${completedCount}/4`}
            </span>
          </div>
        </div>

        {/* Classic torn-edge 4-row strip preview */}
        <div className="flex flex-col items-center lg:col-span-4">
          <div className="mb-2 flex w-full max-w-[270px] items-center justify-between text-[11px] text-[#171614]/55">
            <span className="inline-flex items-center gap-1 font-medium">
              <StarMark className="h-3 w-3 text-[#171614]" />
              Your strip
            </span>
            <span className="font-mono tabular-nums">{completedCount}/4 saved</span>
          </div>

          <div className="relative w-full max-w-[270px] p-3">
            <div className="torn-paper-bg-light" aria-hidden="true" />

            <div className="relative z-10 flex flex-col gap-2.5">
              {[0, 1, 2, 3].map((idx) => {
                const frame = frames[idx];
                const partnerUrl = partnerPhotoUrls?.[idx];
                const isSelected = targetIdx === idx && !allCaptured;

                return (
                  <div key={idx} className="space-y-1">
                    <button
                      type="button"
                      onClick={() => !isRunning && setActivePoseIndex(idx)}
                      className={`relative grid aspect-[8/5] w-full grid-cols-2 overflow-hidden bg-[#0E0E0D] text-left ${
                        isSelected ? 'ring-2 ring-[#171614]' : ''
                      }`}
                    >
                      {/* Left half */}
                      {role === 'A' ? (
                        frame ? (
                          <img
                            src={frame.url}
                            alt={`Pose ${idx + 1}`}
                            className={`h-full w-full object-cover ${previewFilterClass}`}
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-[#181715] font-mono text-[10px] text-[#FAF6EE]/30">
                            0{idx + 1}
                          </div>
                        )
                      ) : partnerUrl ? (
                        <img
                          src={partnerUrl}
                          alt={`${partnerLabel} pose ${idx + 1}`}
                          crossOrigin="anonymous"
                          className={`h-full w-full object-cover ${previewFilterClass}`}
                        />
                      ) : (
                        <div className="bg-[#0E0E0D]" />
                      )}

                      {/* Right half */}
                      {role === 'B' ? (
                        frame ? (
                          <img
                            src={frame.url}
                            alt={`Your pose ${idx + 1}`}
                            className={`h-full w-full object-cover ${previewFilterClass}`}
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-[#181715] font-mono text-[10px] text-[#FAF6EE]/30">
                            0{idx + 1}
                          </div>
                        )
                      ) : (
                        <div className="bg-[#0E0E0D]" />
                      )}

                      {flashRow?.index === idx && (
                        <div
                          key={flashRow.key}
                          aria-hidden="true"
                          className="animate-shutter-flash pointer-events-none absolute inset-0 bg-white"
                        />
                      )}

                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/15"
                      />
                    </button>

                    {!isRunning && (
                      <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] font-medium text-[#171614]/75">
                        <span className="truncate font-semibold">
                          0{idx + 1} · {POSE_PROMPTS[idx].label}
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={cameraState !== 'ready'}
                            onClick={() => startSequence(idx)}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-sm border border-[#171614]/18 bg-white/75 px-2 text-[11px] font-semibold text-[#171614] transition-colors hover:bg-white disabled:opacity-35"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            Redo
                          </button>
                          <button
                            type="button"
                            onClick={() => fileInputsRef.current[idx]?.click()}
                            className="inline-flex min-h-[34px] items-center gap-1 rounded-sm border border-[#171614]/25 bg-[#E8D5B7]/65 px-2.5 text-[11px] font-semibold text-[#171614] transition-colors hover:bg-[#E8D5B7]"
                          >
                            <ImagePlus className="h-3 w-3" aria-hidden="true" />
                            Upload
                          </button>
                        </div>
                      </div>
                    )}

                    <input
                      ref={(el) => {
                        fileInputsRef.current[idx] = el;
                      }}
                      type="file"
                      accept="image/*"
                      onChange={(e) => void handleGalleryUpload(idx, e)}
                      className="sr-only"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
