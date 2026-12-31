import { Check, Download, Music, Share2, X } from 'lucide-react';
import { useState } from 'react';
import type { RenderedVideoResult } from '../lib/video';

interface VideoExportModalProps {
  video: RenderedVideoResult;
  songTitle: string;
  fileNameBase: string;
  onClose: () => void;
}

export function VideoExportModal({
  video,
  songTitle,
  fileNameBase,
  onClose,
}: VideoExportModalProps) {
  const [downloaded, setDownloaded] = useState(false);
  const [shared, setShared] = useState(false);
  const fileName = `${fileNameBase}.${video.extension}`;

  const handleDownload = () => {
    const link = document.createElement('a');
    link.href = video.url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setDownloaded(true);
    window.setTimeout(() => setDownloaded(false), 2600);
  };

  const handleShare = async () => {
    try {
      const file = new File([video.blob], fileName, { type: video.mimeType });
      if (
        typeof navigator !== 'undefined' &&
        navigator.canShare &&
        navigator.canShare({ files: [file] }) &&
        navigator.share
      ) {
        await navigator.share({
          files: [file],
          title: 'close apart — photo strip video',
        });
        setShared(true);
        window.setTimeout(() => setShared(false), 2600);
        return;
      }
      handleDownload();
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        handleDownload();
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Your photo strip video"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="relative flex max-h-[92dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-2xl border border-[#FAF6EE]/14 bg-[#141412] p-5 text-[#FAF6EE] shadow-[0_32px_90px_rgba(0,0,0,0.8)]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-wider text-[#E8D5B7]">
              9:16 Video Ready · {video.extension.toUpperCase()}
            </p>
            <h3 className="mt-0.5 font-serif text-2xl italic leading-tight text-[#FAF6EE]">
              Your strip with music
            </h3>
            <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-[#FAF6EE]/65">
              <Music className="h-3 w-3 text-[#E8D5B7]" aria-hidden="true" />
              {video.hasAudio ? `Includes "${songTitle}"` : 'Video saved without audio preview'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close video preview"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#FAF6EE]/14 text-[#FAF6EE]/70 transition-colors hover:border-[#E8D5B7] hover:text-[#FAF6EE]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="mx-auto w-full max-w-[280px] overflow-hidden rounded-xl border border-[#FAF6EE]/12 bg-black">
          <video
            src={video.url}
            controls
            playsInline
            loop
            autoPlay
            className="block aspect-[9/16] w-full object-contain"
          />
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <button
            type="button"
            onClick={handleDownload}
            className="flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-[#FAF6EE] px-4 text-sm font-semibold text-[#0C0C0B] transition-colors hover:bg-[#E8D5B7]"
          >
            {downloaded ? (
              <>
                <Check className="h-4 w-4" aria-hidden="true" />
                Video Saved
              </>
            ) : (
              <>
                <Download className="h-4 w-4" aria-hidden="true" />
                Download Video
              </>
            )}
          </button>

          {typeof navigator !== 'undefined' && 'share' in navigator && (
            <button
              type="button"
              onClick={() => void handleShare()}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#FAF6EE]/20 bg-[#0C0C0B] px-5 text-sm font-medium text-[#FAF6EE] transition-colors hover:border-[#E8D5B7] hover:text-[#E8D5B7]"
            >
              {shared ? (
                <>
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Shared
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4" aria-hidden="true" />
                  Share
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
