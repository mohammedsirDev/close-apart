import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import dns from 'node:dns';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  deleteBooth,
  generateBoothId,
  getBoothFile,
  getBoothFileUrl,
  getStorageMode,
  isEphemeralStorage,
  isValidBoothId,
  isValidFileName,
  putBoothFile,
} from './server/storage.ts';
import type { BoothMetadata, SongTrack, StoredSongMeta } from './src/types.ts';

// Prefer IPv4 first to avoid slow/hanging IPv6 handshakes on Linux when calling music APIs
dns.setDefaultResultOrder('ipv4first');

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

// Strict size caps matching client-side compression expectations
const MAX_IMAGE_BYTES = 1.5 * 1024 * 1024; // 1.5 MB per 484x605 WebP frame
const MAX_AUDIO_BYTES = 2.5 * 1024 * 1024; // 2.5 MB max (~18s mono 22050Hz WAV is ~800 KB)
const MAX_TOTAL_REQUEST_BYTES = 16 * 1024 * 1024;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AUDIO_BYTES,
    files: 9,
    fields: 12,
    fieldSize: 32 * 1024,
  },
});

function isValidWebpMagic(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  );
}

function isValidWavMagic(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  );
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

function sanitizeBeats(raw: unknown, durationSec: number): [number, number, number, number] {
  const maxT = Math.max(4, Math.min(30, Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 18));
  if (Array.isArray(raw) && raw.length === 4) {
    const nums = raw.map((v, idx) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return Math.min(maxT - 0.5, 2.5 + idx * 2.5);
      return Number(Math.max(0.5, Math.min(maxT - 0.25, n)).toFixed(2));
    });
    nums.sort((a, b) => a - b);
    return [nums[0], nums[1], nums[2], nums[3]];
  }
  return [2.4, 5.2, 8.0, 10.8];
}

interface DeezerTrackRaw {
  id: number;
  title?: string;
  title_short?: string;
  duration?: number;
  bpm?: number;
  preview?: string;
  artist?: { name?: string };
  album?: { title?: string; cover_medium?: string; cover_big?: string };
}

interface ItunesTrackRaw {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
}

function normalizeDeezerTrack(track: DeezerTrackRaw): SongTrack {
  return {
    id: Number(track.id),
    provider: 'deezer',
    title: track.title_short || track.title || 'Untitled',
    artist: track.artist?.name || 'Unknown artist',
    album: track.album?.title || '',
    coverUrl: track.album?.cover_big || track.album?.cover_medium || '',
    previewUrl: track.preview || '',
    bpm: Number.isFinite(track.bpm) && (track.bpm ?? 0) > 40 ? Math.round(track.bpm!) : 108,
    duration: Number.isFinite(track.duration) ? Number(track.duration) : 30,
  };
}

function normalizeItunesTrack(track: ItunesTrackRaw): SongTrack {
  const artwork = (track.artworkUrl100 || '').replace('100x100bb', '600x600bb');
  return {
    id: Number(track.trackId),
    provider: 'itunes',
    title: track.trackName || 'Untitled',
    artist: track.artistName || 'Unknown artist',
    album: track.collectionName || '',
    coverUrl: artwork,
    previewUrl: track.previewUrl || '',
    bpm: 108,
    duration: 30,
  };
}

function describeFetchError(err: unknown): string {
  if (err instanceof Error) {
    return `${err.name}: ${err.message}`;
  }
  return String(err);
}

const DEFAULT_SONGS_CACHE_MS = 5 * 60 * 1000;
let defaultSongsCache: { tracks: SongTrack[]; expiresAt: number } | null = null;

async function fetchDeezerTrackById(idStr: string): Promise<SongTrack | null> {
  if (!/^\d{1,16}$/.test(idStr)) {
    return null;
  }
  const url = `https://api.deezer.com/track/${encodeURIComponent(idStr)}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as DeezerTrackRaw & { error?: unknown };
  if (data.error || !data.id) return null;
  return normalizeDeezerTrack(data);
}

async function fetchItunesTrackById(idStr: string): Promise<SongTrack | null> {
  if (!/^\d{1,16}$/.test(idStr)) {
    return null;
  }
  const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(idStr)}&entity=song`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { results?: ItunesTrackRaw[] };
  const match = (data.results || []).find((t) => Boolean(t.trackId && t.previewUrl));
  return match ? normalizeItunesTrack(match) : null;
}

