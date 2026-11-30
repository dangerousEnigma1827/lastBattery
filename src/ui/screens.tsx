import { useEffect, useId, useState, useSyncExternalStore, type ReactNode } from 'react';
import { audio } from '../audio/engine';
import type { ConfirmAction } from '../app/screenMachine';
import { parseSeed } from '../core/rng';
import type { HudSnapshot } from '../game/hud';
import { DIFFICULTIES, type Difficulty } from '../gen/difficulty';
import { drawAstronaut } from '../render/art/astronaut';
import { PLAYER_SUIT } from '../render/art/palette';
import { Arrow, ArtCanvas, AstronautArt, crewSuit, Helmet, Icon, Keycap } from './art';
import { useModal } from './useModal';

const DIFF_INFO: Record<Difficulty, { label: string; text: string; charge: number }> = {
  easy: { label: 'Easy', text: 'A smaller ship and a generous battery. You can save almost everyone.', charge: 3 },
  normal: { label: 'Normal', text: 'You can save most of the crew, not all. Plan your route.', charge: 2 },
  hard: { label: 'Hard', text: 'A big ship, a tight battery and hard choices about who to leave.', charge: 1 },
};

/** A small battery glyph with `charge` of 3 cells lit. */
function ChargeGlyph({ charge }: { charge: number }) {
  return (
    <span className="charge-glyph" aria-hidden="true">
      {[0, 1, 2].map((i) => <i key={i} className={i < charge ? 'on' : ''} />)}
    </span>
  );
}

/** The game's logo: the title set on a battery that is down to its last cell. */
export function Logo() {
  return (
    <h1 className="logo">
      <span className="logo-last">Last</span>
      <span className="logo-battery">Battery</span>
      <span className="logo-cell" aria-hidden="true"><i /><i /><i /><i className="last" /><b /></span>
    </h1>
  );
}

/** Game-style button: a console key with a lip that presses down. */
export function Btn({ children, kind = 'plain', size, ...rest }: { children: ReactNode; kind?: 'plain' | 'primary' | 'danger'; size?: 'big' } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={`btn ${kind}${size ? ` ${size}` : ''}`} {...rest}>
      <span className="btn-face">{children}</span>
    </button>
  );
}

export function DifficultySwitch({ value, onChange }: { value: Difficulty; onChange(d: Difficulty): void }) {
  const group = useId();
  return (
    <fieldset className="diff">
      <legend>Difficulty</legend>
      <div className="diff-slots">
        {DIFFICULTIES.map((d) => (
          <label key={d} className={value === d ? 'diff-slot selected' : 'diff-slot'}>
            <input type="radio" name={group} value={d} checked={value === d} onChange={() => onChange(d)} />
            <ChargeGlyph charge={DIFF_INFO[d].charge} />
            <span className="diff-name">{DIFF_INFO[d].label}</span>
          </label>
        ))}
      </div>
      <p className="diff-text" aria-live="polite">{DIFF_INFO[value].text}</p>
    </fieldset>
  );
}

export function MainMenu(props: {
  difficulty: Difficulty;
  onDifficulty(d: Difficulty): void;
  onNewGame(seed?: bigint): void;
  onInstructions(): void;
  onComputer?(): void;
  onSound?(): void;
}) {
  const ref = useModal<HTMLDivElement>();
  const [seedText, setSeedText] = useState('');
  const [seedError, setSeedError] = useState(false);
  const titleId = useId();
  const playSeed = () => {
    const seed = parseSeed(seedText);
    if (seed === null) setSeedError(true);
    else props.onNewGame(seed);
  };
  return (
    <div className="screen menu-screen" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="menu-scrim" aria-hidden="true" />
      {props.onSound && <SoundButton onClick={props.onSound} />}
      <div className="menu-col">
        <div id={titleId}><Logo /></div>
        <p className="menu-tag">The ship is going dark and your suit holds its last charged battery. Save who you can, then reach the escape pod.</p>
        <DifficultySwitch value={props.difficulty} onChange={props.onDifficulty} />
        <div className="menu-actions">
          <Btn kind="primary" size="big" data-autofocus onClick={() => props.onNewGame()}>New game</Btn>
          <div className="menu-pair">
            <Btn onClick={props.onInstructions}>How to play</Btn>
            {props.onComputer && <Btn onClick={props.onComputer}><Icon name="bolt" />The DP Approach</Btn>}
          </div>
        </div>
        <p className="menu-dp"><b>Built on Dynamic Programming:</b> a DP solver finds the optimal result for every ship, then compares your route with the optimal route.</p>
        <div className="menu-foot">
          <details className="seed">
          <summary>Play a specific map</summary>
          <div className="seed-row">
            <input
              aria-label="Map code"
              placeholder="LB-…"
              spellCheck={false}
              value={seedText}
              aria-invalid={seedError}
              onChange={(e) => { setSeedText(e.target.value); setSeedError(false); }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); playSeed(); } }} // consume it: it must not also press the next screen's button
            />
            <Btn onClick={playSeed}>Play</Btn>
          </div>
          {seedError && <p className="error" role="alert">That isn't a map code. Codes look like LB-2LJGTN9A21MVG.</p>}
          </details>
        </div>
      </div>
    </div>
  );
}

