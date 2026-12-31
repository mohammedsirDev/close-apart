// server.ts
import "dotenv/config";
import express from "express";
import multer from "multer";
import dns from "node:dns";
import fs2 from "node:fs";
import http from "node:http";
import path2 from "node:path";

// server/storage.ts
import {
  DeleteObjectsCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client
} from "@aws-sdk/client-s3";
import { del, get, list, put } from "@vercel/blob";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
var BOOTH_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;
var ALLOWED_FILE_REGEX = /^(data\.json|[ab][1-4]\.webp|sound[1-4]?\.wav)$/;
var LOCAL_ROOT = process.env.VERCEL ? path.resolve("/tmp", ".tmp-booths") : path.resolve(process.cwd(), ".tmp-booths");
var MIME_BY_FILE = {
  "data.json": "application/json; charset=utf-8",
  "a1.webp": "image/webp",
  "a2.webp": "image/webp",
  "a3.webp": "image/webp",
  "a4.webp": "image/webp",
  "b1.webp": "image/webp",
  "b2.webp": "image/webp",
  "b3.webp": "image/webp",
  "b4.webp": "image/webp",
  "sound.wav": "audio/wav",
  "sound1.wav": "audio/wav",
  "sound2.wav": "audio/wav",
  "sound3.wav": "audio/wav",
  "sound4.wav": "audio/wav"
};
var cachedS3Client = null;
function getR2Config() {
  const endpoint = process.env.R2_ENDPOINT?.trim().replace(/\/+$/, "") || "";
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() || "";
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() || "";
  const bucket = process.env.R2_BUCKET?.trim() || "";
  const publicUrl = process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, "") || "";
  return { endpoint, accessKeyId, secretAccessKey, bucket, publicUrl };
}
function getBlobToken() {
  return process.env.BLOB_READ_WRITE_TOKEN?.trim() || "";
}
function getBlobStoreId() {
  return process.env.BLOB_STORE_ID?.trim() || "";
}
function getBlobAuthOptions() {
  const token = getBlobToken();
  const storeId = getBlobStoreId();
  return {
    ...token ? { token } : {},
    ...storeId ? { storeId } : {}
  };
}
var cachedBlobAccess = null;
function getConfiguredBlobAccess() {
  if (cachedBlobAccess) return cachedBlobAccess;
  return process.env.BLOB_ACCESS?.trim().toLowerCase() === "private" ? "private" : "public";
}
function isBlobAccessMismatch(err) {
  const msg = err instanceof Error ? err.message : String(err);
  return /public access.*private|private access.*public|access.*does not match/i.test(msg);
}
function isBlobConfigured() {
  return Boolean(getBlobToken() || getBlobStoreId());
}
function isR2Configured() {
  const cfg = getR2Config();
  return Boolean(cfg.endpoint && cfg.accessKeyId && cfg.secretAccessKey && cfg.bucket);
}
function isEphemeralStorage() {
  return Boolean(process.env.VERCEL) && !isR2Configured() && !isBlobConfigured();
}
function getStorageMode() {
  if (isR2Configured()) return "r2";
  if (isBlobConfigured()) return "blob";
  return "local";
}
function getS3Client() {
  if (!cachedS3Client) {
    const cfg = getR2Config();
    cachedS3Client = new S3Client({
      region: "auto",
      endpoint: cfg.endpoint,
      credentials: {
        accessKeyId: cfg.accessKeyId,
        secretAccessKey: cfg.secretAccessKey
      }
    });
  }
  return cachedS3Client;
}
function generateBoothId() {
  return crypto.randomBytes(9).toString("base64url").slice(0, 11);
}
function isValidBoothId(id) {
  return BOOTH_ID_REGEX.test(id);
}
function isValidFileName(name) {
  return ALLOWED_FILE_REGEX.test(name);
}
function getContentTypeForFile(name) {
  return MIME_BY_FILE[name] || "application/octet-stream";
}
function resolveLocalFilePath(id, name) {
  if (!isValidBoothId(id) || !isValidFileName(name)) {
    throw new Error("Invalid booth ID or file name");
  }
  const boothDir = path.resolve(LOCAL_ROOT, id);
  if (!boothDir.startsWith(LOCAL_ROOT + path.sep)) {
    throw new Error("Path traversal blocked");
  }
  const filePath = path.resolve(boothDir, name);
  if (!filePath.startsWith(boothDir + path.sep)) {
    throw new Error("Path traversal blocked");
  }
  return filePath;
}
function resolveLocalBoothDir(id) {
  if (!isValidBoothId(id)) {
    throw new Error("Invalid booth ID");
  }
  const boothDir = path.resolve(LOCAL_ROOT, id);
  if (!boothDir.startsWith(LOCAL_ROOT + path.sep)) {
    throw new Error("Path traversal blocked");
  }
  return boothDir;
}
function objectKey(id, name) {
  return `booths/${id}/${name}`;
}
function getBoothFileUrl(id, name) {
  const { publicUrl } = getR2Config();
  if (isR2Configured() && publicUrl && /^https:\/\//i.test(publicUrl)) {
    return `${publicUrl}/booths/${id}/${name}`;
  }
  return `/api/booth/${id}/file/${name}`;
}
async function putBoothFile(id, name, body, contentType) {
  if (!isValidBoothId(id) || !isValidFileName(name)) {
    throw new Error("Invalid booth ID or file name");
  }
  const mime = contentType || getContentTypeForFile(name);
  if (isR2Configured()) {
    const client = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: getR2Config().bucket,
        Key: objectKey(id, name),
        Body: body,
        ContentType: mime,
        CacheControl: name === "data.json" ? "private, no-store" : "public, max-age=604800, immutable"
      })
    );
    return;
  }
  if (isBlobConfigured()) {
    const auth = getBlobAuthOptions();
    const key = objectKey(id, name);
    const cacheControlMaxAge = name === "data.json" ? 0 : 604800;
    const access = getConfiguredBlobAccess();
    try {
      await put(key, body, {
        access,
        ...auth,
        contentType: mime,
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge
      });
      cachedBlobAccess = access;
    } catch (err) {
      if (!isBlobAccessMismatch(err)) throw err;
      const fallbackAccess = access === "public" ? "private" : "public";
      await put(key, body, {
        access: fallbackAccess,
        ...auth,
        contentType: mime,
        addRandomSuffix: false,
        allowOverwrite: true,
        cacheControlMaxAge
      });
      cachedBlobAccess = fallbackAccess;
    }
    return;
  }
  const filePath = resolveLocalFilePath(id, name);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, body);
}
async function getBoothFile(id, name) {
  if (!isValidBoothId(id) || !isValidFileName(name)) {
    return null;
  }
  if (isR2Configured()) {
    try {
      const client = getS3Client();
      const response = await client.send(
        new GetObjectCommand({
          Bucket: getR2Config().bucket,
          Key: objectKey(id, name)
        })
      );
      if (!response.Body) return null;
      const bytes = await response.Body.transformToByteArray();
      return {
        buffer: Buffer.from(bytes),
        contentType: response.ContentType || getContentTypeForFile(name)
      };
    } catch (err) {
      const code = err?.name;
      const status = err?.$metadata?.httpStatusCode;
      if (code === "NoSuchKey" || status === 404) {
        return null;
      }
      throw err;
    }
  }
  if (isBlobConfigured()) {
    const auth = getBlobAuthOptions();
    const key = objectKey(id, name);
    const access = getConfiguredBlobAccess();
    const readWithAccess = async (mode) => {
      const result = await get(key, {
        access: mode,
        ...auth,
        useCache: name !== "data.json"
      });
      if (!result || result.statusCode !== 200 || !result.stream) return null;
      const ab = await new Response(result.stream).arrayBuffer();
      return {
        buffer: Buffer.from(ab),
        contentType: result.blob.contentType || getContentTypeForFile(name)
      };
    };
    try {
      const data = await readWithAccess(access);
      cachedBlobAccess = access;
      return data;
    } catch (err) {
      if (!isBlobAccessMismatch(err)) {
        const msg = err instanceof Error ? err.message : String(err);
        if (/not found|404/i.test(msg)) return null;
        throw err;
      }
      const fallbackAccess = access === "public" ? "private" : "public";
      const data = await readWithAccess(fallbackAccess);
      cachedBlobAccess = fallbackAccess;
      return data;
    }
  }
  try {
    const filePath = resolveLocalFilePath(id, name);
    const buffer = await fs.readFile(filePath);
    return {
      buffer,
      contentType: getContentTypeForFile(name)
    };
  } catch (err) {
    if (err?.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}
async function deleteBooth(id) {
  if (!isValidBoothId(id)) {
    return false;
  }
  if (isR2Configured()) {
    const client = getS3Client();
    const bucket = getR2Config().bucket;
    const prefix = `booths/${id}/`;
    const listed = await client.send(
      new ListObjectsV2Command({
        Bucket: bucket,
        Prefix: prefix
      })
    );
    const objects = (listed.Contents || []).filter((item) => Boolean(item.Key)).map((item) => ({ Key: item.Key }));
    if (objects.length === 0) {
      return false;
    }
    await client.send(
      new DeleteObjectsCommand({
        Bucket: bucket,
        Delete: { Objects: objects, Quiet: true }
      })
    );
    return true;
  }
  if (isBlobConfigured()) {
    const auth = getBlobAuthOptions();
    const prefix = `booths/${id}/`;
    const listed = await list({ prefix, ...auth });
    if (listed.blobs.length === 0) {
      return false;
    }
    await del(
      listed.blobs.map((b) => b.url),
      { ...auth }
    );
    return true;
  }
  const boothDir = resolveLocalBoothDir(id);
  try {
    await fs.access(boothDir);
  } catch {
    return false;
  }
  await fs.rm(boothDir, { recursive: true, force: true });
  return true;
}

// server.ts
dns.setDefaultResultOrder("ipv4first");
var PORT = Number(process.env.PORT) || 3e3;
var isProduction = process.env.NODE_ENV === "production";
var MAX_IMAGE_BYTES = 1.5 * 1024 * 1024;
var MAX_AUDIO_BYTES = 2.5 * 1024 * 1024;
var MAX_TOTAL_REQUEST_BYTES = 16 * 1024 * 1024;
var upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_AUDIO_BYTES,
    files: 9,
    fields: 12,
    fieldSize: 32 * 1024
  }
});
function isValidWebpMagic(buf) {
  return buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP";
}
function isValidWavMagic(buf) {
  return buf.length >= 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WAVE";
}
function sanitizeText(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, maxLen);
}
function sanitizeBeats(raw, durationSec) {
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
  return [2.4, 5.2, 8, 10.8];
}
function normalizeDeezerTrack(track) {
  return {
    id: Number(track.id),
    provider: "deezer",
    title: track.title_short || track.title || "Untitled",
    artist: track.artist?.name || "Unknown artist",
    album: track.album?.title || "",
    coverUrl: track.album?.cover_big || track.album?.cover_medium || "",
    previewUrl: track.preview || "",
    bpm: Number.isFinite(track.bpm) && (track.bpm ?? 0) > 40 ? Math.round(track.bpm) : 108,
    duration: Number.isFinite(track.duration) ? Number(track.duration) : 30
  };
}
function normalizeItunesTrack(track) {
  const artwork = (track.artworkUrl100 || "").replace("100x100bb", "600x600bb");
  return {
    id: Number(track.trackId),
    provider: "itunes",
    title: track.trackName || "Untitled",
    artist: track.artistName || "Unknown artist",
    album: track.collectionName || "",
    coverUrl: artwork,
    previewUrl: track.previewUrl || "",
    bpm: 108,
    duration: 30
  };
}
function describeFetchError(err) {
  if (err instanceof Error) {
    return `${err.name}: ${err.message}`;
  }
  return String(err);
}
var DEFAULT_SONGS_CACHE_MS = 5 * 60 * 1e3;
var defaultSongsCache = null;
async function fetchDeezerTrackById(idStr) {
  if (!/^\d{1,16}$/.test(idStr)) {
    return null;
  }
  const url = `https://api.deezer.com/track/${encodeURIComponent(idStr)}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(6e3)
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.error || !data.id) return null;
  return normalizeDeezerTrack(data);
}
async function fetchItunesTrackById(idStr) {
  if (!/^\d{1,16}$/.test(idStr)) {
    return null;
  }
  const url = `https://itunes.apple.com/lookup?id=${encodeURIComponent(idStr)}&entity=song`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(6e3)
  });
  if (!res.ok) return null;
  const data = await res.json();
  const match = (data.results || []).find((t) => Boolean(t.trackId && t.previewUrl));
  return match ? normalizeItunesTrack(match) : null;
}
async function searchItunesTracks(query, limit) {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}`;
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(6e3)
  });
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || []).filter((t) => Boolean(t.trackId && t.previewUrl)).map(normalizeItunesTrack);
}
function createApiApp() {
  const app2 = express();
  app2.disable("x-powered-by");
  app2.use(express.json({ limit: "128kb" }));
  app2.get("/api/songs", async (req, res) => {
    const idParam = typeof req.query.id === "string" ? req.query.id.trim() : "";
    const qParam = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const providerParam = req.query.provider === "itunes" ? "itunes" : "deezer";
    try {
      if (idParam) {
        if (!/^\d{1,16}$/.test(idParam)) {
          res.status(400).json({ error: "Invalid track ID." });
          return;
        }
        const track = providerParam === "itunes" ? await fetchItunesTrackById(idParam) : await fetchDeezerTrackById(idParam).catch(() => null);
        if (!track) {
          res.status(404).json({ error: "Track not found." });
          return;
        }
        res.setHeader("Cache-Control", "no-store");
        res.json({ track });
        return;
      }
      if (!qParam) {
        if (defaultSongsCache && defaultSongsCache.expiresAt > Date.now()) {
          res.setHeader("Cache-Control", "public, max-age=300");
          res.json({ tracks: defaultSongsCache.tracks });
          return;
        }
        let tracks2 = [];
        try {
          const chartRes = await fetch("https://api.deezer.com/chart/0/tracks?limit=10", {
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(5e3)
          });
          if (chartRes.ok) {
            const chartJson = await chartRes.json();
            tracks2 = (chartJson.data || []).filter((t) => Boolean(t.preview)).map(normalizeDeezerTrack);
          }
        } catch (err) {
          console.warn(`[songs] Deezer chart unavailable (${describeFetchError(err)}), trying fallback catalog.`);
        }
        if (tracks2.length === 0) {
          try {
            tracks2 = await searchItunesTracks("cigarettes after sex indie love", 10);
          } catch (err) {
            console.warn(`[songs] Fallback catalog unavailable (${describeFetchError(err)}).`);
          }
        }
        if (tracks2.length > 0) {
          defaultSongsCache = {
            tracks: tracks2,
            expiresAt: Date.now() + DEFAULT_SONGS_CACHE_MS
          };
          res.setHeader("Cache-Control", "public, max-age=300");
          res.json({ tracks: tracks2 });
          return;
        }
        res.status(502).json({
          tracks: [],
          error: "Could not reach the song catalog right now. Upload an audio or video clip instead."
        });
        return;
      }
      const safeQuery = qParam.slice(0, 120);
      let tracks = [];
      try {
        const searchUrl = `https://api.deezer.com/search?q=${encodeURIComponent(safeQuery)}&limit=12`;
        const upstream = await fetch(searchUrl, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(5e3)
        });
        if (upstream.ok) {
          const payload = await upstream.json();
          tracks = (payload.data || []).filter((t) => Boolean(t.preview)).map(normalizeDeezerTrack);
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
            error: "Could not reach the song catalog right now. Try uploading an audio or video clip instead."
          });
          return;
        }
      }
      res.setHeader("Cache-Control", "public, max-age=120");
      res.json({ tracks });
    } catch (err) {
      console.warn(`[songs] Error loading catalog: ${describeFetchError(err)}`);
      res.status(502).json({ error: "Could not reach the song catalog. Try uploading an audio or video clip instead." });
    }
  });
  const ALLOWED_AUDIO_SUFFIXES = [".dzcdn.net", ".deezer.com", ".itunes.apple.com", ".mzstatic.com"];
  app2.get("/api/audio-proxy", async (req, res) => {
    const rawUrl = typeof req.query.url === "string" ? req.query.url.trim() : "";
    if (!rawUrl) {
      res.status(400).json({ error: "Missing audio URL." });
      return;
    }
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: "Invalid audio URL." });
      return;
    }
    const host = parsed.hostname.toLowerCase();
    const isAllowed = parsed.protocol === "https:" && ALLOWED_AUDIO_SUFFIXES.some((suffix) => host === suffix.slice(1) || host.endsWith(suffix));
    if (!isAllowed) {
      res.status(403).json({ error: "Audio host not allowed." });
      return;
    }
    try {
      const upstream = await fetch(parsed.toString(), {
        headers: { Accept: "audio/*,*/*;q=0.8" },
        signal: AbortSignal.timeout(12e3)
      });
      if (!upstream.ok) {
        res.status(upstream.status === 404 ? 404 : 502).json({ error: "Audio preview unavailable." });
        return;
      }
      const contentType = upstream.headers.get("content-type") || "audio/mpeg";
      const arrayBuf = await upstream.arrayBuffer();
      if (arrayBuf.byteLength > 10 * 1024 * 1024) {
        res.status(413).json({ error: "Audio preview is too large." });
        return;
      }
      const buf = Buffer.from(arrayBuf);
      res.setHeader("Content-Type", contentType);
      res.setHeader("Content-Length", String(buf.length));
      res.setHeader("Cache-Control", "public, max-age=300");
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.end(buf);
    } catch (err) {
      console.warn(`[audio-proxy] Failed: ${describeFetchError(err)}`);
      res.status(502).json({ error: "Could not fetch audio preview." });
    }
  });
  app2.post(
    "/api/booth",
    (req, res, next) => {
      const contentLen = Number(req.headers["content-length"] || 0);
      if (contentLen > MAX_TOTAL_REQUEST_BYTES) {
        res.status(413).json({ error: "Upload exceeds the maximum allowed size." });
        return;
      }
      upload.fields([
        { name: "a1", maxCount: 1 },
        { name: "a2", maxCount: 1 },
        { name: "a3", maxCount: 1 },
        { name: "a4", maxCount: 1 },
        { name: "sound", maxCount: 1 },
        { name: "sound1", maxCount: 1 },
        { name: "sound2", maxCount: 1 },
        { name: "sound3", maxCount: 1 },
        { name: "sound4", maxCount: 1 }
      ])(req, res, (err) => {
        if (err instanceof multer.MulterError) {
          res.status(413).json({ error: "One of the uploaded files is too large." });
          return;
        }
        if (err) {
          res.status(400).json({ error: "Could not parse uploaded files." });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      try {
        const filesMap = req.files || {};
        const frameBuffers = [];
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
        const soundFile = filesMap["sound"]?.[0];
        if (soundFile) {
          if (soundFile.size > MAX_AUDIO_BYTES) {
            res.status(413).json({ error: "Audio clip exceeds the 2.5 MB limit." });
            return;
          }
          if (!isValidWavMagic(soundFile.buffer)) {
            res.status(400).json({ error: "Custom audio clip must be a valid WAV file." });
            return;
          }
        }
        const poseSoundFiles = [null, null, null, null];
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
        let parsedMeta = {};
        if (typeof req.body?.meta === "string") {
          try {
            parsedMeta = JSON.parse(req.body.meta);
          } catch {
            res.status(400).json({ error: "Invalid session metadata." });
            return;
          }
        }
        const normalizeSongMeta = (rawObj, hasFile) => {
          if (!rawObj || typeof rawObj !== "object") return null;
          const r = rawObj;
          const src = r.source === "custom" ? "custom" : r.source === "itunes" ? "itunes" : "deezer";
          const dzId = src === "deezer" && Number.isInteger(Number(r.deezerId)) && Number(r.deezerId) > 0 ? Number(r.deezerId) : void 0;
          const itId = src === "itunes" && Number.isInteger(Number(r.itunesId)) && Number(r.itunesId) > 0 ? Number(r.itunesId) : void 0;
          if (src === "deezer" && !dzId) return null;
          if (src === "itunes" && !itId) return null;
          const rc = typeof r.coverUrl === "string" ? r.coverUrl.trim() : "";
          const cv = rc && /^https:\/\//i.test(rc) ? rc.slice(0, 400) : void 0;
          const dur = Math.max(4, Math.min(30, Number(r.durationSec) || (src === "custom" ? 18 : 30)));
          const bpmVal = Math.max(50, Math.min(220, Math.round(Number(r.bpm) || 108)));
          const rawStart = Number(r.startSec);
          const maxStart = Math.max(0, dur - 4);
          const startSec = Number.isFinite(rawStart) ? Number(Math.max(0, Math.min(maxStart, rawStart)).toFixed(1)) : 0;
          return {
            source: src,
            deezerId: dzId,
            itunesId: itId,
            title: sanitizeText(r.title, 80) || "Untitled song",
            artist: sanitizeText(r.artist, 80) || "Unknown artist",
            coverUrl: cv,
            bpm: bpmVal,
            durationSec: dur,
            startSec,
            beats: sanitizeBeats(r.beats, dur),
            hasAudioFile: hasFile
          };
        };
        const nameA = sanitizeText(parsedMeta.nameA, 40) || "First half";
        const cityA = sanitizeText(parsedMeta.cityA, 40) || "Somewhere";
        const songMeta = normalizeSongMeta(parsedMeta.song, Boolean(soundFile));
        if (!songMeta) {
          res.status(400).json({ error: "Missing valid song selection." });
          return;
        }
        let poseSongsMeta;
        let poseSoundsNames;
        if (Array.isArray(parsedMeta.poseSongs) && parsedMeta.poseSongs.length === 4) {
          poseSongsMeta = parsedMeta.poseSongs.map(
            (item, idx) => normalizeSongMeta(item, Boolean(poseSoundFiles[idx]))
          );
          poseSoundsNames = poseSoundFiles.map(
            (f, idx) => f ? `sound${idx + 1}.wav` : null
          );
        }
        const id = generateBoothId();
        const metadata = {
          id,
          createdAt: (/* @__PURE__ */ new Date()).toISOString(),
          nameA,
          cityA,
          song: songMeta,
          ...poseSongsMeta ? { poseSongs: poseSongsMeta } : {},
          files: {
            a: ["a1.webp", "a2.webp", "a3.webp", "a4.webp"],
            ...soundFile ? { sound: "sound.wav" } : {},
            ...poseSoundsNames ? { poseSounds: poseSoundsNames } : {}
          }
        };
        const writes = [
          putBoothFile(id, "data.json", Buffer.from(JSON.stringify(metadata, null, 2)), "application/json; charset=utf-8"),
          putBoothFile(id, "a1.webp", frameBuffers[0], "image/webp"),
          putBoothFile(id, "a2.webp", frameBuffers[1], "image/webp"),
          putBoothFile(id, "a3.webp", frameBuffers[2], "image/webp"),
          putBoothFile(id, "a4.webp", frameBuffers[3], "image/webp")
        ];
        if (soundFile) {
          writes.push(putBoothFile(id, "sound.wav", soundFile.buffer, "audio/wav"));
        }
        poseSoundFiles.forEach((pf, idx) => {
          if (pf) {
            writes.push(putBoothFile(id, `sound${idx + 1}.wav`, pf.buffer, "audio/wav"));
          }
        });
        await Promise.all(writes);
        res.status(201).json({
          id,
          sharePath: `/s/${id}`,
          storageMode: getStorageMode(),
          ephemeral: isEphemeralStorage()
        });
      } catch (err) {
        console.error("Error creating booth:", err);
        res.status(500).json({ error: "Could not save your photo booth session." });
      }
    }
  );
  app2.get("/api/booth/:id", async (req, res) => {
    try {
      const id = String(req.params.id || "");
      if (!isValidBoothId(id)) {
        res.status(400).json({ error: "Invalid booth link." });
        return;
      }
      const dataFile = await getBoothFile(id, "data.json");
      if (!dataFile) {
        res.status(404).json({
          error: isEphemeralStorage() ? "Cloud storage is not connected on this server yet, so temporary links vanish after you send them. Connect Vercel Blob (free, no card needed) or Cloudflare R2 in Vercel and redeploy." : "This photo booth strip does not exist or has been deleted."
        });
        return;
      }
      const meta = JSON.parse(dataFile.buffer.toString("utf-8"));
      const resolveSongUrl = async (s, localFileName) => {
        if (!s) return { url: null };
        if (s.source === "custom" && localFileName) {
          return { url: getBoothFileUrl(id, localFileName), cover: s.coverUrl };
        }
        if (s.source === "deezer" && s.deezerId) {
          try {
            const fresh = await fetchDeezerTrackById(String(s.deezerId));
            if (fresh?.previewUrl) {
              return { url: fresh.previewUrl, cover: fresh.coverUrl || s.coverUrl };
            }
          } catch {
          }
        }
        if (s.source === "itunes" && s.itunesId) {
          try {
            const fresh = await fetchItunesTrackById(String(s.itunesId));
            if (fresh?.previewUrl) {
              return { url: fresh.previewUrl, cover: fresh.coverUrl || s.coverUrl };
            }
          } catch {
          }
        }
        if (s.title && s.title !== "Untitled song") {
          try {
            const query = `${s.title} ${s.artist && s.artist !== "Unknown artist" ? s.artist : ""}`.trim();
            const matches = await searchItunesTracks(query, 3);
            const best = matches.find((t) => Boolean(t.previewUrl));
            if (best?.previewUrl) {
              return { url: best.previewUrl, cover: s.coverUrl || best.coverUrl };
            }
          } catch {
          }
        }
        return { url: null, cover: s.coverUrl };
      };
      const mainAudio = await resolveSongUrl(meta.song, meta.files.sound);
      const audioUrl = mainAudio.url;
      const coverUrl = mainAudio.cover;
      const poseAudioUrls = await Promise.all(
        [0, 1, 2, 3].map(async (idx) => {
          const ps = meta.poseSongs?.[idx];
          if (!ps) return audioUrl;
          const pf = meta.files.poseSounds?.[idx];
          const resObj = await resolveSongUrl(ps, pf);
          return resObj.url || audioUrl;
        })
      );
      const photoUrls = [
        getBoothFileUrl(id, meta.files.a[0]),
        getBoothFileUrl(id, meta.files.a[1]),
        getBoothFileUrl(id, meta.files.a[2]),
        getBoothFileUrl(id, meta.files.a[3])
      ];
      const photoUrlsB = meta.files.b && meta.files.b.length === 4 ? [
        getBoothFileUrl(id, meta.files.b[0]),
        getBoothFileUrl(id, meta.files.b[1]),
        getBoothFileUrl(id, meta.files.b[2]),
        getBoothFileUrl(id, meta.files.b[3])
      ] : null;
      res.setHeader("Cache-Control", "no-store");
      res.json({
        ...meta,
        song: {
          ...meta.song,
          coverUrl
        },
        photoUrls,
        photoUrlsB,
        audioUrl,
        poseAudioUrls,
        storageMode: getStorageMode()
      });
    } catch (err) {
      console.error("Error loading booth:", err);
      res.status(500).json({ error: "Could not load this photo booth session." });
    }
  });
  app2.post(
    "/api/booth/:id/complete",
    (req, res, next) => {
      const contentLen = Number(req.headers["content-length"] || 0);
      if (contentLen > MAX_TOTAL_REQUEST_BYTES) {
        res.status(413).json({ error: "Upload exceeds the maximum allowed size." });
        return;
      }
      upload.fields([
        { name: "b1", maxCount: 1 },
        { name: "b2", maxCount: 1 },
        { name: "b3", maxCount: 1 },
        { name: "b4", maxCount: 1 }
      ])(req, res, (err) => {
        if (err instanceof multer.MulterError) {
          res.status(413).json({ error: "One of the uploaded files is too large." });
          return;
        }
        if (err) {
          res.status(400).json({ error: "Could not parse uploaded files." });
          return;
        }
        next();
      });
    },
    async (req, res) => {
      try {
        const id = String(req.params.id || "");
        if (!isValidBoothId(id)) {
          res.status(400).json({ error: "Invalid booth link." });
          return;
        }
        const dataFile = await getBoothFile(id, "data.json");
        if (!dataFile) {
          res.status(404).json({ error: "This photo booth session no longer exists." });
          return;
        }
        const filesMap = req.files || {};
        const frameBuffers = [];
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
        let parsedMeta = {};
        if (typeof req.body?.meta === "string") {
          try {
            parsedMeta = JSON.parse(req.body.meta);
          } catch {
            res.status(400).json({ error: "Invalid metadata." });
            return;
          }
        }
        const meta = JSON.parse(dataFile.buffer.toString("utf-8"));
        const nameB = sanitizeText(parsedMeta.nameB, 40) || meta.nameB || "";
        const cityB = sanitizeText(parsedMeta.cityB, 40) || meta.cityB || "";
        const completedAt = (/* @__PURE__ */ new Date()).toISOString();
        const updatedMeta = {
          ...meta,
          completedAt,
          ...nameB ? { nameB } : {},
          ...cityB ? { cityB } : {},
          files: {
            ...meta.files,
            b: ["b1.webp", "b2.webp", "b3.webp", "b4.webp"]
          }
        };
        await Promise.all([
          putBoothFile(id, "b1.webp", frameBuffers[0], "image/webp"),
          putBoothFile(id, "b2.webp", frameBuffers[1], "image/webp"),
          putBoothFile(id, "b3.webp", frameBuffers[2], "image/webp"),
          putBoothFile(id, "b4.webp", frameBuffers[3], "image/webp"),
          putBoothFile(
            id,
            "data.json",
            Buffer.from(JSON.stringify(updatedMeta, null, 2)),
            "application/json; charset=utf-8"
          )
        ]);
        const photoUrlsB = [
          getBoothFileUrl(id, "b1.webp"),
          getBoothFileUrl(id, "b2.webp"),
          getBoothFileUrl(id, "b3.webp"),
          getBoothFileUrl(id, "b4.webp")
        ];
        res.status(200).json({
          ok: true,
          completedAt,
          nameB: updatedMeta.nameB || "",
          cityB: updatedMeta.cityB || "",
          photoUrlsB
        });
      } catch (err) {
        console.error("Error completing booth:", err);
        res.status(500).json({ error: "Could not save your partner photos." });
      }
    }
  );
  app2.get("/api/booth/:id/file/:name", async (req, res) => {
    try {
      const id = String(req.params.id || "");
      const name = String(req.params.name || "");
      if (!isValidBoothId(id) || !isValidFileName(name)) {
        res.status(400).json({ error: "Invalid file request." });
        return;
      }
      if (name === "data.json") {
        res.status(403).json({ error: "Forbidden." });
        return;
      }
      const file = await getBoothFile(id, name);
      if (!file) {
        res.status(404).json({ error: "File not found." });
        return;
      }
      const { buffer, contentType } = file;
      const total = buffer.length;
      res.setHeader("Content-Type", contentType);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Cache-Control", "private, max-age=3600");
      res.setHeader("Accept-Ranges", "bytes");
      const rangeHeader = req.headers.range;
      if (rangeHeader && name.endsWith(".wav")) {
        const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
        if (match) {
          const start = match[1] ? parseInt(match[1], 10) : 0;
          const end = match[2] ? Math.min(total - 1, parseInt(match[2], 10)) : total - 1;
          if (start >= 0 && start <= end && end < total) {
            res.status(206);
            res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
            res.setHeader("Content-Length", String(end - start + 1));
            res.end(buffer.subarray(start, end + 1));
            return;
          }
        }
      }
      res.setHeader("Content-Length", String(total));
      res.end(buffer);
    } catch (err) {
      console.error("Error serving booth file:", err);
      res.status(500).json({ error: "Could not read file." });
    }
  });
  app2.delete("/api/booth/:id", async (req, res) => {
    try {
      const id = String(req.params.id || "");
      if (!isValidBoothId(id)) {
        res.status(400).json({ error: "Invalid booth ID." });
        return;
      }
      const deleted = await deleteBooth(id);
      if (!deleted) {
        res.status(404).json({ error: "Booth session not found or already deleted." });
        return;
      }
      res.json({ deleted: true });
    } catch (err) {
      console.error("Error deleting booth:", err);
      res.status(500).json({ error: "Could not delete booth session." });
    }
  });
  return app2;
}
var app = createApiApp();
var server_default = app;
async function startServer() {
  const httpServer = http.createServer(app);
  if (!isProduction) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: { server: httpServer }
      },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (req, res) => {
      if (req.path.startsWith("/api/")) {
        res.status(404).json({ error: "Not found." });
        return;
      }
      const indexHtml = path2.resolve(distDir, "index.html");
      if (fs2.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send("Build output not found.");
      }
    });
  }
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`close apart server running on http://localhost:${PORT} (storage: ${getStorageMode()})`);
  });
}
if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error("Failed to start server:", err);
    process.exit(1);
  });
}
export {
  createApiApp,
  server_default as default
};
