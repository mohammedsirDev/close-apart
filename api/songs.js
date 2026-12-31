import dns from 'node:dns';

dns.setDefaultResultOrder('ipv4first');

const DEFAULT_CACHE_MS = 5 * 60 * 1000;
let defaultCache = null;

function normalizeDeezer(track) {
  return {
    id: Number(track.id),
    provider: 'deezer',
    title: track.title_short || track.title || 'Untitled',
    artist: track.artist?.name || 'Unknown artist',
    album: track.album?.title || '',
    coverUrl: track.album?.cover_big || track.album?.cover_medium || '',
    previewUrl: track.preview || '',
    bpm: Number.isFinite(track.bpm) && track.bpm > 40 ? Math.round(track.bpm) : 108,
    duration: Number.isFinite(track.duration) ? Number(track.duration) : 30,
  };
}

function normalizeItunes(track) {
  return {
    id: Number(track.trackId),
    provider: 'itunes',
    title: track.trackName || 'Untitled',
    artist: track.artistName || 'Unknown artist',
    album: track.collectionName || '',
    coverUrl: (track.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
    previewUrl: track.previewUrl || '',
    bpm: 108,
    duration: 30,
  };
}

async function fetchDeezerTrack(idStr) {
  const res = await fetch(`https://api.deezer.com/track/${encodeURIComponent(idStr)}`, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (data.error || !data.id) return null;
  return normalizeDeezer(data);
}

async function fetchItunesTrack(idStr) {
  const res = await fetch(
    `https://itunes.apple.com/lookup?id=${encodeURIComponent(idStr)}&entity=song`,
    {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    }
  );
  if (!res.ok) return null;
  const data = await res.json();
  const match = (data.results || []).find((t) => Boolean(t.trackId && t.previewUrl));
  return match ? normalizeItunes(match) : null;
}

async function searchItunes(query, limit) {
  const res = await fetch(
    `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&media=music&entity=song&limit=${limit}`,
    {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(6000),
    }
  );
  if (!res.ok) return [];
  const data = await res.json();
  return (data.results || [])
    .filter((t) => Boolean(t.trackId && t.previewUrl))
    .map(normalizeItunes);
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  const idParam = typeof req.query?.id === 'string' ? req.query.id.trim() : '';
  const qParam = typeof req.query?.q === 'string' ? req.query.q.trim() : '';
  const providerParam = req.query?.provider === 'itunes' ? 'itunes' : 'deezer';

  try {
    if (idParam) {
      if (!/^\d{1,16}$/.test(idParam)) {
        res.status(400).json({ error: 'Invalid track ID.' });
        return;
      }
      const track =
        providerParam === 'itunes'
          ? await fetchItunesTrack(idParam)
          : await fetchDeezerTrack(idParam).catch(() => null);
      if (!track) {
        res.status(404).json({ error: 'Track not found.' });
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ track });
      return;
    }

    if (!qParam) {
      if (defaultCache && defaultCache.expiresAt > Date.now()) {
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.status(200).json({ tracks: defaultCache.tracks });
        return;
      }

      let tracks = [];
      try {
        const chartRes = await fetch('https://api.deezer.com/chart/0/tracks?limit=10', {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
        });
        if (chartRes.ok) {
          const chartJson = await chartRes.json();
          tracks = (chartJson.data || [])
            .filter((t) => Boolean(t.preview))
            .map(normalizeDeezer);
        }
      } catch {
        // Fall through to iTunes catalog
      }

      if (tracks.length === 0) {
        tracks = await searchItunes('cigarettes after sex indie love', 10).catch(() => []);
      }

      if (tracks.length > 0) {
        defaultCache = { tracks, expiresAt: Date.now() + DEFAULT_CACHE_MS };
        res.setHeader('Cache-Control', 'public, max-age=300');
        res.status(200).json({ tracks });
        return;
      }

      res.status(502).json({
        tracks: [],
        error: 'Could not reach the song catalog right now. Upload an audio or video clip instead.',
      });
      return;
    }

    const safeQuery = qParam.slice(0, 120);
    let tracks = [];
    try {
      const upstream = await fetch(
        `https://api.deezer.com/search?q=${encodeURIComponent(safeQuery)}&limit=12`,
        {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(5000),
        }
      );
      if (upstream.ok) {
        const payload = await upstream.json();
        tracks = (payload.data || [])
          .filter((t) => Boolean(t.preview))
          .map(normalizeDeezer);
      }
    } catch {
      // Fall through to iTunes catalog
    }

    if (tracks.length === 0) {
      tracks = await searchItunes(safeQuery, 12).catch(() => []);
    }

    res.setHeader('Cache-Control', 'public, max-age=120');
    res.status(200).json({ tracks });
  } catch {
    res.status(502).json({
      tracks: [],
      error: 'Could not reach the song catalog. Try uploading an audio or video clip instead.',
    });
  }
}
