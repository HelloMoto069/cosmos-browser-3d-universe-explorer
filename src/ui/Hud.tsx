import { useEffect, useRef } from 'react';
import type { Engine } from '../engine/Engine';
import { MAX_LOG_SPEED } from '../engine/sim/flight';
import { AU, KM, LIGHT_SPEED, LIGHT_YEAR } from '../engine/core/units';
import { formatDistance, formatSpeed, formatStep } from './format';
import { useUi } from './store';
import { TimeBar } from './TimeBar';

const MARKS = [
  { label: '1 m/s', speed: 1 },
  { label: '1 km/s', speed: KM },
  { label: 'c', speed: LIGHT_SPEED },
  { label: '1 AU/s', speed: AU },
  { label: '1 ly/s', speed: LIGHT_YEAR },
  { label: '1k ly/s', speed: 1e3 * LIGHT_YEAR },
].map((m) => ({ label: m.label, at: (Math.log10(m.speed) / MAX_LOG_SPEED) * 100 }));

export function Hud({ engine }: { engine: Engine }) {
  const hud = useUi((s) => s.hud);
  if (!hud) return null;
  const [speed, speedUnit] = formatSpeed(hud.speed);
  const [cruise, cruiseUnit] = formatSpeed(10 ** hud.logSpeed);
  const { terrain } = hud;
  const above = hud.height !== null && terrain?.name === hud.targetName ? formatDistance(hud.height) : null;
  const [distance, distanceUnit] = hud.distance === null ? ['Unknown', ''] : formatDistance(hud.distance);

  return (
    <footer className="hud">
      {hud.naive && (
        <p className="warning" role="status">
          Floating origin off. 32-bit positions can only move in {formatStep(hud.step32)} steps here.
        </p>
      )}
      <GroundStatus />
      <dl className="readouts">
        <div>
          <dt>Target</dt>
          <dd>
            {hud.targetName}
            {engine.test && <span className="tag">Test object</span>}
          </dd>
        </div>
        {above ? (
          <div>
            <dt>{terrain!.solid ? 'Above ground' : 'Above lowest point'}</dt>
            <dd data-testid="height">
              {above[0]} <small>{above[1]}</small>
            </dd>
          </div>
        ) : (
          <div>
            <dt>Distance</dt>
            <dd data-testid="distance">
              {distance} <small>{distanceUnit}</small>
            </dd>
          </div>
        )}
        <div className="speed">
          <dt>Speed</dt>
          <dd data-testid="speed">
            {speed} <small>{speedUnit}</small>
          </dd>
        </div>
      </dl>
      <TimeBar engine={engine} />
      <div className="ruler">
        <SpeedSlider engine={engine} logSpeed={hud.logSpeed} label={`${cruise} ${cruiseUnit}`} />
        <div className="marks" aria-hidden="true">
          {MARKS.map((m) => (
            <span key={m.label} style={{ left: `${m.at}%` }}>
              {m.label}
            </span>
          ))}
        </div>
        <output data-testid="cruise">
          Cruise {cruise} {cruiseUnit}
        </output>
      </div>
    </footer>
  );
}

/** Says so when the ground cannot be shown, or there is none. */
function GroundStatus() {
  const text = useUi(({ hud }) => {
    if (hud?.opening) return 'Opening the place…';
    const t = hud?.terrain;
    if (!t) return null;
    if (t.state === 'failed') return `The ground of ${t.name} could not be loaded, so it stays a smooth ball.`;
    if (t.solid && t.state === 'loading') return `Loading the ground of ${t.name}…`;
    if (!t.solid && hud.height !== null && hud.height < 50) return `${t.name} has no ground. This is as deep as you can go.`;
    return null;
  });
  return text && (
    <p className="status" role="status">
      {text}
    </p>
  );
}

/**
 * Uncontrolled on purpose. The engine confirms a new speed up to 0.1 s later; a controlled input
 * would be reset to the old value meanwhile and send that back to the engine.
 */
function SpeedSlider(props: { engine: Engine; logSpeed: number; label: string }) {
  const { engine, logSpeed, label } = props;
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (input.current) input.current.value = String(logSpeed);
  }, [logSpeed]);
  return (
    <input
      ref={input}
      type="range"
      min={0}
      max={MAX_LOG_SPEED}
      step={0.01}
      defaultValue={logSpeed}
      aria-label="Cruise speed"
      aria-valuetext={label}
      onChange={(e) => engine.dispatch({ type: 'setLogSpeed', value: Number(e.target.value) })}
    />
  );
}