/** Speaker button (main menu corner): opens Sound settings; shows when muted. */
function SoundButton({ onClick }: { onClick(): void }) {
  const muted = useSyncExternalStore((fn) => audio.subscribe(fn), () => audio.getSettings().muted);
  return (
    <button className="sound-corner" onClick={onClick} aria-label={muted ? 'Sound settings (muted)' : 'Sound settings'}>
      <Icon name={muted ? 'muted' : 'sound'} /><span>Sound</span>
    </button>
  );
}

/** A plate: the ivory hull panel every overlay is built from. */
function Plate({ className, title, meta, children, titleId }: { className?: string; title: ReactNode; meta?: ReactNode; children: ReactNode; titleId?: string }) {
  return (
    <div className={`plate ${className ?? ''}`}>
      <header className="plate-head">
        <h2 id={titleId}>{title}</h2>
        {meta && <span className="plate-meta">{meta}</span>}
      </header>
      {children}
    </div>
  );
}

/** Rooms-and-corridor diagram for How to play. */
function RoomsDiagram() {
  return (
    <svg className="rooms-diagram" viewBox="0 0 320 132" role="img" aria-label="Walking from one room through a corridor into another costs 1 battery at the door; the corridor is free">
      <rect x="6" y="14" width="96" height="100" rx="4" fill="#dcece6" stroke="#46434a" strokeWidth="5" />
      <rect x="218" y="14" width="96" height="100" rx="4" fill="#b68a60" stroke="#46434a" strokeWidth="5" />
      <rect x="102" y="50" width="116" height="28" fill="#8f949b" />
      <path d="M102 50h116M102 78h116" stroke="#46434a" strokeWidth="5" />
      <path d="M108 64h104" stroke="#6b7077" strokeWidth="3" strokeDasharray="3 5" />
      <path d="M52 76 C 70 64, 90 64, 112 64 L 206 64 C 232 64, 250 64, 266 78" fill="none" stroke="#e2701d" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 9" />
      <path d="M260 70l9 9-12 2" fill="none" stroke="#e2701d" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      <g transform="translate(160 36)">
        <rect x="-26" y="-13" width="52" height="24" rx="12" fill="#2a9d8f" />
        <text x="0" y="4" textAnchor="middle" className="dg-chip">free</text>
      </g>
      <g transform="translate(218 64)">
        <circle r="17" fill="#e3a72f" stroke="#2b2830" strokeWidth="3" />
        <text x="0" y="6" textAnchor="middle" className="dg-cost">−1</text>
      </g>
      <text x="54" y="104" textAnchor="middle" className="dg-label">Room A</text>
      <text x="266" y="104" textAnchor="middle" className="dg-label">Room B</text>
    </svg>
  );
}

