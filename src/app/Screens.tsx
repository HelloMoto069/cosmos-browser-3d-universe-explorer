import type { Failure } from '../ui/store';

export function LoadingScreen() {
  return (
    <div className="screen" role="status">
      <Mark />
      <p>Preparing the scene…</p>
    </div>
  );
}

export const Mark = () => (
  <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
    <circle cx="16" cy="16" r="4" />
    <ellipse cx="16" cy="16" rx="14" ry="5.5" transform="rotate(-28 16 16)" />
  </svg>
);

/** `onReload` may keep the current place, or draw less, before the page loads again. */
export function ErrorScreen({ failure, onReload }: { failure: Failure; onReload?: (lighter: boolean) => void }) {
  const reload = (lighter: boolean) => {
    onReload?.(lighter);
    window.location.reload();
  };
  return (
    <div className="screen error" role="alert">
      <h1>Cosmos stopped</h1>
      <p>{failure.message}</p>
      <div className="actions">
        <button type="button" className="action" onClick={() => reload(false)}>
          Reload
        </button>
        {failure.heavy && (
          <button type="button" className="action" onClick={() => reload(true)}>
            Reload with low quality
          </button>
        )}
      </div>
      {failure.detail && (
        <details>
          <summary>Technical details</summary>
          <pre>{failure.detail}</pre>
        </details>
      )}
    </div>
  );
}
