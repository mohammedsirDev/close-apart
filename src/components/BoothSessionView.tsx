import {
  ArrowLeft,
  ArrowLeftRight,
  Check,
  Download,
  Film,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  canvasToPngBlob,
  FILTER_PRESETS,
  formatFullBoothTimestamp,
  renderPhotoStrip,
  STRIP_THEMES,
} from '../lib/stitch';
import {
  getSavedPrinterMuted,
  playVintagePrinterSound,
  type PrinterSoundHandle,
  savePrinterMuted,
  unlockPrinterAudio,
} from '../lib/printerSound';
import { type RenderedVideoResult, renderPhotoStripVideo } from '../lib/video';
import type {
  BoothResponse,
  CapturedFrame,
  FilterPreset,
  StripTheme,
} from '../types';
import { CameraBooth } from './CameraBooth';
import { LoadingScreen3D } from './LoadingScreen3D';
import { VideoExportModal } from './VideoExportModal';

interface BoothSessionViewProps {
  boothId: string;
  onGoHome: () => void;
}

export function BoothSessionView({ boothId, onGoHome }: BoothSessionViewProps) {
  const [booth, setBooth] = useState<BoothResponse | null>(null);
  const [resolvedAudioUrl, setResolvedAudioUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Person B workflow & shared completion sync
  const [mode, setMode] = useState<'shoot' | 'studio'>('shoot');
  const [framesB, setFramesB] = useState<(CapturedFrame | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const [savedRightUrls, setSavedRightUrls] = useState<[string, string, string, string] | null>(null);
  const [savingCompletion, setSavingCompletion] = useState(false);
  const [completionSaved, setCompletionSaved] = useState(false);
  const [completionError, setCompletionError] = useState<string | null>(null);

  // Darkroom Strip Studio controls
  const stripCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [filter, setFilter] = useState<FilterPreset>('bw');
  const [swapSides, setSwapSides] = useState(false);
  const [theme, setTheme] = useState<StripTheme>('cream');
  const [sprockets, setSprockets] = useState(false);
  const [nameA, setNameA] = useState('');
  const [cityA, setCityA] = useState('');
  const [nameB, setNameB] = useState('');
  const [cityB, setCityB] = useState('');
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [sharedFeedback, setSharedFeedback] = useState<string | null>(null);
  const [makingVideo, setMakingVideo] = useState(false);
  const [videoProgress, setVideoProgress] = useState(0);
  const [videoStage, setVideoStage] = useState('');
  const [generatedVideo, setGeneratedVideo] = useState<RenderedVideoResult | null>(null);

  // Delete session state
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleted, setDeleted] = useState(false);

  // Darkroom Studio song replay controls
  const studioAudioRef = useRef<HTMLAudioElement | null>(null);
  const [studioPlaying, setStudioPlaying] = useState(false);

  // Vintage photo booth printer sound & synchronized dispenser animation
  const stripSlideRef = useRef<HTMLDivElement | null>(null);
  const printerHandleRef = useRef<PrinterSoundHandle | null>(null);
  const hasPrintedOnceRef = useRef(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [hasPrintedOnce, setHasPrintedOnce] = useState(false);
  const [printerMuted, setPrinterMuted] = useState<boolean>(() => getSavedPrinterMuted());
  const printerMutedRef = useRef(printerMuted);
  printerMutedRef.current = printerMuted;

  const stopPrinterSequence = () => {
    if (printerHandleRef.current) {
      printerHandleRef.current.stop();
      printerHandleRef.current = null;
    }
    setIsPrinting(false);
  };

  const startPrinterSequence = () => {
    stopPrinterSequence();
    hasPrintedOnceRef.current = true;
    setHasPrintedOnce(true);

    // Restart CSS print keyframes smoothly without unmounting the <canvas>
    const el = stripSlideRef.current;
    if (el) {
      el.classList.remove('animate-booth-print');
      void el.offsetWidth;
    }
    setIsPrinting(true);

    const handle = playVintagePrinterSound({ muted: printerMutedRef.current });
    printerHandleRef.current = handle;
    void handle.finished.then(() => {
      if (printerHandleRef.current === handle) {
        printerHandleRef.current = null;
        setIsPrinting(false);
        // Gently start the chosen song right after the vintage print ejects
        const songEl = studioAudioRef.current;
        if (songEl && !printerMutedRef.current) {
          const offset = Math.max(0, booth?.song.startSec ?? 0);
          try {
            if (Number.isFinite(songEl.duration) && songEl.duration > 1) {
              songEl.currentTime = Math.min(songEl.duration - 0.5, offset);
            } else {
              songEl.currentTime = offset;
            }
          } catch {
            // ignore seek errors
          }
          void songEl.play().catch(() => {
            // Autoplay blocked — user can tap Play song
          });
        }
      }
    });
  };

  const togglePrinterMute = () => {
    setPrinterMuted((prev) => {
      const next = !prev;
      savePrinterMuted(next);
      printerHandleRef.current?.setMuted(next);
      return next;
    });
  };

  useEffect(() => {
    return () => {
      if (printerHandleRef.current) {
        printerHandleRef.current.stop();
        printerHandleRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/booth/${encodeURIComponent(boothId)}`);
        const data = (await res.json()) as BoothResponse & { error?: string };
        if (!res.ok) {
          if (active) setError(data.error || 'Could not load this photo booth link.');
          return;
        }
        if (active) {
          setBooth(data);
          setResolvedAudioUrl(data.audioUrl || null);
          if (data.nameA && data.nameA !== 'First half') setNameA(data.nameA);
          if (data.cityA && data.cityA !== 'Somewhere') setCityA(data.cityA);
          if (data.nameB) setNameB(data.nameB);
          if (data.cityB) setCityB(data.cityB);
          if (data.photoUrlsB && data.photoUrlsB.length === 4) {
            setSavedRightUrls(data.photoUrlsB);
            setCompletionSaved(true);
            setMode('studio');
          }
        }

        // Browser-side CORS fallback if the server couldn't refresh the preview URL
        if (!data.audioUrl && data.song && data.song.source !== 'custom') {
          try {
            let fallbackUrl: string | null = null;
            if (data.song.source === 'itunes' && data.song.itunesId) {
              const lookupRes = await fetch(
                `https://itunes.apple.com/lookup?id=${encodeURIComponent(String(data.song.itunesId))}&entity=song`
              );
              if (lookupRes.ok) {
                const lookupJson = (await lookupRes.json()) as {
                  results?: Array<{ previewUrl?: string }>;
                };
                fallbackUrl = lookupJson.results?.find((t) => Boolean(t.previewUrl))?.previewUrl || null;
              }
            }
            if (!fallbackUrl && data.song.title) {
              const term = `${data.song.title} ${data.song.artist || ''}`.trim();
              const searchRes = await fetch(
                `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=3`
              );
              if (searchRes.ok) {
                const searchJson = (await searchRes.json()) as {
                  results?: Array<{ previewUrl?: string }>;
                };
                fallbackUrl = searchJson.results?.find((t) => Boolean(t.previewUrl))?.previewUrl || null;
              }
            }
            if (active && fallbackUrl) {
              setResolvedAudioUrl(fallbackUrl);
            }
          } catch {
            // Keep silent if offline or blocked
          }
        }
      } catch {
        if (active) setError('Could not connect to load this strip.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [boothId]);

  useEffect(() => {
    if (mode !== 'studio' || !resolvedAudioUrl || !booth) {
      if (studioAudioRef.current) {
        studioAudioRef.current.pause();
        studioAudioRef.current = null;
      }
      setStudioPlaying(false);
      return;
    }
    const el = new Audio(resolvedAudioUrl);
    el.preload = 'auto';
    let triedProxyFallback = false;
    const isExternal = /^https:\/\//i.test(resolvedAudioUrl);
    el.addEventListener('error', () => {
      if (isExternal && !triedProxyFallback) {
        triedProxyFallback = true;
        el.src = `/api/audio-proxy?url=${encodeURIComponent(resolvedAudioUrl)}`;
        el.load();
      } else {
        setStudioPlaying(false);
      }
    });
    el.addEventListener('play', () => setStudioPlaying(true));
    el.addEventListener('pause', () => setStudioPlaying(false));
    el.addEventListener('ended', () => setStudioPlaying(false));
    studioAudioRef.current = el;
    return () => {
      el.pause();
      studioAudioRef.current = null;
      setStudioPlaying(false);
    };
  }, [mode, resolvedAudioUrl, booth]);

  const toggleStudioSong = () => {
    const el = studioAudioRef.current;
    if (!el || !booth) return;
    if (studioPlaying) {
      el.pause();
      return;
    }
    const offset = Math.max(0, booth.song.startSec ?? 0);
    const applySeek = () => {
      try {
        if (Number.isFinite(el.duration) && el.duration > 1) {
          el.currentTime = Math.min(el.duration - 0.5, offset);
        } else {
          el.currentTime = offset;
        }
      } catch {
        // Ignore seek errors
      }
    };
    if (el.readyState >= 1) {
      applySeek();
    } else {
      el.addEventListener('loadedmetadata', applySeek, { once: true });
    }
    void el.play().catch(() => setStudioPlaying(false));
  };

  const uploadPartnerFrames = async (
    targetBoothId: string,
    framesToSave: (CapturedFrame | null)[]
  ) => {
    if (framesToSave.some((f) => !f)) return;
    setSavingCompletion(true);
    setCompletionError(null);
    setCompletionSaved(false);
    try {
      const formData = new FormData();
      for (let i = 0; i < 4; i++) {
        formData.append(`b${i + 1}`, framesToSave[i]!.blob, `b${i + 1}.webp`);
      }
      formData.append(
        'meta',
        JSON.stringify({
          nameB: nameB.trim(),
          cityB: cityB.trim(),
        })
      );
      const res = await fetch(`/api/booth/${encodeURIComponent(targetBoothId)}/complete`, {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        photoUrlsB?: [string, string, string, string];
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setCompletionError(
          data.error || 'Could not sync your photos to the shared link.'
        );
        return;
      }
      setCompletionSaved(true);
      if (data.photoUrlsB) {
        setSavedRightUrls(data.photoUrlsB);
      }
    } catch {
      setCompletionError('Could not sync your photos to the shared link.');
    } finally {
      setSavingCompletion(false);
    }
  };

  const rightUrls = useMemo(() => {
    if (framesB.every((f) => Boolean(f))) {
      return [
        framesB[0]!.url,
        framesB[1]!.url,
        framesB[2]!.url,
        framesB[3]!.url,
      ] as [string, string, string, string];
    }
    return savedRightUrls;
  }, [framesB, savedRightUrls]);

  const dateLabel = useMemo(() => {
    if (!booth) return '';
    return formatFullBoothTimestamp(booth.completedAt || booth.createdAt);
  }, [booth]);

  useEffect(() => {
    if (mode !== 'studio' || !booth || !rightUrls || !stripCanvasRef.current) return;
    let cancelled = false;
    const render = async () => {
      setRendering(true);
      setRenderError(null);
      try {
        await renderPhotoStrip(stripCanvasRef.current!, {
          leftUrls: booth.photoUrls,
          rightUrls,
          filter,
          swapSides,
          theme,
          sprockets,
          nameA: swapSides ? nameB || 'Second half' : nameA || booth.nameA,
          nameB: swapSides ? nameA || booth.nameA : nameB || 'Second half',
          cityA: swapSides ? cityB || 'Your city' : cityA || booth.cityA,
          cityB: swapSides ? cityA || booth.cityA : cityB || 'Your city',
          songTitle: booth.song.title,
          songArtist: booth.song.artist,
          dateLabel,
        });
      } catch (err) {
        if (!cancelled) {
          setRenderError(
            err instanceof Error ? err.message : 'Could not render the photo strip.'
          );
        }
      } finally {
        if (!cancelled) {
          setRendering(false);
          if (!hasPrintedOnceRef.current) {
            startPrinterSequence();
          }
        }
      }
    };
    void render();
    return () => {
      cancelled = true;
    };
  }, [mode, booth, rightUrls, filter, swapSides, theme, sprockets, nameA, cityA, nameB, cityB, dateLabel]);

  const handleDownloadPhoto = async () => {
    const canvas = stripCanvasRef.current;
    if (!canvas || !booth) return;
    setSaving(true);
    setSharedFeedback(null);
    setRenderError(null);
    try {
      const blob = await canvasToPngBlob(canvas);
      const fileName = `close-apart-${booth.id}.png`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setSharedFeedback('Downloaded');
    } catch {
      setRenderError('Could not download image. Try taking a screenshot as a backup.');
    } finally {
      setSaving(false);
      window.setTimeout(() => setSharedFeedback(null), 2600);
    }
  };

  const handleMakeVideo = async () => {
    if (!booth || !rightUrls) return;
    setMakingVideo(true);
    setVideoProgress(5);
    setVideoStage('Preparing video…');
    setRenderError(null);
    if (studioAudioRef.current && studioPlaying) {
      studioAudioRef.current.pause();
    }
    try {
      const result = await renderPhotoStripVideo({
        leftUrls: booth.photoUrls,
        rightUrls,
        filter,
        swapSides,
        theme,
        sprockets,
        nameA: swapSides ? nameB || 'Second half' : nameA || booth.nameA,
        nameB: swapSides ? nameA || booth.nameA : nameB || 'Second half',
        cityA: swapSides ? cityB || 'Your city' : cityA || booth.cityA,
        cityB: swapSides ? cityA || booth.cityA : cityB || 'Your city',
        songTitle: booth.song.title,
        songArtist: booth.song.artist,
        dateLabel,
        audioUrl: resolvedAudioUrl,
        startSec: booth.song.startSec ?? 0,
        durationSec: booth.song.durationSec,
        onProgress: (pct, stage) => {
          setVideoProgress(pct);
          setVideoStage(stage);
        },
      });
      if (generatedVideo) URL.revokeObjectURL(generatedVideo.url);
      setGeneratedVideo(result);
    } catch (err) {
      setRenderError(
        err instanceof Error ? err.message : 'Could not create the video right now.'
      );
    } finally {
      setMakingVideo(false);
    }
  };

  const handleShareStrip = async () => {
    const canvas = stripCanvasRef.current;
    if (!canvas || !booth) return;
    setSaving(true);
    setSharedFeedback(null);
    setRenderError(null);
    try {
      const blob = await canvasToPngBlob(canvas);
      const fileName = `close-apart-${booth.id}.png`;
      const file = new File([blob], fileName, { type: 'image/png' });

      if (
        typeof navigator !== 'undefined' &&
        navigator.canShare &&
        navigator.canShare({ files: [file] }) &&
        navigator.share
      ) {
        try {
          await navigator.share({
            files: [file],
            title: `${booth.nameA} & ${nameB || 'Second half'} — close apart`,
          });
          setSharedFeedback('Shared');
          return;
        } catch (shareErr) {
          if ((shareErr as Error)?.name === 'AbortError') return;
        }
      }

      // Fallback directly to downloading the photo if share isn't supported for files
      await handleDownloadPhoto();
    } catch {
      setRenderError('Could not share image. Use Download Photo instead.');
    } finally {
      setSaving(false);
      window.setTimeout(() => setSharedFeedback(null), 2600);
    }
  };

  const handleDeleteBooth = async () => {
    setDeleting(true);
    try {
      const res = await fetch(`/api/booth/${encodeURIComponent(boothId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setError(data.error || 'Could not delete this session.');
        return;
      }
      setDeleted(true);
      setBooth(null);
    } catch {
      setError('Could not delete this session right now.');
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  if (loading) {
    return <LoadingScreen3D label="Developing the first half..." />;
  }

  if (deleted) {
    return (
      <div className="mx-auto flex min-h-[55vh] max-w-md flex-col items-center justify-center text-center">
        <h2 className="font-serif text-4xl italic text-[#FAF6EE]">
          Wiped from the darkroom
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-[#FAF6EE]/65">
          All four photos and audio clip for this link have been permanently deleted.
        </p>
        <button
          type="button"
          onClick={onGoHome}
          className="mt-7 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#FAF6EE] px-6 py-3 text-sm font-semibold text-[#0C0C0B] transition-colors hover:bg-[#E8D5B7]"
        >
          Start a new strip
        </button>
      </div>
    );
  }

  if (error || !booth) {
    return (
      <div className="mx-auto flex min-h-[55vh] max-w-md flex-col items-center justify-center text-center">
        <h2 className="font-serif text-4xl italic text-[#FAF6EE]">
          This link has faded
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-[#FAF6EE]/65">
          {error || 'This booth strip does not exist or has been removed.'}
        </p>
        <button
          type="button"
          onClick={onGoHome}
          className="mt-7 inline-flex min-h-[48px] items-center justify-center rounded-xl bg-[#FAF6EE] px-6 py-3 text-sm font-semibold text-[#0C0C0B] transition-colors hover:bg-[#E8D5B7]"
        >
          Create a new booth
        </button>
      </div>
    );
  }

  if (mode === 'shoot') {
    return (
      <div className="animate-fade-up">
        <CameraBooth
          role="B"
          songTitle={booth.song.title}
          songArtist={booth.song.artist}
          audioUrl={resolvedAudioUrl}
          startSec={booth.song.startSec ?? 0}
          durationSec={booth.song.durationSec}
          partnerPhotoUrls={booth.photoUrls}
          partnerLabel={booth.nameA}
          frames={framesB}
          onFramesChange={setFramesB}
          onComplete={() => {
            unlockPrinterAudio();
            hasPrintedOnceRef.current = false;
            setHasPrintedOnce(false);
            setMode('studio');
            if (booth) {
              void uploadPartnerFrames(booth.id, framesB);
            }
          }}
          ctaLabel="Develop Strip"
        />
      </div>
    );
  }

  return (
    <div className="animate-fade-up space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-[#E8D5B7]">Darkroom Strip Studio</p>
          <h2 className="mt-1 font-serif text-3xl italic tracking-tight text-[#FAF6EE] sm:text-4xl">
            {nameA.trim() || (booth.nameA !== 'First half' ? booth.nameA : 'you')}
            <span className="mx-2 text-[#E8A598]" aria-hidden="true">♥</span>
            {nameB.trim() || 'your love'}
          </h2>
          <p className="mt-1 font-mono text-[11px] text-[#FAF6EE]/48">
            {dateLabel}
          </p>
          <p className="mt-1 text-sm text-[#FAF6EE]/62">
            {cityA.trim() || booth.cityA} ↔ {cityB.trim() || 'Your city'}
            <span className="mx-1.5" aria-hidden="true">·</span>
            1 combined high-res PNG
            {savingCompletion && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="text-[#E8D5B7]">Syncing to shared link…</span>
              </>
            )}
            {!savingCompletion && completionSaved && (
              <>
                <span className="mx-1.5" aria-hidden="true">·</span>
                <span className="text-[#E8D5B7]/85">Both partners can download</span>
              </>
            )}
          </p>
          {completionError && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-[#E8A598]">
              <span>{completionError}</span>
              <button
                type="button"
                onClick={() => void uploadPartnerFrames(booth.id, framesB)}
                className="underline underline-offset-2 hover:text-[#FAF6EE]"
              >
                Retry sync
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {resolvedAudioUrl && (
            <button
              type="button"
              onClick={toggleStudioSong}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#E8D5B7]/45 bg-[#E8D5B7]/12 px-4 py-2 text-xs font-medium text-[#E8D5B7] transition-colors hover:bg-[#E8D5B7]/20 whitespace-nowrap shrink-0"
            >
              {studioPlaying ? (
                <>
                  <Pause className="h-3.5 w-3.5" aria-hidden="true" />
                  Pause song
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  Play song
                </>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setSwapSides((v) => !v)}
            className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              swapSides
                ? 'border-[#E8D5B7] bg-[#E8D5B7]/14 text-[#E8D5B7]'
                : 'border-[#FAF6EE]/16 text-[#FAF6EE]/82 hover:border-[#E8D5B7] hover:text-[#FAF6EE]'
            }`}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />
            Swap sides
          </button>
          <button
            type="button"
            onClick={() => {
              stopPrinterSequence();
              hasPrintedOnceRef.current = false;
              setHasPrintedOnce(false);
              setMode('shoot');
            }}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#FAF6EE]/16 px-4 py-2 text-xs font-medium text-[#FAF6EE]/82 transition-colors hover:border-[#E8D5B7] hover:text-[#FAF6EE] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            Retake poses
          </button>
        </div>
      </div>

      {/* 2-column Darkroom Studio layout */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Live Canvas Strip Preview inside a vintage photo booth dispenser slot */}
        <div className="flex flex-col items-center lg:col-span-6">
          <div className="w-full max-w-[416px]">
            {/* Brushed dark metal dispenser housing & exit slot */}
            <div
              className={`relative z-10 rounded-t-xl border border-b-0 border-[#FAF6EE]/18 bg-gradient-to-b from-[#252320] via-[#191816] to-[#11100E] px-4 pt-3 pb-2.5 shadow-[0_12px_28px_rgba(0,0,0,0.65)] ${
                isPrinting ? 'animate-booth-jitter' : ''
              }`}
            >
              {/* Tiny corner bezel rivets */}
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-2.5 left-2.5 h-1.5 w-1.5 rounded-full border border-[#FAF6EE]/20 bg-[#0A0A09]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-2.5 right-2.5 h-1.5 w-1.5 rounded-full border border-[#FAF6EE]/20 bg-[#0A0A09]"
              />

              <div className="flex items-center justify-between gap-2 px-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full transition-colors ${
                      isPrinting
                        ? 'animate-booth-led bg-[#E8A55C]'
                        : hasPrintedOnce
                          ? 'bg-[#E8D5B7] shadow-[0_0_6px_rgba(232,213,183,0.45)]'
                          : 'bg-[#FAF6EE]/25'
                    }`}
                  />
                  <span className="truncate font-mono text-[10px] uppercase tracking-[0.16em] text-[#FAF6EE]/70">
                    {isPrinting
                      ? 'Printing strip…'
                      : hasPrintedOnce
                        ? 'Photo ready'
                        : 'Preparing booth…'}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  {hasPrintedOnce && !isPrinting && (
                    <button
                      type="button"
                      onClick={() => startPrinterSequence()}
                      aria-label="Replay print animation and sound"
                      title="Reprint"
                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[#FAF6EE]/12 bg-[#0C0C0B]/70 text-[#FAF6EE]/70 transition-colors hover:border-[#E8D5B7]/50 hover:text-[#E8D5B7]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={togglePrinterMute}
                    aria-pressed={printerMuted}
                    aria-label={printerMuted ? 'Unmute printer sound' : 'Mute printer sound'}
                    title={printerMuted ? 'Unmute sound' : 'Mute sound'}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
                      printerMuted
                        ? 'border-[#FAF6EE]/12 bg-[#0C0C0B]/70 text-[#FAF6EE]/42 hover:text-[#FAF6EE]/80'
                        : 'border-[#E8D5B7]/40 bg-[#E8D5B7]/12 text-[#E8D5B7] hover:bg-[#E8D5B7]/20'
                    }`}
                  >
                    {printerMuted ? (
                      <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {/* Recessed black paper exit slit */}
              <div
                aria-hidden="true"
                className="mt-2.5 h-2.5 w-full rounded-full border border-[#FAF6EE]/10 bg-[#050504] shadow-[inset_0_3px_6px_rgba(0,0,0,0.95)]"
              />
            </div>

            {/* Pickup bay clipping container so the strip visibly slides out of the slot */}
            <div className="relative overflow-hidden rounded-b-xl border-x border-b border-[#FAF6EE]/10 bg-gradient-to-b from-[#080807] via-[#0C0C0B] to-[#11100E] px-2 pt-0 pb-3">
              {/* Soft cast shadow directly under the slot lip onto the emerging photo paper */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 top-0 z-10 h-6 bg-gradient-to-b from-black/80 via-black/35 to-transparent"
              />

              <div
                ref={stripSlideRef}
                className={`relative mx-auto w-full max-w-[400px] overflow-hidden rounded-b-lg shadow-[0_28px_80px_rgba(0,0,0,0.72)] ${
                  isPrinting
                    ? 'animate-booth-print'
                    : !hasPrintedOnce
                      ? '-translate-y-full'
                      : ''
                }`}
              >
                <canvas
                  ref={stripCanvasRef}
                  className="block h-auto w-full"
                  aria-label="Rendered collaborative photo strip preview"
                />
                {rendering && (
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/45 px-4 text-center backdrop-blur-[2px]">
                    <Loader2 className="h-6 w-6 animate-spin text-[#E8D5B7]" aria-hidden="true" />
                  </div>
                )}
              </div>
            </div>
          </div>
          {renderError && (
            <p className="mt-3 text-center text-xs text-[#E8A598]">{renderError}</p>
          )}
        </div>

        {/* Studio Controls */}
        <div className="space-y-6 rounded-2xl border border-[#FAF6EE]/12 bg-[#141412] p-5 sm:p-6 lg:col-span-6">
          {/* Lighting-Harmonizer Filters */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#FAF6EE]/82">
                Lighting harmonizer
              </p>
              <span className="font-mono text-[11px] text-[#FAF6EE]/45">
                Blends both halves
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {FILTER_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setFilter(preset.id)}
                  aria-pressed={filter === preset.id}
                  className={`min-h-[42px] rounded-xl border text-xs font-medium transition-colors whitespace-nowrap ${
                    filter === preset.id
                      ? 'border-[#E8D5B7] bg-[#E8D5B7] text-[#0C0C0B]'
                      : 'border-[#FAF6EE]/14 bg-[#0C0C0B] text-[#FAF6EE]/78 hover:border-[#FAF6EE]/32'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Paper Themes */}
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-[#FAF6EE]/82">Strip paper</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {STRIP_THEMES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  aria-pressed={theme === t.id}
                  className={`flex min-h-[44px] items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors ${
                    theme === t.id
                      ? 'border-[#E8D5B7] bg-[#FAF6EE]/8 text-[#FAF6EE]'
                      : 'border-[#FAF6EE]/12 bg-[#0C0C0B] text-[#FAF6EE]/70 hover:border-[#FAF6EE]/30'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-3.5 rounded-full border border-white/25"
                    style={{ backgroundColor: t.swatch }}
                  />
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* 35mm Sprockets Toggle */}
          <div className="flex items-center justify-between border-y border-[#FAF6EE]/10 py-4">
            <div>
              <p className="text-xs font-medium text-[#FAF6EE]/88">
                35mm film sprocket holes
              </p>
              <p className="mt-0.5 text-[11px] text-[#FAF6EE]/50">
                Off uses the classic torn-edge photo strip paper.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={sprockets}
              onClick={() => setSprockets((v) => !v)}
              className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                sprockets ? 'bg-[#E8D5B7]' : 'bg-[#FAF6EE]/18'
              }`}
            >
              <span
                className={`block h-5 w-5 translate-y-0 rounded-full bg-[#0C0C0B] transition-transform ${
                  sprockets ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Cute Couple Names & Cities (shown live on the strip footer with heart & sparkles) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium text-[#FAF6EE]/82">
                Strip names <span className="ml-1 text-[#E8A598]" aria-hidden="true">♥</span>
              </p>
              <span className="font-mono text-[11px] text-[#FAF6EE]/45">
                Live on strip
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="nameA" className="text-xs font-medium text-[#FAF6EE]/70">
                  Left name
                </label>
                <input
                  id="nameA"
                  type="text"
                  maxLength={28}
                  value={nameA}
                  onChange={(e) => setNameA(e.target.value)}
                  placeholder="e.g., Maya"
                  className="h-11 w-full rounded-xl border border-[#FAF6EE]/14 bg-[#0C0C0B] px-3.5 text-sm text-[#FAF6EE] placeholder:text-[#FAF6EE]/35 focus:border-[#E8D5B7]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="nameB" className="text-xs font-medium text-[#FAF6EE]/70">
                  Right name
                </label>
                <input
                  id="nameB"
                  type="text"
                  maxLength={28}
                  value={nameB}
                  onChange={(e) => setNameB(e.target.value)}
                  placeholder="e.g., Karim"
                  className="h-11 w-full rounded-xl border border-[#FAF6EE]/14 bg-[#0C0C0B] px-3.5 text-sm text-[#FAF6EE] placeholder:text-[#FAF6EE]/35 focus:border-[#E8D5B7]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="cityA" className="text-xs font-medium text-[#FAF6EE]/70">
                  Left city (optional)
                </label>
                <input
                  id="cityA"
                  type="text"
                  maxLength={28}
                  value={cityA}
                  onChange={(e) => setCityA(e.target.value)}
                  placeholder="e.g., Cairo"
                  className="h-11 w-full rounded-xl border border-[#FAF6EE]/14 bg-[#0C0C0B] px-3.5 text-sm text-[#FAF6EE] placeholder:text-[#FAF6EE]/35 focus:border-[#E8D5B7]"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="cityB" className="text-xs font-medium text-[#FAF6EE]/70">
                  Right city (optional)
                </label>
                <input
                  id="cityB"
                  type="text"
                  maxLength={28}
                  value={cityB}
                  onChange={(e) => setCityB(e.target.value)}
                  placeholder="e.g., Paris"
                  className="h-11 w-full rounded-xl border border-[#FAF6EE]/14 bg-[#0C0C0B] px-3.5 text-sm text-[#FAF6EE] placeholder:text-[#FAF6EE]/35 focus:border-[#E8D5B7]"
                />
              </div>
            </div>
          </div>

          {/* Primary Download Video (with song) + PNG Photo & Share actions */}
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={makingVideo || rendering || saving}
              onClick={() => void handleMakeVideo()}
              className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-[#FAF6EE] px-5 py-3 text-sm font-semibold text-[#0C0C0B] transition-colors hover:bg-[#E8D5B7] disabled:opacity-60"
            >
              {makingVideo ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>
                    {videoStage || 'Creating video…'} {videoProgress}%
                  </span>
                </>
              ) : (
                <>
                  <Film className="h-4 w-4" aria-hidden="true" />
                  <span>Download Video with Song</span>
                </>
              )}
            </button>

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <button
                type="button"
                disabled={saving || rendering || makingVideo}
                onClick={() => void handleDownloadPhoto()}
                className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl border border-[#FAF6EE]/20 bg-[#0C0C0B] px-5 py-2.5 text-xs font-medium text-[#FAF6EE] transition-colors hover:border-[#E8D5B7] hover:text-[#E8D5B7] disabled:opacity-50"
              >
                {saving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : sharedFeedback === 'Downloaded' ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Photo Saved
                  </>
                ) : (
                  <>
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download Photo (PNG)
                  </>
                )}
              </button>

              {typeof navigator !== 'undefined' && 'share' in navigator && (
                <button
                  type="button"
                  disabled={saving || rendering || makingVideo}
                  onClick={() => void handleShareStrip()}
                  className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#FAF6EE]/20 bg-[#0C0C0B] px-5 py-2.5 text-xs font-medium text-[#FAF6EE] transition-colors hover:border-[#E8D5B7] hover:text-[#E8D5B7] disabled:opacity-50 sm:w-auto"
                >
                  {sharedFeedback === 'Shared' ? (
                    <>
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Shared
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                      Share PNG
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Delete immediately */}
          <div className="border-t border-[#FAF6EE]/10 pt-4">
            {confirmDelete ? (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#E8A598]">
                  Delete all photos and audio for this link now?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="min-h-[36px] rounded-lg border border-[#FAF6EE]/16 px-3 text-xs text-[#FAF6EE]/78 hover:text-[#FAF6EE]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => void handleDeleteBooth()}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#B84232] px-3 text-xs font-semibold text-[#FAF6EE] hover:bg-[#9c372a]"
                  >
                    {deleting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    Delete now
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 text-xs text-[#FAF6EE]/48 transition-colors hover:text-[#E8A598]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete photos from server immediately
              </button>
            )}
          </div>
        </div>
      </div>

      {generatedVideo && (
        <VideoExportModal
          video={generatedVideo}
          songTitle={booth.song.title}
          fileNameBase={`close-apart-${booth.id}`}
          onClose={() => {
            URL.revokeObjectURL(generatedVideo.url);
            setGeneratedVideo(null);
          }}
        />
      )}
    </div>
  );
}
