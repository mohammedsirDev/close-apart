import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { useEffect, useState } from 'react';

function detectInAppBrowser(ua: string): string | null {
  if (/Instagram/i.test(ua)) return 'Instagram';
  if (/FBAN|FBAV|FB_IAB|FBIOS|Messenger/i.test(ua)) return 'Facebook';
  if (/BytedanceWebview|TikTok|musical_ly/i.test(ua)) return 'TikTok';
  if (/Snapchat/i.test(ua)) return 'Snapchat';
  return null;
}

export function InAppGuard() {
  const [appName, setAppName] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (typeof navigator === 'undefined') return;
    setAppName(detectInAppBrowser(navigator.userAgent || ''));
  }, []);

  if (!appName || dismissed) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback for restricted WebViews
      const input = document.createElement('input');
      input.value = window.location.href;
      document.body.appendChild(input);
      input.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        setTimeout(() => setCopied(false), 2200);
      } finally {
        document.body.removeChild(input);
      }
    }
  };

  return (
    <div
      role="status"
      className="relative z-40 border-b border-[#E8D5B7]/25 bg-[#171614]/95 backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
          <ExternalLink className="mt-0.5 h-4 w-4 shrink-0 text-[#E8D5B7] sm:mt-0" aria-hidden="true" />
          <p className="text-xs leading-relaxed text-[#FAF6EE]/88 sm:text-[13px]">
            Opened inside <span className="font-semibold text-[#FAF6EE]">{appName}</span>. Open in{' '}
            <span className="font-medium text-[#E8D5B7]">Safari or Chrome</span> for live camera &amp; audio — or upload photos from your gallery below.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-[#E8D5B7] px-3 py-1.5 text-xs font-semibold text-[#0C0C0B] transition-colors hover:bg-[#FAF6EE] whitespace-nowrap shrink-0"
          >
            {copied ? (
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

          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss browser notice"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#FAF6EE]/60 transition-colors hover:bg-[#FAF6EE]/10 hover:text-[#FAF6EE] shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
