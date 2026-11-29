import type { CSSProperties } from 'react';
import type { HudSnapshot } from '../game/hud';
import { themeFor } from '../render/art/palette';
import type { GameSession } from '../game/session';
import { crewSuit, Helmet, Icon, Keycap } from './art';
import { MiniMap } from './ShipMap';

/**
 * The suit's battery pack, as a ship resource: one cell per unit of charge, a big readout,
 * and the cost key underneath. When charge is spent the casing jolts and a cell drains.
 */
export function BatteryMeter({ h }: { h: HudSnapshot }) {
  const state = h.battery === 0 ? 'empty' : h.lowBattery ? 'low' : 'ok';
  return (
    <section className={`hud-battery ${state}`} aria-label="Battery">
      <div className="bp-readout">
        <Icon name="bolt" className="bp-bolt" />
        <span className="bp-num" data-testid="battery">{h.battery}</span>
        <span className="bp-max">/{h.maxBattery}</span>
        {h.lowBattery && <span className="bp-low" role="status"><Icon name="warning" /> Low battery</span>}
      </div>
      <div
        key={h.lastDeduction?.id ?? 0}
        className={`bp-casing${h.lastDeduction ? ' jolt' : ''}${h.reserve !== null ? ' has-reserve' : ''}`}
        role="meter"
        aria-label="Battery"
        aria-valuemin={0}
        aria-valuemax={h.maxBattery}
        aria-valuenow={h.battery}
        aria-valuetext={`${h.battery} of ${h.maxBattery}${h.reserve !== null ? `; ${h.reserve} needed to reach the escape pod` : ''}`}
      >
        <div className="bp-cells" style={{ gridTemplateColumns: `repeat(${h.maxBattery}, 1fr)` }}>
          {Array.from({ length: h.maxBattery }, (_, i) => (
            <span key={i} className={`${i < h.battery ? 'seg on' : i === h.battery && h.lastDeduction ? 'seg drained' : 'seg'}${h.reserve !== null && i < h.reserve ? ' reserved' : ''}`} />
          ))}
          {h.reserve !== null && (
            <span className={`bp-reserve${h.battery <= h.reserve ? ' tight' : ''}`} style={{ left: `${(h.reserve / h.maxBattery) * 100}%` }} data-testid="reserve">
              <span className="bp-reserve-tag">pod {h.reserve}</span>
            </span>
          )}
        </div>
        <span className="bp-nub" />
      </div>
      <div className="bp-key" aria-label="Costs: entering a room 1, rescuing 1, corridors free">
        <span><Icon name="door" /> room <b>−1</b></span>
        <span><Icon name="rescue" /> rescue <b>−1</b></span>
        <span><Icon name="corridor" /> corridor <b className="free">free</b></span>
      </div>
      {h.lastDeduction && (
        <span key={`d${h.lastDeduction.id}`} className={`deduction ${h.lastDeduction.kind}`} aria-hidden="true">
          <Icon name={h.lastDeduction.kind === 'move' ? 'door' : 'rescue'} />
          {h.lastDeduction.kind === 'move' ? '−1 room entry' : '−1 rescue'}
        </span>
      )}
    </section>
  );
}

/** Crew manifest: one helmet per astronaut aboard, lit up in their suit colour once rescued. */
export function CrewManifest({ h }: { h: HudSnapshot }) {
  return (
    <section className="hud-crew" aria-label="Crew">
      <span key={h.rescued} className={h.rescued ? 'crew-flash' : ''} aria-hidden="true" />
      <div className="crew-count">
        <span className="crew-num" data-testid="rescued">{h.rescued}</span>
        <span className="crew-of">/{h.total}</span>
        <span className="crew-word">rescued</span>
      </div>
      <div className={`crew-helmets${h.total > 7 ? ' two-rows' : ''}`}>
        {h.crew.map((saved, id) => <Helmet key={id} suit={crewSuit(id)} saved={saved} />)}
      </div>
      <div className="crew-left"><span data-testid="remaining">{h.remaining}</span> still aboard</div>
    </section>
  );
}

/** The room's sign, in the room's accent colour; turns into an alarm when the pod is lost. */
function RoomSign({ h }: { h: HudSnapshot }) {
  const accent = h.inCorridor ? '#8f949b' : themeFor(h.roomType).accent;
  return (
    <section className={`hud-sign${h.podLost ? ' alarm' : ''}${h.inCorridor ? ' corridor' : ''}`} style={{ '--accent': accent } as CSSProperties} aria-label="Location">
      <div key={h.roomName} className="sign-plate" data-testid="room">{h.roomName}</div>
      <div className="sign-goal" data-testid="objective">
        {h.podLost && <Icon name="warning" />}{h.objective}
      </div>
    </section>
  );
}

export function Hud({ h, session, onOpenMap }: { h: HudSnapshot; session?: GameSession | null; onOpenMap?(): void }) {
  return (
    <div className="hud" data-testid="hud">
      {h.status === 'playing' && (h.podLost || (h.battery <= 1 && h.lowBattery)) && <div className="hud-critical" aria-hidden="true" />}
      <div className="hud-top">
        <BatteryMeter h={h} />
        <RoomSign h={h} />
        <div className="hud-right">
          <CrewManifest h={h} />
          {session && <MiniMap session={session} onOpen={onOpenMap} />}
        </div>
      </div>
      {h.prompt && (
        <div className={`prompt ${h.prompt.kind}${h.prompt.enabled ? '' : ' disabled'}`} data-testid="prompt">
          {h.prompt.enabled ? <Keycap tone="orange" wide>Enter</Keycap> : <Icon name="battery" className="prompt-empty" />}
          <span className="prompt-text">{h.prompt.text}</span>
          {h.prompt.enabled && <span className={`prompt-cost${h.prompt.cost ? '' : ' free'}`}>{h.prompt.cost ? `−${h.prompt.cost}` : 'free'}</span>}
        </div>
      )}
      <div className="hud-keys" aria-hidden="true">
        <span><Keycap>M</Keycap> Map</span>
        <span><Keycap>Esc</Keycap> Pause</span>
        <span><Keycap>R</Keycap> Restart</span>
      </div>
      <div className="sr-only" aria-live="polite">
        Battery {h.battery} of {h.maxBattery}. Rescued {h.rescued} of {h.total}. {h.roomName}. {h.podLost ? 'The escape pod is out of reach.' : ''}
      </div>
    </div>
  );
}
