import { useId, useState } from 'react';
import type { ConfirmAction } from '../app/screenMachine';
import { parseSeed } from '../core/rng';
import type { HudSnapshot } from '../game/hud';
import { DIFFICULTIES, type Difficulty } from '../gen/difficulty';
import { useModal } from './useModal';

const DIFF_INFO: Record<Difficulty, { label: string; text: string }> = {
  easy: { label: 'Easy', text: 'Smaller ship, generous battery.' },
  normal: { label: 'Normal', text: 'You can save most of the crew, not all.' },
  hard: { label: 'Hard', text: 'Big ship, tight battery, hard choices.' },
};

export function MainMenu(props: {
  difficulty: Difficulty;
  onDifficulty(d: Difficulty): void;
  onNewGame(seed?: bigint): void;
  onInstructions(): void;
  onPrototype?(): void;
}) {
  const ref = useModal<HTMLDivElement>();
  const [seedText, setSeedText] = useState('');
  const [seedError, setSeedError] = useState(false);
  const group = useId();
  const playSeed = () => {
    const seed = parseSeed(seedText);
    if (seed === null) setSeedError(true);
    else props.onNewGame(seed);
  };
  return (
    <div className="screen menu" ref={ref} role="dialog" aria-modal="true" aria-labelledby={`${group}-title`}>
      <div className="card">
        <h1 id={`${group}-title`} className="title">Last Battery</h1>
        <p className="tagline">Rescue as many crew as you can — and still make it to the escape pod.</p>
        <fieldset className="difficulty">
          <legend>Difficulty</legend>
          {DIFFICULTIES.map((d) => (
            <label key={d} className={props.difficulty === d ? 'choice selected' : 'choice'}>
              <input type="radio" name={group} value={d} checked={props.difficulty === d} onChange={() => props.onDifficulty(d)} />
              <span className="choice-label">{DIFF_INFO[d].label}</span>
              <span className="choice-text">{DIFF_INFO[d].text}</span>
            </label>
          ))}
        </fieldset>
        <div className="actions">
          <button className="primary" data-autofocus onClick={() => props.onNewGame()}>New Game</button>
          <button onClick={props.onInstructions}>How to play</button>
        </div>
        {props.onPrototype && (
          <button className="link" onClick={props.onPrototype}>✦ Visual prototype (Phase 5 preview)</button>
        )}
        <details className="seed">
          <summary>Play a specific map (seed)</summary>
          <div className="seed-row">
            <input
              aria-label="Seed code"
              placeholder="LB-…"
              value={seedText}
              aria-invalid={seedError}
              onChange={(e) => { setSeedText(e.target.value); setSeedError(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter') playSeed(); }}
            />
            <button onClick={playSeed}>Play</button>
          </div>
          {seedError && <p className="error" role="alert">That isn't a valid seed code.</p>}
        </details>
      </div>
    </div>
  );
}

export function Instructions({ onBack }: { onBack(): void }) {
  const ref = useModal<HTMLDivElement>(onBack);
  return (
    <div className="screen" ref={ref} role="dialog" aria-modal="true" aria-label="How to play">
      <div className="card wide">
        <h2>How to play</h2>
        <ul className="rules">
          <li>You have a limited <strong>battery</strong>. The escape pod is somewhere on the ship.</li>
          <li><strong>Entering a different room costs 1</strong>. Walking inside rooms and through corridors is free — corridor length doesn't matter.</li>
          <li><strong>Rescuing an astronaut costs 1</strong>. Walk up to one and press <kbd>E</kbd>. You can skip anyone.</li>
          <li>Going back into a room you've left costs 1 again.</li>
          <li>Reach the escape pod and press <kbd>E</kbd> at its console to launch. If your battery can no longer get you there, the run is lost.</li>
          <li>At 0 battery, doors to other rooms lock. After the run you'll see the best possible result for the same map.</li>
        </ul>
        <table className="controls">
          <tbody>
            <tr><td><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> / arrows</td><td>Move</td></tr>
            <tr><td><kbd>E</kbd> / <kbd>Space</kbd></td><td>Rescue / launch</td></tr>
            <tr><td><kbd>Esc</kbd> / <kbd>P</kbd></td><td>Pause</td></tr>
            <tr><td><kbd>R</kbd></td><td>Restart this map</td></tr>
          </tbody>
        </table>
        <div className="actions"><button className="primary" onClick={onBack}>Back</button></div>
      </div>
    </div>
  );
}

export function PauseMenu(props: { onResume(): void; onRestart(): void; onMainMenu(): void; onInstructions(): void; seedCode: string }) {
  const ref = useModal<HTMLDivElement>(props.onResume);
  return (
    <div className="screen dim" ref={ref} role="dialog" aria-modal="true" aria-label="Paused">
      <div className="card">
        <h2>Paused</h2>
        <div className="actions column">
          <button className="primary" data-autofocus onClick={props.onResume}>Resume</button>
          <button onClick={props.onRestart}>Restart map</button>
          <button onClick={props.onInstructions}>How to play</button>
          <button onClick={props.onMainMenu}>Main menu</button>
        </div>
        <p className="muted">Map {props.seedCode}</p>
      </div>
    </div>
  );
}

const CONFIRM_TEXT: Record<ConfirmAction, { title: string; body: string; ok: string }> = {
  restart: { title: 'Restart this map?', body: 'You start again from the beginning of the same map with a full battery.', ok: 'Restart' },
  mainMenu: { title: 'Return to the main menu?', body: 'This run will be lost.', ok: 'Main menu' },
};

export function ConfirmDialog(props: { action: ConfirmAction; onConfirm(): void; onCancel(): void }) {
  const ref = useModal<HTMLDivElement>(props.onCancel);
  const t = CONFIRM_TEXT[props.action];
  return (
    <div className="screen dim" ref={ref} role="alertdialog" aria-modal="true" aria-label={t.title}>
      <div className="card">
        <h2>{t.title}</h2>
        <p>{t.body}</p>
        <div className="actions">
          <button data-autofocus onClick={props.onCancel}>Cancel</button>
          <button className="primary" onClick={props.onConfirm}>{t.ok}</button>
        </div>
      </div>
    </div>
  );
}

export interface EndStats {
  readonly hud: HudSnapshot;
  /** DP optimum on the same map and battery. */
  readonly bestRescued: number;
  readonly bestRemaining: number;
}

export function EndScreen(props: { outcome: 'victory' | 'gameover'; stats: EndStats; onRestart(): void; onNewGame(): void; onMainMenu(): void }) {
  const ref = useModal<HTMLDivElement>();
  const { hud: h, bestRescued, bestRemaining } = props.stats;
  const won = props.outcome === 'victory';
  const optimal = won && h.rescued === bestRescued && h.battery === bestRemaining;
  return (
    <div className={`screen dim end ${won ? 'won' : 'lost'}`} ref={ref} role="dialog" aria-modal="true" aria-labelledby="end-title">
      <div className="card wide">
        <h2 id="end-title">{won ? 'You escaped!' : 'Stranded'}</h2>
        <p className="lead">
          {won ? `The pod launched with ${h.rescued} of ${h.total} astronauts aboard.`
            : 'The battery can no longer reach the escape pod. Nobody gets home this time.'}
        </p>
        <dl className="stats" data-testid="end-stats">
          <div><dt>Rescued</dt><dd data-testid="end-rescued">{h.rescued} / {h.total}{won ? '' : ' (lost)'}</dd></div>
          <div><dt>Battery used</dt><dd data-testid="end-used">{h.maxBattery - h.battery}</dd></div>
          <div><dt>Battery left</dt><dd data-testid="end-left">{h.battery}</dd></div>
          <div><dt>Rooms entered</dt><dd>{h.transitions}</dd></div>
        </dl>
        <p className="best" data-testid="end-best">
          {optimal ? '★ Optimal! That is the best possible result on this map.'
            : `Best possible on this map: ${bestRescued} rescued with ${bestRemaining} battery left.`}
        </p>
        <div className="actions">
          <button className="primary" data-autofocus onClick={props.onRestart}>Retry this map</button>
          <button onClick={props.onNewGame}>New map</button>
          <button onClick={props.onMainMenu}>Main menu</button>
        </div>
        <p className="muted">Map {h.seedCode}</p>
      </div>
    </div>
  );
}
