import { useId, useSyncExternalStore } from 'react';
import { audio, type AudioSettings } from '../audio/engine';
import { Icon } from './art';
import { Btn } from './screens';
import { useModal } from './useModal';

const getSettings = () => audio.getSettings();
const subscribe = (fn: () => void) => audio.subscribe(fn);

/** One labelled volume slider (0-100 %), with a value readout. */
function Slider({ label, hint, value, disabled, onChange, onRelease }: {
  label: string; hint: string; value: number; disabled: boolean; onChange(v: number): void; onRelease?(): void;
}) {
  const id = useId();
  const pct = Math.round(value * 100);
  return (
    <div className={`snd-row${disabled ? ' off' : ''}`}>
      <label htmlFor={id} className="snd-label">{label}<span className="snd-hint">{hint}</span></label>
      <input
        id={id} type="range" min={0} max={100} step={5} value={pct} disabled={disabled}
        aria-valuetext={`${pct} percent`}
        style={{ '--fill': `${pct}%` } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
        onPointerUp={onRelease} onKeyUp={onRelease}
      />
      <output htmlFor={id} className="snd-value">{pct}%</output>
    </div>
  );
}

export function SoundSettings({ onBack }: { onBack(): void }) {
  const ref = useModal<HTMLDivElement>(onBack);
  const titleId = useId();
  const s = useSyncExternalStore(subscribe, getSettings);
  const set = (patch: Partial<AudioSettings>) => audio.setSettings(patch);
  return (
    <div className="screen dim" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="plate sound">
        <header className="plate-head">
          <h2 id={titleId}><Icon name={s.muted ? 'muted' : 'sound'} className="snd-icon" />Sound</h2>
          <span className="plate-meta"><Btn data-autofocus onClick={onBack}>Done</Btn></span>
        </header>
        <button
          className={`snd-mute${s.muted ? ' on' : ''}`} role="switch" aria-checked={s.muted}
          onClick={() => { set({ muted: !s.muted }); if (s.muted) audio.play('toggle'); }}
        >
          <span className="snd-switch" aria-hidden="true"><i /></span>
          <span className="snd-mute-text"><b>Mute all sound</b>{s.muted ? 'Muted. Your volumes are kept.' : 'Sound is on.'}</span>
        </button>
        <Slider label="Master" hint="Everything" value={s.master} disabled={s.muted} onChange={(v) => set({ master: v })} onRelease={() => audio.play('uiSelect')} />
        <Slider label="Music and ambience" hint="Ship hum, stingers" value={s.music} disabled={s.muted} onChange={(v) => set({ music: v })} onRelease={() => audio.play('star')} />
        <Slider label="Effects" hint="Footsteps, doors, rescues, interface" value={s.sfx} disabled={s.muted} onChange={(v) => set({ sfx: v })} onRelease={() => audio.play('uiSelect')} />
        <p className="snd-note">Settings are saved on this device. Browsers only allow sound after your first click or key press, so the game stays silent until then.</p>
      </div>
    </div>
  );
}
