import {
  Check,
  Disc3,
  Film,
  Loader2,
  Music,
  Pause,
  Play,
  Search,
  Upload,
} from 'lucide-react';
import { type ChangeEvent, useEffect, useRef, useState } from 'react';
import { calculateBeatsFromBpm, extractAudioToWav, formatSeconds } from '../lib/audio';
import type { SelectedSong, SongTrack } from '../types';

interface SongPickerProps {
  selectedSong: SelectedSong | null;
  onSelectSong: (song: SelectedSong) => void;
  onContinue: () => void;
}

export function SongPicker({
  selectedSong,
  onSelectSong,
  onContinue,
}: SongPickerProps) {
  const [tab, setTab] = useState<'search' | 'upload'>('search');
  const [query, setQuery] = useState('');
  const [tracks, setTracks] = useState<SongTrack[]>([]);
  const [loadingTracks, setLoadingTracks] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectingId, setSelectingId] = useState<number | null>(null);

  const [extracting, setExtracting] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playbackTime, setPlaybackTime] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchItunesBrowserFallback = async (q: string): Promise<SongTrack[]> => {
    const term = q.trim() || 'cigarettes after sex indie love';
    const res = await fetch(
      `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&media=music&entity=song&limit=12`
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        artworkUrl100?: string;
        previewUrl?: string;
      }>;
    };
    return (data.results || [])
      .filter((t) => Boolean(t.trackId && t.previewUrl))
      .map((t) => ({
        id: Number(t.trackId),
        provider: 'itunes' as const,
        title: t.trackName || 'Untitled',
        artist: t.artistName || 'Unknown artist',
        album: t.collectionName || '',
        coverUrl: (t.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
        previewUrl: t.previewUrl || '',
        bpm: 108,
        duration: 30,
      }));
  };

  const fetchSongs = async (q: string) => {
    setLoadingTracks(true);
    setSearchError(null);
    try {
      const url = q.trim()
        ? `/api/songs?q=${encodeURIComponent(q.trim())}`
        : '/api/songs';
      const res = await fetch(url);
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        throw new Error('API unavailable');
      }
      const data = (await res.json()) as { tracks?: SongTrack[]; error?: string };
      if (data.tracks && data.tracks.length > 0) {
        setTracks(data.tracks);
        return;
      }
      // Try direct browser catalog if backend returned empty
      const fallback = await fetchItunesBrowserFallback(q);
      setTracks(fallback);
    } catch {
      try {
        const fallback = await fetchItunesBrowserFallback(q);
        if (fallback.length > 0) {
          setTracks(fallback);
          return;
        }
      } catch {
        // Show friendly upload fallback below
      }
      setSearchError(
        'Song catalog is unreachable. Try uploading an audio or video clip instead.'
      );
      setTracks([]);
    } finally {
      setLoadingTracks(false);
    }
  };

  useEffect(() => {
    void fetchSongs('');
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!query.trim()) return;
    const handle = window.setTimeout(() => {
      void fetchSongs(query);
    }, 340);
    return () => window.clearTimeout(handle);
  }, [query]);

  const stopAudio = () => {
    if (audioRef.current) audioRef.current.pause();
    setPlayingId(null);
  };

  const ensureAudio = (src: string) => {
    if (!audioRef.current) {
      const el = new Audio();
      el.preload = 'auto';
      el.addEventListener('timeupdate', () => setPlaybackTime(el.currentTime));
      el.addEventListener('ended', () => setPlayingId(null));
      audioRef.current = el;
    }
    if (audioRef.current.src !== src) {
      audioRef.current.src = src;
    }
    return audioRef.current;
  };

  const togglePreview = async (id: string, url: string, startAt = 0) => {
    if (!url) return;
    if (playingId === id && audioRef.current && !audioRef.current.paused) {
      stopAudio();
      return;
    }
    try {
      const el = ensureAudio(url);
      el.currentTime = startAt;
      setPlaybackTime(startAt);
      await el.play();
      setPlayingId(id);
    } catch {
      setSearchError('Audio playback was blocked. Tap again to listen.');
    }
  };

  const handleChooseTrack = async (track: SongTrack) => {
    setSelectingId(track.id);
    setSearchError(null);
    stopAudio();
    const provider = track.provider === 'itunes' ? 'itunes' : 'deezer';
    try {
      const res = await fetch(`/api/songs?id=${track.id}&provider=${provider}`);
      const data = (await res.json()) as { track?: SongTrack };
      const full = data.track || track;
      const fullProvider = full.provider === 'itunes' ? 'itunes' : provider;
      const bpm = full.bpm && full.bpm > 45 ? full.bpm : 108;
      const durationSec = 30;
      const beats = calculateBeatsFromBpm(bpm, durationSec);

      onSelectSong({
        source: fullProvider,
        deezerId: fullProvider === 'deezer' ? full.id : undefined,
        itunesId: fullProvider === 'itunes' ? full.id : undefined,
        title: full.title,
        artist: full.artist,
        coverUrl: full.coverUrl,
        previewUrl: full.previewUrl,
        bpm,
        durationSec,
        startSec: 0,
        beats,
      });
    } catch {
      const beats = calculateBeatsFromBpm(track.bpm || 108, 30);
      onSelectSong({
        source: provider,
        deezerId: provider === 'deezer' ? track.id : undefined,
        itunesId: provider === 'itunes' ? track.id : undefined,
        title: track.title,
        artist: track.artist,
        coverUrl: track.coverUrl,
        previewUrl: track.previewUrl,
        bpm: track.bpm || 108,
        durationSec: 30,
        startSec: 0,
        beats,
      });
    } finally {
      setSelectingId(null);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    stopAudio();
    setUploadError(null);
    setExtracting(true);
    try {
      const extracted = await extractAudioToWav(file, 18);
      const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      onSelectSong({
        source: 'custom',
        title: cleanName.slice(0, 60) || 'Custom clip',
        artist: file.type.startsWith('video/') ? 'Video soundtrack' : 'Uploaded audio',
        bpm: extracted.estimatedBpm,
        audioBlob: extracted.wavBlob,
        audioObjectUrl: extracted.objectUrl,
        durationSec: extracted.durationSec,
        startSec: 0,
        beats: extracted.beats,
      });
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Could not extract audio from that file.'
      );
    } finally {
      setExtracting(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const activeAudioUrl = selectedSong
    ? selectedSong.source === 'custom'
      ? selectedSong.audioObjectUrl || ''
      : selectedSong.previewUrl || ''
    : '';

  const totalDuration = selectedSong ? Math.max(10, Math.round(selectedSong.durationSec)) : 30;
  // Leave at least 10s so each of the 4 poses always gets >= 2.5s
  const maxStartSec = Math.max(0, totalDuration - 10);
  const startSec = selectedSong
    ? Math.max(0, Math.min(maxStartSec, selectedSong.startSec ?? 0))
    : 0;
  const remainingSec = Math.max(10, totalDuration - startSec);
  const perPoseSec = Number((remainingSec / 4).toFixed(1));

  const buildSplitBeats = (start: number, total: number): [number, number, number, number] => {
    const seg = Math.max(2.5, (total - start) / 4);
    return [
      Number((start + seg).toFixed(2)),
      Number((start + seg * 2).toFixed(2)),
      Number((start + seg * 3).toFixed(2)),
      Number(Math.min(total, start + seg * 4).toFixed(2)),
    ];
  };

  const updateStartSec = (nextStart: number, previewNow = false) => {
    if (!selectedSong) return;
    const clamped = Number(Math.max(0, Math.min(maxStartSec, nextStart)).toFixed(1));
    onSelectSong({
      ...selectedSong,
      startSec: clamped,
      beats: buildSplitBeats(clamped, totalDuration),
    });
    if (previewNow && activeAudioUrl) {
      try {
        const el = ensureAudio(activeAudioUrl);
        el.currentTime = clamped;
        setPlaybackTime(clamped);
        void el
          .play()
          .then(() => setPlayingId('selected-clip'))
          .catch(() => {});
      } catch {
        // Ignore seek errors before audio metadata finishes loading
      }
    }
  };

  const startPercent = totalDuration > 0 ? (startSec / totalDuration) * 100 : 0;
  const activeSpanPercent = Math.max(0, 100 - startPercent);
  const playheadPercent =
    playingId === 'selected-clip' && totalDuration > 0
      ? Math.min(100, (playbackTime / totalDuration) * 100)
      : startPercent;

  return (
    <div className="space-y-6 pb-24 lg:space-y-8 lg:pb-0">
      {/* Section Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="font-mono text-xs text-[#E8D5B7]">Step 1 of 2</p>
          <h2 className="mt-1 font-serif text-3xl italic tracking-tight text-[#FAF6EE] sm:text-4xl">
            Pick one song &amp; where it starts
          </h2>
          <p className="mt-1.5 text-sm text-[#FAF6EE]/68">
            Choose your favorite part of the track — both halves play the exact same moment.
          </p>
        </div>

        {/* Search vs Upload tabs */}
        <div
          role="tablist"
          aria-label="Song source"
          className="inline-flex w-full items-center gap-1 rounded-xl border border-[#FAF6EE]/10 bg-[#141412] p-1 sm:w-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'search'}
            onClick={() => setTab('search')}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:flex-none ${
              tab === 'search'
                ? 'bg-[#FAF6EE] text-[#0C0C0B]'
                : 'text-[#FAF6EE]/70 hover:text-[#FAF6EE]'
            }`}
          >
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            Search song
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'upload'}
            onClick={() => setTab('upload')}
            className={`inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap sm:flex-none ${
              tab === 'upload'
                ? 'bg-[#FAF6EE] text-[#0C0C0B]'
                : 'text-[#FAF6EE]/70 hover:text-[#FAF6EE]'
            }`}
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Upload clip
          </button>
        </div>
      </div>

      {/* Main 2-column split (mobile-first: song selector panel stays handy) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start lg:gap-8">
        <div className="lg:col-span-7">
          {tab === 'search' ? (
            <div className="space-y-4">
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#FAF6EE]/45"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search song or artist..."
                  className="h-12 w-full rounded-xl border border-[#FAF6EE]/14 bg-[#141412] pl-11 pr-4 text-[15px] text-[#FAF6EE] placeholder:text-[#FAF6EE]/40 focus:border-[#E8D5B7]"
                />
              </div>

              {searchError && <p className="text-xs text-[#E8A598]">{searchError}</p>}

              <div className="divide-y divide-[#FAF6EE]/8 border-y border-[#FAF6EE]/10">
                {loadingTracks ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-sm text-[#FAF6EE]/60">
                    <Loader2 className="h-4 w-4 animate-spin text-[#E8D5B7]" aria-hidden="true" />
                    Searching catalog...
                  </div>
                ) : tracks.length === 0 ? (
                  <div className="py-12 text-center text-sm text-[#FAF6EE]/55">
                    No playable previews found. Try another search or upload your own clip.
                  </div>
                ) : (
                  tracks.map((track) => {
                    const trackProvider = track.provider === 'itunes' ? 'itunes' : 'deezer';
                    const isSelected =
                      (trackProvider === 'deezer' &&
                        selectedSong?.source === 'deezer' &&
                        selectedSong.deezerId === track.id) ||
                      (trackProvider === 'itunes' &&
                        selectedSong?.source === 'itunes' &&
                        selectedSong.itunesId === track.id);
                    const isPreviewing = playingId === `track-${trackProvider}-${track.id}`;

                    return (
                      <div
                        key={`${trackProvider}-${track.id}`}
                        className={`flex items-center gap-3 px-2 py-3 transition-colors ${
                          isSelected ? 'bg-[#E8D5B7]/10' : 'hover:bg-[#FAF6EE]/[0.03]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            void togglePreview(
                              `track-${trackProvider}-${track.id}`,
                              track.previewUrl
                            )
                          }
                          aria-label={isPreviewing ? `Pause ${track.title}` : `Preview ${track.title}`}
                          className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-[#1C1B19]"
                        >
                          {track.coverUrl ? (
                            <img
                              src={track.coverUrl}
                              alt={`${track.title} album cover`}
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <Music className="m-auto h-5 w-5 text-[#FAF6EE]/40" aria-hidden="true" />
                          )}
                          <span className="absolute inset-0 flex items-center justify-center bg-black/40 text-[#FAF6EE]">
                            {isPreviewing ? (
                              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                            ) : (
                              <Play className="h-4 w-4 translate-x-0.5 fill-current" aria-hidden="true" />
                            )}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleChooseTrack(track)}
                          className="min-w-0 flex-1 py-1 text-left"
                        >
                          <p className="truncate text-sm font-medium text-[#FAF6EE]">
                            {track.title}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-[#FAF6EE]/58">
                            {track.artist}
                            <span className="mx-1.5" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">30s preview</span>
                          </p>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleChooseTrack(track)}
                          disabled={selectingId === track.id}
                          className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg px-4 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            isSelected
                              ? 'bg-[#E8D5B7] text-[#0C0C0B]'
                              : 'border border-[#FAF6EE]/16 text-[#FAF6EE]/85 hover:border-[#E8D5B7] hover:text-[#FAF6EE]'
                          }`}
                        >
                          {selectingId === track.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          ) : isSelected ? (
                            <>
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Picked
                            </>
                          ) : (
                            'Pick'
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div
                onClick={() => !extracting && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className="flex min-h-[240px] cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-[#FAF6EE]/20 bg-[#141412] px-6 py-10 text-center transition-colors hover:border-[#E8D5B7]/60"
              >
                {extracting ? (
                  <div className="flex flex-col items-center gap-3">
                    <Loader2 className="h-7 w-7 animate-spin text-[#E8D5B7]" aria-hidden="true" />
                    <p className="text-sm font-medium text-[#FAF6EE]">
                      Extracting audio in your browser...
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-3 text-[#E8D5B7]">
                      <Disc3 className="h-6 w-6" aria-hidden="true" />
                      <Film className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <p className="mt-4 font-serif text-2xl italic text-[#FAF6EE]">
                      Drop an audio file or saved TikTok / Reel
                    </p>
                    <p className="mt-2 max-w-sm text-xs leading-relaxed text-[#FAF6EE]/60">
                      Accepts MP3, M4A, WAV, MP4, or MOV. Extracts up to 18 seconds cleanly on your device.
                    </p>
                    <span className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#FAF6EE] px-5 py-2.5 text-xs font-semibold text-[#0C0C0B] transition-colors hover:bg-[#E8D5B7]">
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      Choose Audio or Video
                    </span>
                  </>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="audio/*,video/*"
                  onChange={handleFileChange}
                  className="sr-only"
                />
              </div>

              {uploadError && <p className="text-xs text-[#E8A598]">{uploadError}</p>}
            </div>
          )}
        </div>

        {/* Right column: Selected Song + Choose exact part of song */}
        <aside className="rounded-2xl border border-[#FAF6EE]/12 bg-[#141412] p-5 sm:p-6 lg:col-span-5 lg:sticky lg:top-20">
          {!selectedSong ? (
            <div className="flex min-h-[210px] flex-col items-center justify-center text-center">
              <Music className="h-6 w-6 text-[#FAF6EE]/30" aria-hidden="true" />
              <p className="mt-3 font-serif text-2xl italic text-[#FAF6EE]/75">
                Pick a song first
              </p>
              <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-[#FAF6EE]/50">
                Once you pick a track, you can choose the exact second it starts playing.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Song header */}
              <div className="flex items-center gap-3.5">
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-[#1D1C19]">
                  {selectedSong.coverUrl ? (
                    <img
                      src={selectedSong.coverUrl}
                      alt={selectedSong.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[#E8D5B7]">
                      <Disc3 className="h-6 w-6" aria-hidden="true" />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-serif text-2xl italic leading-tight text-[#FAF6EE]">
                    {selectedSong.title}
                  </p>
                  <p className="mt-0.5 truncate text-xs text-[#FAF6EE]/60">
                    {selectedSong.artist}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void togglePreview('selected-clip', activeAudioUrl, startSec)
                  }
                  aria-label={playingId === 'selected-clip' ? 'Pause preview' : 'Play from start time'}
                  className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#E8D5B7]/45 text-[#FAF6EE] transition-colors hover:bg-[#E8D5B7] hover:text-[#0C0C0B]"
                >
                  {playingId === 'selected-clip' ? (
                    <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="h-4 w-4 translate-x-0.5 fill-current" aria-hidden="true" />
                  )}
                </button>
              </div>

              {/* Choose exact part of the song */}
              <div className="space-y-3 border-t border-[#FAF6EE]/10 pt-5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[#FAF6EE]/90">
                    Choose part of the song
                  </p>
                  <span className="font-mono text-xs tabular-nums text-[#E8D5B7]">
                    Starts at {formatSeconds(startSec)} / {formatSeconds(totalDuration)}
                  </span>
                </div>

                {/* Visual timeline track */}
                <div className="relative pt-2">
                  <div className="relative h-9 overflow-hidden rounded-lg bg-[#0C0C0B]">
                    {/* Subtle analog bar pattern */}
                    <div
                      aria-hidden="true"
                      className="flex h-full items-center justify-between gap-[2px] px-1.5 opacity-25"
                    >
                      {Array.from({ length: 36 }).map((_, idx) => {
                        const heightPct = 28 + Math.round(Math.abs(Math.sin(idx * 0.72 + 1.1)) * 58);
                        return (
                          <span
                            key={idx}
                            className="w-[3px] rounded-full bg-[#FAF6EE]"
                            style={{ height: `${heightPct}%` }}
                          />
                        );
                      })}
                    </div>

                    {/* Active region from chosen start second to end */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 bg-[#E8D5B7]/18"
                      style={{ left: `${startPercent}%`, right: 0 }}
                    />

                    {/* 4 equal pose dividers across the chosen song segment */}
                    {[1, 2, 3].map((stepIdx) => (
                      <div
                        key={stepIdx}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 w-px bg-[#FAF6EE]/35"
                        style={{ left: `${startPercent + (activeSpanPercent * stepIdx) / 4}%` }}
                      />
                    ))}

                    {/* Start handle marker */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 w-[2px] bg-[#E8D5B7]"
                      style={{ left: `${startPercent}%` }}
                    />

                    {/* Moving playhead while previewing */}
                    {playingId === 'selected-clip' && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 w-[2px] bg-[#FAF6EE]"
                        style={{ left: `${playheadPercent}%` }}
                      />
                    )}
                  </div>

                  {/* Touch-friendly native range slider layered over the bar */}
                  <input
                    type="range"
                    aria-label="Choose starting second of song"
                    min={0}
                    max={maxStartSec}
                    step={0.5}
                    value={startSec}
                    onChange={(e) => updateStartSec(Number(e.target.value), false)}
                    onMouseUp={(e) => updateStartSec(Number(e.currentTarget.value), true)}
                    onTouchEnd={(e) => updateStartSec(Number(e.currentTarget.value), true)}
                    className="mt-2 h-8 w-full cursor-pointer accent-[#E8D5B7]"
                  />
                </div>

                {/* Quick jump presets for one-tap mobile use */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => updateStartSec(0, true)}
                    className={`min-h-[40px] rounded-lg border text-xs font-medium transition-colors ${
                      startSec < 2
                        ? 'border-[#E8D5B7] bg-[#E8D5B7]/14 text-[#FAF6EE]'
                        : 'border-[#FAF6EE]/12 text-[#FAF6EE]/70 hover:border-[#FAF6EE]/28'
                    }`}
                  >
                    Full ({Number((totalDuration / 4).toFixed(1))}s each)
                  </button>
                  <button
                    type="button"
                    onClick={() => updateStartSec(Math.round(maxStartSec * 0.45), true)}
                    className={`min-h-[40px] rounded-lg border text-xs font-medium transition-colors ${
                      startSec >= 2 && startSec <= Math.round(maxStartSec * 0.72)
                        ? 'border-[#E8D5B7] bg-[#E8D5B7]/14 text-[#FAF6EE]'
                        : 'border-[#FAF6EE]/12 text-[#FAF6EE]/70 hover:border-[#FAF6EE]/28'
                    }`}
                  >
                    Middle
                  </button>
                  <button
                    type="button"
                    onClick={() => updateStartSec(maxStartSec, true)}
                    className={`min-h-[40px] rounded-lg border text-xs font-medium transition-colors ${
                      startSec > Math.round(maxStartSec * 0.72)
                        ? 'border-[#E8D5B7] bg-[#E8D5B7]/14 text-[#FAF6EE]'
                        : 'border-[#FAF6EE]/12 text-[#FAF6EE]/70 hover:border-[#FAF6EE]/28'
                    }`}
                  >
                    Last 10s
                  </button>
                </div>

                <p className="text-[11px] leading-relaxed text-[#FAF6EE]/55">
                  Splits the remaining <span className="font-mono tabular-nums text-[#FAF6EE]/80">{formatSeconds(remainingSec)}</span> evenly across all 4 poses:{' '}
                  <span className="font-mono tabular-nums text-[#E8D5B7]">{perPoseSec}s per pose</span>.
                </p>
              </div>

              {/* Desktop Continue button */}
              <button
                type="button"
                onClick={() => {
                  stopAudio();
                  onContinue();
                }}
                className="hidden min-h-[52px] w-full items-center justify-center rounded-xl bg-[#FAF6EE] px-5 py-3 text-sm font-semibold text-[#0C0C0B] transition-colors hover:bg-[#E8D5B7] lg:flex"
              >
                Open big camera · {perPoseSec}s per pose
              </button>
            </div>
          )}
        </aside>
      </div>

      {/* Thumb-friendly sticky bottom CTA on mobile once a song is picked */}
      {selectedSong && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#FAF6EE]/10 bg-[#0C0C0B]/95 px-4 pt-3 pb-safe backdrop-blur-md lg:hidden">
          <button
            type="button"
            onClick={() => {
              stopAudio();
              onContinue();
            }}
            className="flex min-h-[50px] w-full items-center justify-center rounded-xl bg-[#FAF6EE] px-5 text-sm font-semibold text-[#0C0C0B] active:scale-[0.99] transition-transform"
          >
            Open camera · {perPoseSec}s × 4 poses
          </button>
        </div>
      )}
    </div>
  );
}
