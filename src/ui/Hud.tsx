import type { HudSnapshot } from '../game/hud';

const DIFF_LABEL = { easy: 'Easy', normal: 'Normal', hard: 'Hard' } as const;

/** Battery meter: number + segments + icon/text when low (never colour alone). */
export function BatteryMeter({ h }: { h: HudSnapshot }) {
  const segments = Array.from({ length: h.maxBattery }, (_, i) => i < h.battery);
  return (
    <div className={`hud-panel battery${h.lowBattery ? ' low' : ''}`}>
      <div className="battery-head">
        <span className="hud-label">Battery</span>
        {h.lowBattery && <span className="low-tag" role="status">⚠ Low battery</span>}
      </div>
      <div className="battery-value">
        <span className="battery-number" data-testid="battery">{h.battery}</span>
        <span className="battery-max">/ {h.maxBattery}</span>
      </div>
      <div
        className="battery-meter"
        role="meter"
        aria-label="Battery"
        aria-valuemin={0}
        aria-valuemax={h.maxBattery}
        aria-valuenow={h.battery}
      >
        {segments.map((on, i) => <span key={i} className={on ? 'seg on' : 'seg'} />)}
      </div>
      {h.lastDeduction && (
        <span key={h.lastDeduction.id} className={`deduction ${h.lastDeduction.kind}`} aria-hidden="true">
          {h.lastDeduction.kind === 'move' ? '−1 ⇥ room entry' : '−1 ✚ rescue'}
        </span>
      )}
      <div className="hud-small">Room entry −1 · Rescue −1 · Corridors free</div>
    </div>
  );
}

export function Hud({ h }: { h: HudSnapshot }) {
  return (
    <div className="hud" data-testid="hud">
      <div className="hud-top">
        <BatteryMeter h={h} />
        <div className="hud-panel objective">
          <div className="where" data-testid="room">{h.inCorridor ? '⋯ ' : '▣ '}{h.roomName}</div>
          <div className="goal" data-testid="objective">{h.objective}</div>
        </div>
        <div className="hud-panel crew">
          <div><span className="hud-label">Rescued</span> <strong data-testid="rescued">{h.rescued}</strong></div>
          <div><span className="hud-label">Still aboard</span> <strong data-testid="remaining">{h.remaining}</strong></div>
          <div className="hud-small">of {h.total} astronauts</div>
        </div>
      </div>
      {h.prompt && (
        <div className={`prompt${h.prompt.enabled ? '' : ' disabled'}`} data-testid="prompt">
          {h.prompt.enabled && <kbd>E</kbd>} {h.prompt.text}
        </div>
      )}
      <div className="hud-corner">
        <span>{DIFF_LABEL[h.difficulty]} · {h.seedCode}</span>
        <span><kbd>Esc</kbd> pause · <kbd>R</kbd> restart</span>
      </div>
      <div className="sr-only" aria-live="polite">
        Battery {h.battery} of {h.maxBattery}. Rescued {h.rescued} of {h.total}. {h.roomName}.
      </div>
    </div>
  );
}
