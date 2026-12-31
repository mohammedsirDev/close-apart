import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  Share2,
  Trash2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { BoothSessionView } from './components/BoothSessionView';
import { CameraBooth } from './components/CameraBooth';
import { InAppGuard } from './components/InAppGuard';
import { SongPicker } from './components/SongPicker';
import { POSE_EXAMPLE_IMAGES, POSE_PROMPTS } from './lib/poses';
import type { CapturedFrame, SelectedSong } from './types';

type CreatorStep = 'home' | 'song' | 'shoot' | 'share';

function getBoothIdFromPath(pathname: string): string | null {
  const match = /^\/s\/([A-Za-z0-9_-]{11})\/?$/.exec(pathname);
  return match ? match[1] : null;
}

export default function App() {
  const [boothId, setBoothId] = useState<string | null>(() =>
    typeof window !== 'undefined' ? getBoothIdFromPath(window.location.pathname) : null
  );

  // Person A flow state
  const [step, setStep] = useState<CreatorStep>('home');
  const [selectedSong, setSelectedSong] = useState<SelectedSong | null>(null);
  const [framesA, setFramesA] = useState<(CapturedFrame | null)[]>([
    null,
    null,
    null,
    null,
  ]);
  const [nameA, setNameA] = useState('');
  const [cityA, setCityA] = useState('');

  // Upload & share state
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [storageMode, setStorageMode] = useState<'r2' | 'blob' | 'local' | null>(null);
  const [storageEphemeral, setStorageEphemeral] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [partnerPhotoUrls, setPartnerPhotoUrls] = useState<[string, string, string, string] | null>(null);
  const [checkingPartner, setCheckingPartner] = useState(false);

  const checkPartnerStatus = async (id: string) => {
    setCheckingPartner(true);
    try {
      const res = await fetch(`/api/booth/${encodeURIComponent(id)}`);
      if (!res.ok) return;
      const data = (await res.json()) as { photoUrlsB?: [string, string, string, string] | null };
      if (data.photoUrlsB && data.photoUrlsB.length === 4) {
        setPartnerPhotoUrls(data.photoUrlsB);
      }
    } catch {
      // Quiet retry on next poll
    } finally {
      setCheckingPartner(false);
    }
  };

  useEffect(() => {
    if (boothId || step !== 'share' || !createdId || partnerPhotoUrls) return;
    let active = true;
    const poll = async () => {
      if (!active || document.visibilityState === 'hidden') return;
      await checkPartnerStatus(createdId);
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [boothId, step, createdId, partnerPhotoUrls]);

  useEffect(() => {
    const onPopState = () => {
      setBoothId(getBoothIdFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (path: string) => {
    window.history.pushState({}, '', path);
    const id = getBoothIdFromPath(path);
    setBoothId(id);
    if (!id) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const resetCreator = () => {
    framesA.forEach((f) => {
      if (f) URL.revokeObjectURL(f.url);
    });
    if (selectedSong?.audioObjectUrl) {
      URL.revokeObjectURL(selectedSong.audioObjectUrl);
    }
    setFramesA([null, null, null, null]);
    setSelectedSong(null);
    setNameA('');
    setCityA('');
    setCreatedId(null);
    setPartnerPhotoUrls(null);
    setUploadError(null);
    setConfirmDelete(false);
    setStep('song');
    navigate('/');
  };

  const shareUrl =
    createdId && typeof window !== 'undefined'
      ? `${window.location.origin}/s/${createdId}`
      : '';

  const handlePublishBooth = async () => {
    if (!selectedSong || framesA.some((f) => !f)) return;
    setUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      for (let i = 0; i < 4; i++) {
        formData.append(`a${i + 1}`, framesA[i]!.blob, `a${i + 1}.webp`);
      }
      if (selectedSong.source === 'custom' && selectedSong.audioBlob) {
        formData.append('sound', selectedSong.audioBlob, 'sound.wav');
      }

      formData.append(
        'meta',
        JSON.stringify({
          nameA: nameA.trim() || 'First half',
          cityA: cityA.trim() || 'Somewhere',
          song: {
            source: selectedSong.source,
            deezerId: selectedSong.deezerId,
            itunesId: selectedSong.itunesId,
            title: selectedSong.title,
            artist: selectedSong.artist,
            coverUrl: selectedSong.coverUrl,
            bpm: selectedSong.bpm,
            durationSec: selectedSong.durationSec,
            startSec: selectedSong.startSec ?? 0,
            beats: selectedSong.beats,
          },
        })
      );

      const res = await fetch('/api/booth', {
        method: 'POST',
        body: formData,
      });
      const data = (await res.json()) as {
        id?: string;
        storageMode?: 'r2' | 'blob' | 'local';
        ephemeral?: boolean;
        error?: string;
      };
      if (!res.ok || !data.id) {
        setUploadError(data.error || 'Could not create your shareable link.');
        return;
      }
      setCreatedId(data.id);
      setPartnerPhotoUrls(null);
      setStorageMode(data.storageMode || null);
      setStorageEphemeral(Boolean(data.ephemeral));
      setStep('share');
    } catch {
      setUploadError('Check your connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setUploadError('Copy the link from the box below manually.');
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl || !navigator.share) return;
    try {
      await navigator.share({
        title: 'close apart — finish our photo strip',
        text: `${nameA || 'I'} shot the left half${cityA ? ` from ${cityA}` : ''}. Shoot the right half to our song.`,
        url: shareUrl,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleDeleteCreated = async () => {
    if (!createdId) return;
    setDeleting(true);
    try {
      await fetch(`/api/booth/${encodeURIComponent(createdId)}`, {
        method: 'DELETE',
      });
      setCreatedId(null);
      setConfirmDelete(false);
      setUploadError('Session wiped immediately from storage.');
    } catch {
      setUploadError('Could not delete session right now.');
    } finally {
      setDeleting(false);
    }
  };

  const activeSongAudioUrl = selectedSong
    ? selectedSong.source === 'custom'
      ? selectedSong.audioObjectUrl || null
      : selectedSong.previewUrl || null
    : null;

  return (
    <div className="relative min-h-dvh bg-[#0C0C0B] text-[#FAF6EE]">
      {/* Subtle analog film grain overlay */}
      <div className="film-grain-overlay" aria-hidden="true" />

      {/* Clean 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#FAF6EE]/8 bg-[#0C0C0B]/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-8 px-4 sm:h-16 sm:px-6">
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setStep('home');
              navigate('/');
            }}
            className="font-serif text-2xl italic tracking-tight text-[#FAF6EE] whitespace-nowrap shrink-0"
          >
            close apart
          </a>

          <nav className="hidden items-center gap-7 text-sm text-[#FAF6EE]/68 md:flex">
            <button
              type="button"
              onClick={() => {
                setStep('home');
                navigate('/');
                window.setTimeout(() => {
                  document.getElementById('how-it-works')?.scrollIntoView({ behavior: 'smooth' });
                }, 60);
              }}
              className="transition-colors hover:text-[#FAF6EE] whitespace-nowrap shrink-0"
            >
              How it works
            </button>
            <button
              type="button"
              onClick={() => {
                setStep('song');
                navigate('/');
              }}
              className="transition-colors hover:text-[#FAF6EE] whitespace-nowrap shrink-0"
            >
              Song picker
            </button>
            <button
              type="button"
              onClick={() => {
                if (selectedSong) {
                  setStep('shoot');
                } else {
                  setStep('song');
                }
                navigate('/');
              }}
              className="transition-colors hover:text-[#FAF6EE] whitespace-nowrap shrink-0"
            >
              Booth
            </button>
          </nav>

          <button
            type="button"
            onClick={resetCreator}
            className="inline-flex min-h-[38px] items-center rounded-lg bg-[#FAF6EE] px-4 py-1.5 text-xs font-semibold text-[#0C0C0B] transition-colors hover:bg-[#E8D5B7] whitespace-nowrap shrink-0"
          >
            New strip
          </button>
        </div>
      </header>

      {/* In-App Browser Guard for Instagram / Facebook / TikTok / Snapchat */}
      <InAppGuard />

      <main className="mx-auto max-w-6xl px-4 py-8 pb-safe sm:px-6 sm:py-12">
        {boothId ? (
          <BoothSessionView
            boothId={boothId}
            onGoHome={() => {
              setStep('home');
              navigate('/');
            }}
          />
        ) : step === 'home' ? (
          <div className="space-y-16 sm:space-y-24">
            {/* Split Editorial Darkroom Hero */}
            <section className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="space-y-6 lg:col-span-6">
                <p className="font-mono text-xs text-[#E8D5B7]">
                  4 poses · 1 song · 2 cities
                </p>

                <h1 className="text-balance font-serif text-[clamp(3.1rem,6vw,5.25rem)] italic leading-[0.98] tracking-tight text-[#FAF6EE]">
                  Two rooms, one strip.
                </h1>

                <p className="max-w-lg text-[15px] leading-relaxed text-[#FAF6EE]/70 sm:text-base">
                  Pick one song and where it starts — we split it evenly across four synced poses. Shoot on a big live camera with natural hand-sized guides, then send the link so your person finishes the classic strip.
                </p>

                <div className="flex flex-wrap items-center gap-4 pt-2">
                  <button
                    type="button"
                    onClick={() => setStep('song')}
                    className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#FAF6EE] px-7 py-3 text-sm font-semibold text-[#0C0C0B] transition-colors hover:bg-[#E8D5B7] whitespace-nowrap shrink-0 sm:w-auto"
                  >
                    Start a photo booth
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </button>

                  <a
                    href="#how-it-works"
                    className="inline-flex min-h-[52px] items-center px-2 text-sm text-[#FAF6EE]/72 underline decoration-[#FAF6EE]/25 underline-offset-4 transition-colors hover:text-[#FAF6EE] hover:decoration-[#E8D5B7] whitespace-nowrap shrink-0"
                  >
                    See how it works
                  </a>
                </div>

                <p className="pt-2 text-xs text-[#FAF6EE]/48">
                  No account required · No database · Delete your link anytime
                </p>
              </div>

              {/* Right visual anchor: Torn-edge B&W 4-pose example strip */}
              <div className="lg:col-span-6">
                <div className="relative mx-auto max-w-[330px] p-3.5 sm:p-4">
                  <svg className="absolute h-0 w-0" aria-hidden="true">
                    <defs>
                      <filter id="hero-torn-edge" x="-4%" y="-2%" width="108%" height="104%">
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
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-0.5 rounded-[2px] bg-[#FAF8F4]"
                    style={{ filter: 'url(#hero-torn-edge) drop-shadow(0 22px 50px rgba(0,0,0,0.65))' }}
                  />

                  <div className="relative z-10 space-y-2">
                    {POSE_EXAMPLE_IMAGES.map((src, idx) => (
                      <div
                        key={src}
                        className="relative aspect-[16/9] w-full overflow-hidden bg-[#0E0E0D]"
                      >
                        <img
                          src={src}
                          alt={`Pose ${idx + 1}: ${POSE_PROMPTS[idx].label} example`}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ))}

                    <div className="flex items-end justify-between px-0.5 pt-2 text-[#171614]">
                      <p className="font-serif text-xl italic leading-none">
                        close apart
                      </p>
                      <p className="font-mono text-[10px] text-[#635C52]">
                        4 poses · 2 cities
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 4 Easy Pose Examples Gallery */}
            <section
              id="pose-examples"
              className="space-y-8 border-t border-[#FAF6EE]/10 pt-14"
            >
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div>
                  <p className="font-mono text-xs text-[#E8D5B7]">4 matching poses</p>
                  <h2 className="mt-1 font-serif text-3xl italic tracking-tight text-[#FAF6EE] sm:text-4xl">
                    How each pose looks together
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('song')}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl border border-[#FAF6EE]/18 px-4 text-xs font-medium text-[#FAF6EE] transition-colors hover:border-[#E8D5B7] hover:text-[#E8D5B7] whitespace-nowrap"
                >
                  Try these 4 poses
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
                {POSE_PROMPTS.map((pose, idx) => (
                  <article
                    key={pose.id}
                    className="group space-y-3"
                  >
                    <div className="relative overflow-hidden rounded-sm bg-[#FAF8F4] p-2 shadow-[0_14px_32px_rgba(0,0,0,0.45)]">
                      <div className="aspect-[16/9] w-full overflow-hidden bg-[#0E0E0D]">
                        <img
                          src={POSE_EXAMPLE_IMAGES[idx]}
                          alt={`${pose.label} example across two cities`}
                          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                        />
                      </div>
                    </div>

                    <div className="space-y-1 px-0.5">
                      <p className="text-sm font-medium text-[#FAF6EE]">
                        <span className="mr-1.5 font-mono text-xs text-[#E8D5B7]">0{idx + 1}</span>
                        {pose.label}
                      </p>
                      <p className="text-xs leading-relaxed text-[#FAF6EE]/60">
                        {pose.shortTip}
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            </section>

            {/* Quiet 3-step editorial breakdown */}
            <section
              id="how-it-works"
              className="grid grid-cols-1 gap-8 border-t border-[#FAF6EE]/10 pt-12 md:grid-cols-3"
            >
              <div className="space-y-2.5">
                <p className="font-mono text-xs text-[#E8D5B7]">01</p>
                <h2 className="font-serif text-2xl italic text-[#FAF6EE]">
                  One song, your moment
                </h2>
                <p className="text-sm leading-relaxed text-[#FAF6EE]/64">
                  Search any song or upload a saved clip, then drag the slider to pick the exact second it starts playing.
                </p>
              </div>

              <div className="space-y-2.5">
                <p className="font-mono text-xs text-[#E8D5B7]">02</p>
                <h2 className="font-serif text-2xl italic text-[#FAF6EE]">
                  Big camera &amp; easy guides
                </h2>
                <p className="text-sm leading-relaxed text-[#FAF6EE]/64">
                  Each pose shares the 30-second song evenly (or tap Snap now). Natural hand-sized guides and the ghost seam make matching effortless.
                </p>
              </div>

              <div className="space-y-2.5">
                <p className="font-mono text-xs text-[#E8D5B7]">03</p>
                <h2 className="font-serif text-2xl italic text-[#FAF6EE]">
                  Classic torn-edge strip
                </h2>
                <p className="text-sm leading-relaxed text-[#FAF6EE]/64">
                  Harmonize both halves in timeless black &amp; white film grain or pick paper styles, then save straight to your phone.
                </p>
              </div>
            </section>
          </div>
        ) : step === 'song' ? (
          <div className="animate-fade-up">
            <SongPicker
              selectedSong={selectedSong}
              onSelectSong={setSelectedSong}
              onContinue={() => setStep('shoot')}
            />
          </div>
        ) : step === 'shoot' && selectedSong ? (
          <div className="animate-fade-up">
            <CameraBooth
              role="A"
              songTitle={selectedSong.title}
              songArtist={selectedSong.artist}
              audioUrl={activeSongAudioUrl}
              startSec={selectedSong.startSec ?? 0}
              durationSec={selectedSong.durationSec}
              frames={framesA}
              onFramesChange={setFramesA}
              onBack={() => setStep('song')}
              onComplete={() => void handlePublishBooth()}
              submitting={uploading}
              submitError={uploadError}
              ctaLabel="Create Share Link"
            />
          </div>
        ) : (
          /* Step 3: Share Link (no signing required) */
          <div className="animate-fade-up relative mx-auto max-w-5xl rounded-3xl bg-[#F3EFE6] px-5 py-8 text-[#171614] shadow-[0_32px_90px_rgba(0,0,0,0.65)] sm:px-10 sm:py-12">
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

            <div className="grid grid-cols-1 items-center gap-10 md:grid-cols-12 md:gap-8">
              <div className="space-y-4 md:col-span-5 md:pr-4">
                <p className="text-xs tracking-wide text-[#171614]/65">close apart</p>

                <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="h-9 w-9 text-[#171614]">
                  <path d="M12 1.8l2.9 7.1 7.6.6-5.8 5 1.8 7.5L12 18l-6.5 4 1.8-7.5-5.8-5 7.6-.6L12 1.8z" />
                </svg>

                <h2 className="font-sans text-4xl font-extrabold uppercase leading-[0.94] tracking-[-0.03em] text-[#171614] sm:text-5xl">
                  {partnerPhotoUrls
                    ? 'STRIP READY!'
                    : createdId
                      ? 'LINK READY TO SEND'
                      : "THAT DIDN'T SEND"}
                </h2>

                <p className="max-w-xs text-sm leading-relaxed text-[#171614]/72">
                  {partnerPhotoUrls
                    ? 'Your partner finished their half! Open your completed strip to print and download both the photo and full video with song.'
                    : createdId
                      ? 'Send this link to your favorite person. When they open it, they hear the exact same part of your song and shoot the right half.'
                      : uploadError || 'Check your connection and try again.'}
                </p>
                {createdId ? (
                  <div className="space-y-4 pt-2">
                    {partnerPhotoUrls && (
                      <button
                        type="button"
                        onClick={() => navigate(`/s/${createdId}`)}
                        className="inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-sm bg-[#171614] px-5 text-xs font-bold uppercase tracking-wider text-[#FAF6EE] transition-colors hover:bg-[#33302B]"
                      >
                        Open Completed Strip &amp; Download
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}

                    <div className="flex flex-col gap-2">
                      <input
                        type="text"
                        readOnly
                        value={shareUrl}
                        onFocus={(e) => e.currentTarget.select()}
                        className="h-11 w-full rounded-sm border border-[#171614]/20 bg-white px-3 font-mono text-xs text-[#171614]"
                      />
                      <div className="flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => void handleCopyShareLink()}
                          className={`inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-sm px-4 text-xs font-bold uppercase tracking-wider transition-colors whitespace-nowrap ${
                            partnerPhotoUrls
                              ? 'border border-[#171614]/30 bg-white text-[#171614] hover:bg-[#FAF8F4]'
                              : 'bg-[#171614] text-[#FAF6EE] hover:bg-[#33302B]'
                          }`}
                        >
                          {copiedLink ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              Copy Link
                            </>
                          )}
                        </button>

                        {'share' in navigator && (
                          <button
                            type="button"
                            onClick={() => void handleNativeShare()}
                            className="inline-flex min-h-[42px] items-center justify-center gap-1.5 border-b-2 border-[#171614] px-1 text-xs font-bold uppercase tracking-wider text-[#171614] transition-opacity hover:opacity-70 whitespace-nowrap"
                          >
                            <Share2 className="h-3.5 w-3.5" aria-hidden="true" />
                            Share
                          </button>
                        )}
                      </div>
                      {!partnerPhotoUrls && (
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#171614]/60">
                          <span>
                            Your combined photo &amp; video unlock here automatically when your partner finishes.
                          </span>
                          <button
                            type="button"
                            disabled={checkingPartner}
                            onClick={() => void checkPartnerStatus(createdId)}
                            className="font-semibold underline underline-offset-2 hover:text-[#171614] disabled:opacity-50"
                          >
                            {checkingPartner ? 'Checking…' : 'Check now'}
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-xs font-medium text-[#171614]/65">
                      <button
                        type="button"
                        onClick={() => navigate(`/s/${createdId}`)}
                        className="inline-flex items-center gap-1 underline decoration-[#171614]/30 underline-offset-4 transition-colors hover:text-[#171614]"
                      >
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        {partnerPhotoUrls ? 'Open shared strip' : 'Preview partner view'}
                      </button>

                      {confirmDelete ? (
                        <span className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => void handleDeleteCreated()}
                            className="font-bold text-[#9C2F21] underline underline-offset-2"
                          >
                            {deleting ? 'Deleting...' : 'Confirm delete'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(false)}
                            className="hover:text-[#171614]"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(true)}
                          className="inline-flex items-center gap-1 hover:text-[#9C2F21]"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          Delete
                        </button>
                      )}
                    </div>

                    {storageEphemeral ? (
                      <div className="rounded-sm border border-[#9C2F21]/35 bg-[#9C2F21]/8 px-3 py-2.5 text-xs leading-relaxed text-[#7A2217]">
                        <p className="font-semibold">Cloud storage isn&apos;t connected yet</p>
                        <p className="mt-1">
                          Vercel deletes temporary files between requests, so this link will say &ldquo;This link has faded&rdquo; when sent. In Vercel, open <strong>Storage → Create Database → Blob</strong> (free, no card needed) or connect Cloudflare R2, then redeploy.
                        </p>
                      </div>
                    ) : (
                      <p className="font-mono text-[11px] text-[#171614]/45">
                        Stored via{' '}
                        {storageMode === 'r2'
                          ? 'Cloudflare R2'
                          : storageMode === 'blob'
                            ? 'Vercel Blob'
                            : 'local .tmp-booths/'}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-5 pt-2">
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => void handlePublishBooth()}
                      className="inline-flex min-h-[42px] items-center gap-2 rounded-sm bg-[#171614] px-5 text-xs font-bold uppercase tracking-wider text-[#FAF6EE] disabled:opacity-50"
                    >
                      {uploading && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                      Try again
                    </button>
                    <button
                      type="button"
                      onClick={() => setStep('shoot')}
                      className="border-b-2 border-[#171614] pb-0.5 text-xs font-bold uppercase tracking-wider text-[#171614]"
                    >
                      Retake
                    </button>
                  </div>
                )}
              </div>

              {/* Right: Vertical torn-edge 4-row strip showing left half + waiting right half */}
              <div className="flex justify-center md:col-span-7">
                <div className="relative w-full max-w-[380px] p-4 sm:p-[18px]">
                  <div className="torn-paper-bg-light" aria-hidden="true" />
                  <div className="relative z-10 flex flex-col gap-3.5 sm:gap-4">
                    {framesA.map((frame, i) => (
                      <div
                        key={i}
                        className="relative grid aspect-[8/5] w-full grid-cols-2 overflow-hidden bg-[#0E0E0D]"
                      >
                        {frame ? (
                          <img
                            src={frame.url}
                            alt={`Your pose ${i + 1}`}
                            className="h-full w-full object-cover grayscale contrast-[1.16]"
                          />
                        ) : (
                          <div className="bg-[#0E0E0D]" />
                        )}
                        {partnerPhotoUrls?.[i] ? (
                          <img
                            src={partnerPhotoUrls[i]}
                            alt={`Partner pose ${i + 1}`}
                            className="h-full w-full object-cover grayscale contrast-[1.16]"
                          />
                        ) : (
                          <div className="flex items-center justify-center bg-[#0E0E0D]">
                            {i === 0 && (
                              <span className="font-mono text-[10px] uppercase tracking-wider text-[#FAF6EE]/30">
                                waiting
                              </span>
                            )}
                          </div>
                        )}
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/15"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <footer className="mt-12 border-t border-[#FAF6EE]/8 py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-[#FAF6EE]/44 sm:px-6">
          <span className="font-serif text-lg italic text-[#FAF6EE]/70">close apart</span>
          <span>4 poses · 1 song · 2 cities · Zero accounts · Zero database</span>
        </div>
      </footer>
    </div>
  );
}