async function searchItunesTracks(query: string, limit: number): Promise<SongTrack[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { results?: ItunesTrackRaw[] };
  return (data.results || [])
    .filter((t) => Boolean(t.trackId && t.previewUrl))
    .map(normalizeItunesTrack);
}

export function createApiApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '128kb' }));

  // Keyless music API proxy (Deezer primary, iTunes Search fallback):
  // GET /api/songs?q=... or GET /api/songs?id=...&provider=deezer|itunes
  app.get('/api/songs', async (req: Request, res: Response) => {
    const idParam = typeof req.query.id === 'string' ? req.query.id.trim() : '';
    const qParam = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const providerParam = req.query.provider === 'itunes' ? 'itunes' : 'deezer';

    try {
      if (idParam) {
        if (!/^\d{1,16}$/.test(idParam)) {
          res.status(400).json({ error: 'Invalid track ID.' });
          return;
        }
        const track =
          providerParam === 'itunes'
            ? await fetchItunesTrackById(idParam)
            : await fetchDeezerTrackById(idParam).catch(() => null);
        if (!track) {
          res.status(404).json({ error: 'Track not found.' });
          return;
        }
        res.setHeader('Cache-Control', 'no-store');
        res.json({ track });
        return;
      }

      if (!qParam) {
        if (defaultSongsCache && defaultSongsCache.expiresAt > Date.now()) {
          res.setHeader('Cache-Control', 'public, max-age=300');
          res.json({ tracks: defaultSongsCache.tracks });
          return;
        }

        let tracks: SongTrack[] = [];
        try {
          const chartRes = await fetch('https://api.deezer.com/chart/0/tracks?limit=10', {
            headers: { Accept: 'application/json' },
            signal: AbortSignal.timeout(5000),
          });
          if (chartRes.ok) {
            const chartJson = (await chartRes.json()) as { data?: DeezerTrackRaw[] };
            tracks = (chartJson.data || [])
              .filter((t) => Boolean(t.preview))
              .map(normalizeDeezerTrack);
          }
        } catch (err) {
          console.warn(`[songs] Deezer chart unavailable (${describeFetchError(err)}), trying fallback catalog.`);
        }

        if (tracks.length === 0) {
          try {
            tracks = await searchItunesTracks('cigarettes after sex indie love', 10);
          } catch (err) {
            console.warn(`[songs] Fallback catalog unavailable (${describeFetchError(err)}).`);
          }
        }

        if (tracks.length > 0) {
          defaultSongsCache = {
            tracks,
            expiresAt: Date.now() + DEFAULT_SONGS_CACHE_MS,
          };
          res.setHeader('Cache-Control', 'public, max-age=300');
          res.json({ tracks });
          return;
        }

        res.status(502).json({
          tracks: [],
          error: 'Could not reach the song catalog right now. Upload an audio or video clip instead.',
        });
        return;
      }

      const safeQuery = qParam.slice(0, 120);
      let tracks: SongTrack[] = [];
      try {
        const searchUrl = `https://api.deezer.com/search?q=${encodeURIComponent(safeQuery)}&limit=12`;
        const upstream = await fetch(searchUrl, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
        });
        if (upstream.ok) {
          const payload = (await upstream.json()) as { data?: DeezerTrackRaw[] };
          tracks = (payload.data || [])
            .filter((t) => Boolean(t.preview))
            .map(normalizeDeezerTrack);
        }
      } catch (err) {
        console.warn(`[songs] Deezer search unavailable (${describeFetchError(err)}), trying fallback catalog.`);
      }

      if (tracks.length === 0) {
        try {
          tracks = await searchItunesTracks(safeQuery, 12);
        } catch (err) {
          console.warn(`[songs] Fallback search unavailable (${describeFetchError(err)}).`);
          res.status(502).json({
            error: 'Could not reach the song catalog right now. Try uploading an audio or video clip instead.',
          });
          return;
        }
      }

      res.setHeader('Cache-Control', 'public, max-age=120');
      res.json({ tracks });
    } catch (err) {
      console.warn(`[songs] Error loading catalog: ${describeFetchError(err)}`);
      res.status(502).json({ error: 'Could not reach the song catalog. Try uploading an audio or video clip instead.' });
    }
  });

  // Safe CORS-free proxy for mixing Deezer/iTunes 30s previews into exported videos
  const ALLOWED_AUDIO_SUFFIXES = ['.dzcdn.net', '.deezer.com', '.itunes.apple.com', '.mzstatic.com'];
  app.get('/api/audio-proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'Missing audio URL.' });
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'Invalid audio URL.' });
      return;
    }

    const host = parsed.hostname.toLowerCase();
    const isAllowed =
      parsed.protocol === 'https:' &&
      ALLOWED_AUDIO_SUFFIXES.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix));
    if (!isAllowed) {
      res.status(403).json({ error: 'Audio host not allowed.' });
      return;
    }

    try {
      const upstream = await fetch(parsed.toString(), {
        headers: { Accept: 'audio/*,*/*;q=0.8' },
        signal: AbortSignal.timeout(12000),
      });
      if (!upstream.ok) {
        res.status(upstream.status === 404 ? 404 : 502).json({ error: 'Audio preview unavailable.' });
        return;
      }

      const contentType = upstream.headers.get('content-type') || 'audio/mpeg';
      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > 10 * 1024 * 1024) {
        res.status(413).json({ error: 'Audio preview is too large.' });
        return;
      }

      const buf = Buffer.from(arrayBuf);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(buf.length));
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.end(buf);
    } catch (err) {
      console.warn(`[audio-proxy] Failed: ${describeFetchError(err)}`);
      res.status(502).json({ error: 'Could not fetch audio preview.' });
    }
  });

  // Create a new booth session: POST /api/booth
  app.post(
    '/api/booth',
    (req: Request, res: Response, next) => {
      const contentLen = Number(req.headers['content-length'] || 0);
      if (contentLen > MAX_TOTAL_REQUEST_BYTES) {
        res.status(413).json({ error: 'Upload exceeds the maximum allowed size.' });
        return;
      }
      upload.fields([
        { name: 'a1', maxCount: 1 },
        { name: 'a2', maxCount: 1 },
        { name: 'a3', maxCount: 1 },
        { name: 'a4', maxCount: 1 },
        { name: 'sound', maxCount: 1 },
        { name: 'sound1', maxCount: 1 },
        { name: 'sound2', maxCount: 1 },
        { name: 'sound3', maxCount: 1 },
        { name: 'sound4', maxCount: 1 },
      ])(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          res.status(413).json({ error: 'One of the uploaded files is too large.' });
          return;
        }
        if (err) {
          res.status(400).json({ error: 'Could not parse uploaded files.' });
          return;
        }
        next();
      });
    },
    async (req: Request, res: Response) => {
      try {
        const filesMap = (req.files || {}) as Record<string, Express.Multer.File[]>;
        const frameBuffers: Buffer[] = [];

        for (let i = 1; i <= 4; i++) {
          const f = filesMap[`a${i}`]?.[0];
          if (!f) {
            res.status(400).json({ error: `Missing photo frame ${i}.` });
            return;
          }
          if (f.size > MAX_IMAGE_BYTES) {
            res.status(413).json({ error: `Photo frame ${i} exceeds the 1.5 MB limit.` });
            return;
          }
          if (!isValidWebpMagic(f.buffer)) {
            res.status(400).json({ error: `Photo frame ${i} must be a valid WebP image.` });
            return;
          }
          frameBuffers.push(f.buffer);
        }

        const soundFile = filesMap['sound']?.[0];
        if (soundFile) {
          if (soundFile.size > MAX_AUDIO_BYTES) {
            res.status(413).json({ error: 'Audio clip exceeds the 2.5 MB limit.' });
            return;
          }
          if (!isValidWavMagic(soundFile.buffer)) {
            res.status(400).json({ error: 'Custom audio clip must be a valid WAV file.' });
            return;
          }
        }

        const poseSoundFiles: (Express.Multer.File | null)[] = [null, null, null, null];
        for (let i = 1; i <= 4; i++) {
          const pf = filesMap[`sound${i}`]?.[0];
          if (pf) {
            if (pf.size > MAX_AUDIO_BYTES) {
              res.status(413).json({ error: `Pose ${i} audio clip exceeds the 2.5 MB limit.` });
              return;
            }
            if (!isValidWavMagic(pf.buffer)) {
              res.status(400).json({ error: `Pose ${i} audio clip must be a valid WAV file.` });
              return;
            }
            poseSoundFiles[i - 1] = pf;
          }
        }

        let parsedMeta: Record<string, unknown> = {};
        if (typeof req.body?.meta === 'string') {
          try {
            parsedMeta = JSON.parse(req.body.meta) as Record<string, unknown>;
          } catch {
            res.status(400).json({ error: 'Invalid session metadata.' });
            return;
          }
        }

        const normalizeSongMeta = (
          rawObj: unknown,
          hasFile: boolean
        ): StoredSongMeta | null => {
          if (!rawObj || typeof rawObj !== 'object') return null;
          const r = rawObj as Record<string, unknown>;
          const src =
            r.source === 'custom' ? 'custom' : r.source === 'itunes' ? 'itunes' : 'deezer';
          const dzId =
            src === 'deezer' && Number.isInteger(Number(r.deezerId)) && Number(r.deezerId) > 0
              ? Number(r.deezerId)
              : undefined;
          const itId =
            src === 'itunes' && Number.isInteger(Number(r.itunesId)) && Number(r.itunesId) > 0
              ? Number(r.itunesId)
              : undefined;
          if (src === 'deezer' && !dzId) return null;
          if (src === 'itunes' && !itId) return null;
          const rc = typeof r.coverUrl === 'string' ? r.coverUrl.trim() : '';
          const cv = rc && /^https:\/\//i.test(rc) ? rc.slice(0, 400) : undefined;
          const dur = Math.max(4, Math.min(30, Number(r.durationSec) || (src === 'custom' ? 18 : 30)));
          const bpmVal = Math.max(50, Math.min(220, Math.round(Number(r.bpm) || 108)));
          const rawStart = Number(r.startSec);
          const maxStart = Math.max(0, dur - 4);
          const startSec = Number.isFinite(rawStart)
            ? Number(Math.max(0, Math.min(maxStart, rawStart)).toFixed(1))
            : 0;
          return {
            source: src,
            deezerId: dzId,
            itunesId: itId,
            title: sanitizeText(r.title, 80) || 'Untitled song',
            artist: sanitizeText(r.artist, 80) || 'Unknown artist',
            coverUrl: cv,
            bpm: bpmVal,
            durationSec: dur,
            startSec,
            beats: sanitizeBeats(r.beats, dur),
            hasAudioFile: hasFile,
          };
        };

        const nameA = sanitizeText(parsedMeta.nameA, 40) || 'First half';
        const cityA = sanitizeText(parsedMeta.cityA, 40) || 'Somewhere';

        const songMeta = normalizeSongMeta(parsedMeta.song, Boolean(soundFile));
        if (!songMeta) {
          res.status(400).json({ error: 'Missing valid song selection.' });
          return;
        }

        let poseSongsMeta: (StoredSongMeta | null)[] | undefined;
        let poseSoundsNames: (string | null)[] | undefined;
        if (Array.isArray(parsedMeta.poseSongs) && parsedMeta.poseSongs.length === 4) {
          poseSongsMeta = parsedMeta.poseSongs.map((item, idx) =>
            normalizeSongMeta(item, Boolean(poseSoundFiles[idx]))
          );
          poseSoundsNames = poseSoundFiles.map((f, idx) =>
            f ? `sound${idx + 1}.wav` : null
          );
        }

        const id = generateBoothId();
        const metadata: BoothMetadata = {
          id,
          createdAt: new Date().toISOString(),
          nameA,
          cityA,
          song: songMeta,
          ...(poseSongsMeta ? { poseSongs: poseSongsMeta } : {}),
          files: {
            a: ['a1.webp', 'a2.webp', 'a3.webp', 'a4.webp'],
            ...(soundFile ? { sound: 'sound.wav' } : {}),
            ...(poseSoundsNames ? { poseSounds: poseSoundsNames } : {}),
          },
        };

        const writes: Promise<void>[] = [
          putBoothFile(id, 'data.json', Buffer.from(JSON.stringify(metadata, null, 2)), 'application/json; charset=utf-8'),
          putBoothFile(id, 'a1.webp', frameBuffers[0], 'image/webp'),
          putBoothFile(id, 'a2.webp', frameBuffers[1], 'image/webp'),
          putBoothFile(id, 'a3.webp', frameBuffers[2], 'image/webp'),
          putBoothFile(id, 'a4.webp', frameBuffers[3], 'image/webp'),
        ];
        if (soundFile) {
          writes.push(putBoothFile(id, 'sound.wav', soundFile.buffer, 'audio/wav'));
        }
        poseSoundFiles.forEach((pf, idx) => {
          if (pf) {
            writes.push(putBoothFile(id, `sound${idx + 1}.wav`, pf.buffer, 'audio/wav'));
          }
        });
        await Promise.all(writes);

        res.status(201).json({
          id,
          sharePath: `/s/${id}`,
          storageMode: getStorageMode(),
          ephemeral: isEphemeralStorage(),
        });
      } catch (err) {
        console.error('Error creating booth:', err);
        res.status(500).json({ error: 'Could not save your photo booth session.' });
      }
    }
  );

  // Fetch booth session and refresh expiring Deezer preview URL: GET /api/booth/:id
  app.get('/api/booth/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '');
      if (!isValidBoothId(id)) {
        res.status(400).json({ error: 'Invalid booth link.' });
        return;
      }

      const dataFile = await getBoothFile(id, 'data.json');
      if (!dataFile) {
        res.status(404).json({
          error: isEphemeralStorage()
            ? 'Cloud storage is not connected on this server yet, so temporary links vanish after you send them. Connect Vercel Blob (free, no card needed) or Cloudflare R2 in Vercel and redeploy.'
            : 'This photo booth strip does not exist or has been deleted.',
        });
        return;
      }

      const meta = JSON.parse(dataFile.buffer.toString('utf-8')) as BoothMetadata;

      // Always refresh Deezer preview URLs on demand — never persist expiring URLs
      const resolveSongUrl = async (
        s: StoredSongMeta | null | undefined,
        localFileName?: string | null
      ): Promise<{ url: string | null; cover?: string }> => {
        if (!s) return { url: null };
        if (s.source === 'custom' && localFileName) {
          return { url: getBoothFileUrl(id, localFileName), cover: s.coverUrl };
        }
        if (s.source === 'deezer' && s.deezerId) {
          try {
            const fresh = await fetchDeezerTrackById(String(s.deezerId));
            if (fresh?.previewUrl) {
              return { url: fresh.previewUrl, cover: fresh.coverUrl || s.coverUrl };
            }
          } catch {
            // Fall through to iTunes search fallback
          }
        }
        if (s.source === 'itunes' && s.itunesId) {
          try {
            const fresh = await fetchItunesTrackById(String(s.itunesId));
            if (fresh?.previewUrl) {
              return { url: fresh.previewUrl, cover: fresh.coverUrl || s.coverUrl };
            }
          } catch {
            // Fall through to iTunes search fallback
          }
        }
        // Fallback: search iTunes by title + artist so shared links still play audio
        if (s.title && s.title !== 'Untitled song') {
          try {
            const query = `${s.title} ${s.artist && s.artist !== 'Unknown artist' ? s.artist : ''}`.trim();
            const matches = await searchItunesTracks(query, 3);
            const best = matches.find((t) => Boolean(t.previewUrl));
            if (best?.previewUrl) {
              return { url: best.previewUrl, cover: s.coverUrl || best.coverUrl };
            }
          } catch {
            // Browser will also attempt direct iTunes CORS fallback
          }
        }
        return { url: null, cover: s.coverUrl };
      };

      const mainAudio = await resolveSongUrl(meta.song, meta.files.sound);
      const audioUrl = mainAudio.url;
      const coverUrl = mainAudio.cover;

      const poseAudioUrls: (string | null)[] = await Promise.all(
        [0, 1, 2, 3].map(async (idx) => {
          const ps = meta.poseSongs?.[idx];
          if (!ps) return audioUrl;
          const pf = meta.files.poseSounds?.[idx];
          const resObj = await resolveSongUrl(ps, pf);
          return resObj.url || audioUrl;
        })
      );

      const photoUrls: [string, string, string, string] = [
        getBoothFileUrl(id, meta.files.a[0]),
        getBoothFileUrl(id, meta.files.a[1]),
        getBoothFileUrl(id, meta.files.a[2]),
        getBoothFileUrl(id, meta.files.a[3]),
      ];

      const photoUrlsB: [string, string, string, string] | null =
        meta.files.b && meta.files.b.length === 4
          ? [
              getBoothFileUrl(id, meta.files.b[0]),
              getBoothFileUrl(id, meta.files.b[1]),
              getBoothFileUrl(id, meta.files.b[2]),
              getBoothFileUrl(id, meta.files.b[3]),
            ]
          : null;

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ...meta,
        song: {
          ...meta.song,
          coverUrl,
        },
        photoUrls,
        photoUrlsB,
        audioUrl,
        poseAudioUrls,
        storageMode: getStorageMode(),
      });
    } catch (err) {
      console.error('Error loading booth:', err);
      res.status(500).json({ error: 'Could not load this photo booth session.' });
    }
  });

  // Save Person B's 4 photos so Person A (the sender) can also open & download the completed strip
  app.post(
    '/api/booth/:id/complete',
    (req: Request, res: Response, next) => {
      const contentLen = Number(req.headers['content-length'] || 0);
      if (contentLen > MAX_TOTAL_REQUEST_BYTES) {
        res.status(413).json({ error: 'Upload exceeds the maximum allowed size.' });
        return;
      }
      upload.fields([
        { name: 'b1', maxCount: 1 },
        { name: 'b2', maxCount: 1 },
        { name: 'b3', maxCount: 1 },
        { name: 'b4', maxCount: 1 },
      ])(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
          res.status(413).json({ error: 'One of the uploaded files is too large.' });
          return;
        }
        if (err) {
          res.status(400).json({ error: 'Could not parse uploaded files.' });
          return;
        }
        next();
      });
    },
    async (req: Request, res: Response) => {
      try {
        const id = String(req.params.id || '');
        if (!isValidBoothId(id)) {
          res.status(400).json({ error: 'Invalid booth link.' });
          return;
        }

        const dataFile = await getBoothFile(id, 'data.json');
        if (!dataFile) {
          res.status(404).json({ error: 'This photo booth session no longer exists.' });
          return;
        }

        const filesMap = (req.files || {}) as Record<string, Express.Multer.File[]>;
        const frameBuffers: Buffer[] = [];
        for (let i = 1; i <= 4; i++) {
          const f = filesMap[`b${i}`]?.[0];
          if (!f) {
            res.status(400).json({ error: `Missing partner photo frame ${i}.` });
            return;
          }
          if (f.size > MAX_IMAGE_BYTES) {
            res.status(413).json({ error: `Partner photo frame ${i} exceeds the 1.5 MB limit.` });
            return;
          }
          if (!isValidWebpMagic(f.buffer)) {
            res.status(400).json({ error: `Partner photo frame ${i} must be a valid WebP image.` });
            return;
          }
          frameBuffers.push(f.buffer);
        }

        let parsedMeta: Record<string, unknown> = {};
        if (typeof req.body?.meta === 'string') {
          try {
            parsedMeta = JSON.parse(req.body.meta) as Record<string, unknown>;
          } catch {
            res.status(400).json({ error: 'Invalid metadata.' });
            return;
          }
        }

        const meta = JSON.parse(dataFile.buffer.toString('utf-8')) as BoothMetadata;
        const nameB = sanitizeText(parsedMeta.nameB, 40) || meta.nameB || '';
        const cityB = sanitizeText(parsedMeta.cityB, 40) || meta.cityB || '';
        const completedAt = new Date().toISOString();

        const updatedMeta: BoothMetadata = {
          ...meta,
          completedAt,
          ...(nameB ? { nameB } : {}),
          ...(cityB ? { cityB } : {}),
          files: {
            ...meta.files,
            b: ['b1.webp', 'b2.webp', 'b3.webp', 'b4.webp'],
          },
        };

        await Promise.all([
          putBoothFile(id, 'b1.webp', frameBuffers[0], 'image/webp'),
          putBoothFile(id, 'b2.webp', frameBuffers[1], 'image/webp'),
          putBoothFile(id, 'b3.webp', frameBuffers[2], 'image/webp'),
          putBoothFile(id, 'b4.webp', frameBuffers[3], 'image/webp'),
          putBoothFile(
            id,
            'data.json',
            Buffer.from(JSON.stringify(updatedMeta, null, 2)),
            'application/json; charset=utf-8'
          ),
        ]);

        const photoUrlsB: [string, string, string, string] = [
          getBoothFileUrl(id, 'b1.webp'),
          getBoothFileUrl(id, 'b2.webp'),
          getBoothFileUrl(id, 'b3.webp'),
          getBoothFileUrl(id, 'b4.webp'),
        ];

        res.status(200).json({
          ok: true,
          completedAt,
          nameB: updatedMeta.nameB || '',
          cityB: updatedMeta.cityB || '',
          photoUrlsB,
        });
      } catch (err) {
        console.error('Error completing booth:', err);
        res.status(500).json({ error: 'Could not save your partner photos.' });
      }
    }
  );

  // Serve local dev files (and private R2 fallback) with Range support for iOS Safari audio
  app.get('/api/booth/:id/file/:name', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '');
      const name = String(req.params.name || '');

      if (!isValidBoothId(id) || !isValidFileName(name)) {
        res.status(400).json({ error: 'Invalid file request.' });
        return;
      }

      // Never expose raw data.json directly via the file proxy
      if (name === 'data.json') {
        res.status(403).json({ error: 'Forbidden.' });
        return;
      }

      const file = await getBoothFile(id, name);
      if (!file) {
        res.status(404).json({ error: 'File not found.' });
        return;
      }

      const { buffer, contentType } = file;
      const total = buffer.length;

      res.setHeader('Content-Type', contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('Accept-Ranges', 'bytes');

      const rangeHeader = req.headers.range;
      if (rangeHeader && name.endsWith('.wav')) {
        const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
        if (match) {
          const start = match[1] ? parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
          if (start >= 0 && start <= end && end < total) {
            res.status(206);
            res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
            res.setHeader('Content-Length', String(end - start + 1));
            res.end(buffer.subarray(start, end + 1));
            return;
          }
        }
      }

      res.setHeader('Content-Length', String(total));
      res.end(buffer);
    } catch (err) {
      console.error('Error serving booth file:', err);
      res.status(500).json({ error: 'Could not read file.' });
    }
  });

  // Delete booth immediately: DELETE /api/booth/:id
  app.delete('/api/booth/:id', async (req: Request, res: Response) => {
    try {
      const id = String(req.params.id || '');
      if (!isValidBoothId(id)) {
        res.status(400).json({ error: 'Invalid booth ID.' });
        return;
      }

      const deleted = await deleteBooth(id);
      if (!deleted) {
        res.status(404).json({ error: 'Booth session not found or already deleted.' });
        return;
      }

      res.json({ deleted: true });
    } catch (err) {
      console.error('Error deleting booth:', err);
      res.status(500).json({ error: 'Could not delete booth session.' });
    }
  });

  return app;
}

const app = createApiApp();
export default app;

async function startServer() {
  const httpServer = http.createServer(app);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found.' });
        return;
      }
      const indexHtml = path.resolve(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`close apart server running on http://localhost:${PORT} (storage: ${getStorageMode()})`);
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}