/** Escape pod hatch and console for How to play. */
function PodArt() {
  return (
    <svg className="pod-art" viewBox="0 0 150 120" aria-hidden="true">
      <rect x="4" y="6" width="142" height="74" rx="4" fill="#ebe4d6" stroke="#46434a" strokeWidth="4" />
      <circle cx="75" cy="43" r="31" fill="#2b2830" />
      <circle cx="75" cy="43" r="31" fill="none" stroke="#e3a72f" strokeWidth="7" strokeDasharray="9 7" />
      <circle cx="75" cy="43" r="19" fill="#b7bdc4" stroke="#46434a" strokeWidth="3" />
      <circle cx="75" cy="43" r="7" fill="#e2701d" />
      <rect x="44" y="84" width="62" height="30" rx="4" fill="#f5f2ea" stroke="#46434a" strokeWidth="3" />
      <rect x="52" y="90" width="30" height="10" rx="2" fill="#2b2830" />
      <circle cx="94" cy="95" r="5" fill="#d64545" />
    </svg>
  );
}

export function Instructions({ onBack, onComputer }: { onBack(): void; onComputer?(): void }) {
  const ref = useModal<HTMLDivElement>(onBack);
  const titleId = useId();
  return (
    <div className="screen dim" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <Plate className="howto" title="How to play" titleId={titleId} meta={<Btn data-autofocus onClick={onBack}>Back</Btn>}>
        <div className="howto-body" tabIndex={0} aria-label="How to play">
        <div className="howto-grid">
          <figure className="howto-panel">
            <div className="howto-art move-art">
              <div className="key-cluster" aria-label="W A S D keys">
                <Keycap>W</Keycap><Keycap>A</Keycap><Keycap>S</Keycap><Keycap>D</Keycap>
              </div>
              <AstronautArt className="howto-astro" walking facing="right" battery={0.8} />
              <div className="key-cluster" aria-label="Arrow keys">
                <Keycap label="Up"><Arrow dir="up" /></Keycap><Keycap label="Left"><Arrow dir="left" /></Keycap>
                <Keycap label="Down"><Arrow dir="down" /></Keycap><Keycap label="Right"><Arrow dir="right" /></Keycap>
              </div>
            </div>
            <figcaption><h3>Walk the ship</h3><p>Move with WASD or the arrow keys. Hold two keys to move diagonally.</p></figcaption>
          </figure>

          <figure className="howto-panel">
            <div className="howto-art rescue-art">
              <AstronautArt className="howto-astro" facing="right" battery={0.6} />
              <div className="rescue-bubble"><Keycap tone="orange" wide>Enter</Keycap><span className="cost-chip">−1</span></div>
              <AstronautArt className="howto-astro" suit={crewSuit(0)} waving facing="left" />
            </div>
            <figcaption><h3>Rescue the crew</h3><p>Stand next to a waving astronaut and press <Keycap wide>Enter</Keycap>. Rescuing an astronaut costs 1 battery. You can leave anyone behind.</p></figcaption>
          </figure>

          <figure className="howto-panel">
            <div className="howto-art"><RoomsDiagram /></div>
            <figcaption><h3>Rooms cost, corridors don't</h3><p>Entering a different room costs 1. Walking inside rooms and through corridors is free, however long the corridor. Going back into a room costs 1 again.</p></figcaption>
          </figure>

          <figure className="howto-panel">
            <div className="howto-art pod-row"><PodArt /><div className="rescue-bubble"><Keycap tone="orange" wide>Enter</Keycap><span className="cost-chip free">free</span></div></div>
            <figcaption><h3>Launch the escape pod</h3><p>Reach the escape pod and press <Keycap wide>Enter</Keycap> at its console. If the pod falls out of reach you can still save crew, but the run ends when your battery runs out.</p></figcaption>
          </figure>
        </div>
        {onComputer && (
          <div className="howto-dp">
            <Icon name="bolt" />
            <p><b>The DP Approach:</b> Dynamic Programming finds the optimal result for every ship. After each run, the DP Analysis shows where your route and the optimal route split.</p>
            <Btn onClick={onComputer}>See how DP works</Btn>
          </div>
        )}
        <footer className="howto-keys">
          <span><Keycap wide>Enter</Keycap> Rescue or launch</span>
          <span><Keycap wide>Esc</Keycap><Keycap>P</Keycap> Pause</span>
          <span><Keycap>M</Keycap> Ship map</span>
          <span><Keycap>R</Keycap> Restart the map</span>
        </footer>
        </div>
      </Plate>
    </div>
  );
}

