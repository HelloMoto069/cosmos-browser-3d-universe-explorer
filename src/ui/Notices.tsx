import { useEffect, useState } from 'react';
import { useUi } from './store';

const STAYS_MS = 7_000;
const STAYS_WITH_ACTION_MS = 15_000;

/** One short message at a time. */
export function Notices() {
  const notice = useUi((s) => s.notice);
  const say = useUi((s) => s.say);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => say(null), notice.action ? STAYS_WITH_ACTION_MS : STAYS_MS);
    return () => clearTimeout(timer);
  }, [notice, say]);
  return (
    <div className="notice-place" role="status">
      {notice && (
        <p className="notice">
          <span>{notice.text}</span>
          {notice.action && (
            <button
              type="button"
              onClick={() => {
                say(null);
                notice.action!.run();
              }}
            >
              {notice.action.label}
            </button>
          )}
          <button type="button" aria-label="Close message" onClick={() => say(null)}>
            ×
          </button>
        </p>
      )}
    </div>
  );
}

/** Tells screen readers about arrivals, which everyone else can see. */
export function Arrivals() {
  const travelling = useUi((s) => s.hud?.travelling ?? false);
  const name = useUi((s) => s.hud?.targetName ?? '');
  const [state, setState] = useState({ travelling, text: '' });
  // Worked out while rendering, so nothing is announced before the first journey.
  if (state.travelling !== travelling) setState({ travelling, text: travelling ? `Travelling to ${name}` : `Arrived at ${name}` });
  return (
    <p className="hidden" aria-live="polite">
      {state.text}
    </p>
  );
}
