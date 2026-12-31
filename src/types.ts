export type SongSource = 'deezer' | 'itunes' | 'custom';

export interface SongTrack {
  id: number;
  provider?: 'deezer' | 'itunes';
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
  previewUrl: string;
  bpm: number;
  duration: number;
}

export interface SelectedSong {
  source: SongSource;
  deezerId?: number;
  itunesId?: number;
  title: string;
  artist: string;
  coverUrl?: string;
  bpm: number;
  previewUrl?: string;
  audioBlob?: Blob;
  audioObjectUrl?: string;
  durationSec: number;
  /** Chosen starting second inside the track/clip */
  startSec?: number;
  /** Four exact capture cue timestamps in seconds from start of the track/clip */
  beats: [number, number, number, number];
}

export interface StoredSongMeta {
  source: SongSource;
  deezerId?: number;
  itunesId?: number;
  title: string;
  artist: string;
  coverUrl?: string;
  bpm: number;
  durationSec: number;
  startSec?: number;
  beats: [number, number, number, number];
  hasAudioFile: boolean;
}

export interface BoothMetadata {
  id: string;
  createdAt: string;
  completedAt?: string;
  nameA: string;
  cityA: string;
  nameB?: string;
  cityB?: string;
  song: StoredSongMeta;
  /** Optional per-pose songs (length 4) when each frame uses its own track */
  poseSongs?: (StoredSongMeta | null)[];
  files: {
    a: [string, string, string, string];
    b?: [string, string, string, string];
    sound?: string;
    poseSounds?: (string | null)[];
  };
}

export interface BoothResponse extends BoothMetadata {
  photoUrls: [string, string, string, string];
  photoUrlsB: [string, string, string, string] | null;
  audioUrl: string | null;
  poseAudioUrls: (string | null)[];
  storageMode: 'r2' | 'blob' | 'local';
}

export interface CapturedFrame {
  blob: Blob;
  url: string;
  timestamp: number;
}

export type FilterPreset = 'film' | 'bw' | 'cool' | 'original';
export type StripTheme = 'cream' | 'obsidian' | 'blush' | 'silver';