export function PauseMenu(props: { onResume(): void; onRestart(): void; onMainMenu(): void; onInstructions(): void; onMap?(): void; onSound?(): void; seedCode: string; hud?: HudSnapshot }) {
  const ref = useModal<HTMLDivElement>(props.onResume);
  const titleId = useId();
  const h = props.hud;
  return (
    <div className="screen dim" ref={ref} role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <Plate className="pause" title="Paused" titleId={titleId}>
        <div className="pause-body">
          <nav className="menu-stack" aria-label="Pause menu">
            <Btn kind="primary" data-autofocus onClick={props.onResume}>Resume</Btn>
            {props.onMap && <Btn onClick={props.onMap}>Ship map</Btn>}
            <Btn onClick={props.onRestart}>Restart map</Btn>
            <Btn onClick={props.onInstructions}>How to play</Btn>
            {props.onSound && <Btn onClick={props.onSound}>Sound</Btn>}
            <Btn onClick={props.onMainMenu}>Main menu</Btn>
          </nav>
          {h && (
            <aside className="pause-status" aria-label="This run">
              <div className="ps-row"><Icon name="bolt" /><b>{h.battery}</b><span>/{h.maxBattery} battery</span></div>
              <div className="ps-row"><Icon name="rescue" /><b>{h.rescued}</b><span>/{h.total} rescued</span></div>
              <div className="ps-row"><Icon name="door" /><b>{h.transitions}</b><span>rooms entered</span></div>
              <div className="ps-where">{h.roomName}</div>
            </aside>
          )}
        </div>
        <p className="plate-foot">Map {props.seedCode}</p>
      </Plate>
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
  const titleId = useId();
  return (
    <div className="screen dim" ref={ref} role="alertdialog" aria-modal="true" aria-labelledby={titleId}>
      <Plate className="confirm" title={<><Icon name="warning" className="confirm-icon" />{t.title}</>} titleId={titleId}>
        <p className="confirm-body">{t.body}</p>
        <div className="confirm-actions">
          <Btn data-autofocus onClick={props.onCancel}>Cancel</Btn>
          <Btn kind="danger" onClick={props.onConfirm}>{t.ok}</Btn>
        </div>
      </Plate>
    </div>
  );
}

export interface EndStats {
  readonly hud: HudSnapshot;
  /** DP optimum on the same map and battery. */
  readonly bestRescued: number;
  readonly bestRemaining: number;
}

/** Victory: the pod streaks away. Game over: the player alone in the dark, pack empty. */
function EndArt({ won }: { won: boolean }) {
  return (
    <ArtCanvas
      className="end-art"
      animate
      draw={(ctx, w, h, t) => {
        ctx.fillStyle = '#120d22'; ctx.fillRect(0, 0, w, h);
        for (let i = 0; i < 60; i++) {
          const sx = ((i * 97.3 + (won ? t * (20 + (i % 5) * 12) : t * 3)) % (w + 20)) - 10;
          const sy = (i * 53.7) % h;
          ctx.fillStyle = `rgba(243,236,255,${0.25 + (i % 4) * 0.15})`;
          ctx.fillRect(w - sx, sy, i % 7 === 0 ? 2 : 1, i % 7 === 0 ? 2 : 1);
        }
        if (won) {
          const px = w * 0.5 + Math.sin(t * 1.3) * 6, py = h * 0.52 + Math.cos(t * 1.7) * 4;
          const L = Math.min(w * 0.3, h * 1.1), R = L * 0.22;
          // Speed lines behind the pod.
          ctx.strokeStyle = 'rgba(243,236,255,0.35)'; ctx.lineWidth = 2; ctx.lineCap = 'round';
          for (let i = 0; i < 7; i++) {
            const off = ((t * 260 + i * 83) % (w * 0.6));
            const ly = py + (i - 3) * R * 0.55 + R * 0.6;
            ctx.beginPath(); ctx.moveTo(px - L * 0.55 - off, ly + off * 0.36); ctx.lineTo(px - L * 0.55 - off - 30, ly + off * 0.36 + 11); ctx.stroke();
          }
          ctx.save(); ctx.translate(px, py); ctx.rotate(-0.35);
          for (let i = 0; i < 3; i++) {
            const fl = L * (0.55 + 0.12 * Math.sin(t * 22 + i * 2));
            const g = ctx.createLinearGradient(-L / 2, 0, -L / 2 - fl, 0);
            g.addColorStop(0, ['rgba(255,246,214,0.98)', 'rgba(255,180,70,0.85)', 'rgba(255,110,30,0.6)'][i]!); g.addColorStop(1, 'rgba(255,90,20,0)');
            ctx.fillStyle = g;
            const sp = R * (0.75 - i * 0.18);
            ctx.beginPath(); ctx.moveTo(-L / 2 + 4, -sp); ctx.quadraticCurveTo(-L / 2 - fl * 0.4, -sp * 0.8, -L / 2 - fl, 0); ctx.quadraticCurveTo(-L / 2 - fl * 0.4, sp * 0.8, -L / 2 + 4, sp); ctx.fill();
          }
          ctx.strokeStyle = '#2b2830'; ctx.lineWidth = 3; ctx.lineJoin = 'round';
          // Fins.
          ctx.fillStyle = '#c25c14';
          for (const sgn of [-1, 1]) { ctx.beginPath(); ctx.moveTo(-L * 0.42, sgn * R * 0.8); ctx.lineTo(-L * 0.58, sgn * R * 1.5); ctx.lineTo(-L * 0.2, sgn * R * 0.9); ctx.closePath(); ctx.fill(); ctx.stroke(); }
          // Hull: ivory with a light band on top, nose cone in steel.
          const hg = ctx.createLinearGradient(0, -R, 0, R);
          hg.addColorStop(0, '#fbf7ee'); hg.addColorStop(0.55, '#ebe4d6'); hg.addColorStop(1, '#b8ae9b');
          ctx.fillStyle = hg;
          ctx.beginPath(); ctx.moveTo(-L / 2, -R); ctx.lineTo(L * 0.18, -R); ctx.quadraticCurveTo(L / 2, -R, L / 2, 0); ctx.quadraticCurveTo(L / 2, R, L * 0.18, R); ctx.lineTo(-L / 2, R); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.save(); ctx.clip();
          ctx.fillStyle = '#6d6971'; ctx.fillRect(L * 0.3, -R, L * 0.3, R * 2);
          ctx.fillStyle = '#e2701d'; ctx.fillRect(-L * 0.36, -R, L * 0.1, R * 2);
          ctx.fillStyle = '#e3a72f'; ctx.fillRect(-L * 0.5, -R, L * 0.05, R * 2);
          ctx.strokeStyle = 'rgba(43,40,48,0.35)'; ctx.lineWidth = 1.5;
          for (const sx of [-0.12, 0.3]) { ctx.beginPath(); ctx.moveTo(L * sx, -R); ctx.lineTo(L * sx, R); ctx.stroke(); }
          ctx.restore();
          // Windows with the rescued crew's faces lit behind them.
          for (let i = 0; i < 3; i++) {
            const wx = L * (-0.16 + i * 0.13);
            ctx.fillStyle = '#2b2830'; ctx.beginPath(); ctx.arc(wx, -R * 0.05, R * 0.34, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#ffc766'; ctx.beginPath(); ctx.arc(wx, -R * 0.05, R * 0.23, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.arc(wx - R * 0.08, -R * 0.14, R * 0.07, 0, Math.PI * 2); ctx.fill();
          }
          ctx.restore();
        } else {
          const k = h / 34;
          const glow = ctx.createRadialGradient(w / 2, h * 0.55, 0, w / 2, h * 0.55, h * 0.7);
          const flicker = 0.18 + 0.06 * Math.sin(t * 13) * Math.sin(t * 3.1);
          glow.addColorStop(0, `rgba(214,69,69,${flicker})`); glow.addColorStop(1, 'rgba(214,69,69,0)');
          ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
          drawAstronaut(ctx, w / 2, h * 0.9, k, PLAYER_SUIT, { facing: 'down', walkPhase: 0, walkBlend: 0, time: t * 0.4, waving: false, battery: 0, lift: 0 });
        }
      }}
    />
  );
}

/** Seconds the result screen shows before the DP Analysis opens by itself. */
export const AUTO_DEBRIEF_SECONDS = 4;

export function EndScreen(props: {
  outcome: 'victory' | 'gameover'; stats: EndStats; onRestart(): void; onNewGame(): void; onMainMenu(): void;
  onDebrief?(): void; autoDebrief?: boolean; onAutoDebrief?(): void;
}) {
  const ref = useModal<HTMLDivElement>();
  const [left, setLeft] = useState(AUTO_DEBRIEF_SECONDS);
  const auto = props.autoDebrief && props.onAutoDebrief;
  useEffect(() => {
    if (!auto) return;
    const id = setInterval(() => setLeft((n) => n - 1), 1000);
    return () => clearInterval(id);
  }, [auto]);
  useEffect(() => { if (auto && left <= 0) props.onAutoDebrief!(); }, [auto, left]); // eslint-disable-line react-hooks/exhaustive-deps
  const { hud: h, bestRescued, bestRemaining } = props.stats;
  const won = props.outcome === 'victory';
  const optimal = won && h.rescued === bestRescued && h.battery === bestRemaining;
  return (
    <div className={`screen dim end ${won ? 'won' : 'lost'}`} ref={ref} role="dialog" aria-modal="true" aria-labelledby="end-title">
      <Plate className="end-plate" title={<span id="end-title">{won ? 'You escaped!' : 'Battery depleted'}</span>}>
        <div className="end-grid">
          <div className="end-visual">
            <EndArt won={won} />
            <div className="end-crew" aria-label={`${h.rescued} of ${h.total} rescued`}>
              {h.crew.map((saved, id) => <Helmet key={id} suit={crewSuit(id)} saved={saved} />)}
            </div>
          </div>
          <div className="end-info">
            <p className="end-lead">
              {won ? `The pod launched with ${h.rescued} of ${h.total} astronauts beamed aboard.`
                : `Your pack ran dry with the escape pod out of reach. ${h.rescued ? `The ${h.rescued} you beamed out are safe.` : 'Nobody was beamed out.'}`}
            </p>
            <dl className="end-stats" data-testid="end-stats">
              <div><dt>Rescued</dt><dd data-testid="end-rescued">{h.rescued} / {h.total}</dd></div>
              <div><dt>Battery used</dt><dd data-testid="end-used">{h.maxBattery - h.battery}</dd></div>
              <div><dt>Battery left</dt><dd data-testid="end-left">{h.battery}</dd></div>
              <div><dt>Rooms entered</dt><dd>{h.transitions}</dd></div>
            </dl>
            <div className={`end-best${optimal ? ' optimal' : ''}`}>
              {optimal && <span className="stamp" aria-hidden="true"><Icon name="star" />Optimal</span>}
              <p data-testid="end-best">
                {optimal ? 'Optimal! You matched the best possible result on this map.'
                  : `Maximum achievable (DP): ${bestRescued} rescued with ${bestRemaining} battery left.`}
              </p>
            </div>
          </div>
        </div>
        {props.onDebrief && (
          <button className={`debrief-cta${auto ? ' counting' : ''}`} data-autofocus onClick={auto ? props.onAutoDebrief : props.onDebrief}
            style={auto ? ({ '--auto': `${AUTO_DEBRIEF_SECONDS}s` } as React.CSSProperties) : undefined}>
            <span className="cta-title"><Icon name="bolt" /><span className="t-long">Dynamic Programming Analysis</span><span className="t-short" aria-hidden="true">DP Analysis</span>{auto && <span className="cta-count" aria-live="polite">opens in {Math.max(0, left)} s</span>}</span>
            <span className="cta-text">Your Route against the Optimal Route (DP), and the decisions the DP solver found costly.</span>
            {auto && <span className="cta-bar" aria-hidden="true" />}
          </button>
        )}
        <div className="end-actions">
          <Btn kind="primary" data-autofocus={!props.onDebrief || undefined} onClick={props.onRestart} title="Retry this map from the start"><Icon name="restart" />Retry this map</Btn>
          <Btn onClick={props.onNewGame}>New map</Btn>
          <Btn onClick={props.onMainMenu}>Main menu</Btn>
        </div>
        <p className="plate-foot">Map {h.seedCode}</p>
      </Plate>
    </div>
  );
}
