export function LoadingScreen3D({
  label = 'Developing your darkroom...',
}: {
  label?: string;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-[58vh] flex-col items-center justify-center gap-7 px-4 text-center"
    >
      {/* True CSS 3D orbiting dual photo-strip card */}
      <div className="loader-3d-scene" aria-hidden="true">
        <div className="loader-3d-strip">
          <div className="loader-3d-face loader-3d-front">
            <div className="loader-3d-grid">
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
              <span />
            </div>
            <p className="loader-3d-mark">close apart</p>
          </div>
          <div className="loader-3d-face loader-3d-back">
            <div className="loader-3d-heart">♥</div>
            <p className="loader-3d-mark">4 · 1 · 2</p>
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        <p className="font-serif text-2xl italic tracking-tight text-[#FAF6EE]/90">
          {label}
        </p>
        <div className="mx-auto h-0.5 w-36 overflow-hidden rounded-full bg-[#FAF6EE]/12">
          <div className="loader-shimmer-bar h-full w-1/2 rounded-full bg-[#E8D5B7]" />
        </div>
      </div>
    </div>
  );
}
