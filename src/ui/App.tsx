import { useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { appReducer, initialAppState, simulationRuns, type RunConfig } from '../app/screenMachine';
import { loadDifficulty, saveDifficulty } from '../app/settings';
import { GameController } from '../game/controller';
import type { HudSnapshot } from '../game/hud';
import type { Difficulty } from '../gen/difficulty';
import { newSeed } from '../gen/generate';
import { Hud } from './Hud';
import { ConfirmDialog, EndScreen, Instructions, MainMenu, PauseMenu } from './screens';
import { Airlock, ShipBackdrop } from './art';
import { ShipMap } from './ShipMap';
import { Debrief } from './Debrief';
import { ShipsComputer } from './Computer';
import { SoundSettings } from './SoundSettings';
import { audio } from '../audio/engine';

/** One finished run = one automatic debrief (so "Back" to the result screen doesn't bounce). */
const runKey = (r: RunConfig | null) => (r ? `${r.seed}|${r.difficulty}|${r.attempt}` : '');

const noSub = () => () => {};
const noSnap = () => null;

export function App() {
  const [state, dispatch] = useReducer(appReducer, initialAppState);
  const [difficulty, setDifficulty] = useState<Difficulty>(loadDifficulty);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [controller, setController] = useState<GameController | null>(null);
  const running = simulationRuns(state);

  // One controller for the app's lifetime (re-created only if the canvas is).
  useEffect(() => {
    const c = new GameController(canvasRef.current!, {
      onEnded: (outcome) => dispatch({ type: 'RUN_ENDED', outcome }),
      onPauseRequest: () => dispatch({ type: 'PAUSE' }),
      onRestartRequest: () => dispatch({ type: 'REQUEST', action: 'restart' }),
      onMapRequest: () => dispatch({ type: 'OPEN_MAP' }),
    });
    if (new URLSearchParams(location.search).get('renderer') === 'greybox') c.renderer = 'greybox'; // debug view
    setController(c);
    if (import.meta.env.DEV) (window as unknown as { __lastBattery: unknown }).__lastBattery = { controller: c, audio, get state() { return stateRef.current; } };
    return () => c.destroy();
  }, []);

  const debriefSeen = useRef(new Set<string>());

  // Audio may only start after a user gesture (browser autoplay rules): unlock on the first one.
  useEffect(() => {
    const unlock = () => audio.unlock();
    addEventListener('pointerdown', unlock, true);
    addEventListener('keydown', unlock, true);
    return () => { removeEventListener('pointerdown', unlock, true); removeEventListener('keydown', unlock, true); };
  }, []);
  const stateRef = useRef(state);
  stateRef.current = state;

  // (Re)build the map whenever the run changes: new game, new map, or restart (attempt bump).
  const run: RunConfig | null = state.run;
  useEffect(() => {
    if (controller && run) controller.start(run);
  }, [controller, run?.seed, run?.difficulty, run?.attempt, run?.prototype]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    controller?.setRunning(running);
  }, [controller, running]);

  const hud = useSyncExternalStore<HudSnapshot | null>(controller?.subscribe ?? noSub, controller?.getSnapshot ?? noSnap);

  const chooseDifficulty = (d: Difficulty) => {
    setDifficulty(d);
    saveDifficulty(d);
  };
  const newGame = (seed: bigint = newSeed(), d: Difficulty = difficulty) => dispatch({ type: 'NEW_GAME', seed, difficulty: d });
  const scr = state.screen;
  const session = controller?.getSession();

  return (
    <div className="app">
      <canvas ref={canvasRef} className={state.run ? 'game' : 'game hidden'} tabIndex={0} aria-label="Spaceship view" />
      {!state.run && <ShipBackdrop />}
      {state.run && hud && <Hud h={hud} session={session} onOpenMap={scr.name === 'playing' ? () => dispatch({ type: 'OPEN_MAP' }) : undefined} />}
      {state.run && <Airlock key={`${state.run.seed}-${state.run.difficulty}-${state.run.attempt}`} />}

      {scr.name === 'menu' && (
        <MainMenu
          difficulty={difficulty}
          onDifficulty={chooseDifficulty}
          onNewGame={(seed) => newGame(seed)}
          onInstructions={() => dispatch({ type: 'OPEN_INSTRUCTIONS' })}
          onComputer={() => dispatch({ type: 'OPEN_COMPUTER' })}
          onSound={() => dispatch({ type: 'OPEN_SOUND' })}
          onPrototype={import.meta.env.DEV ? () => dispatch({ type: 'NEW_GAME', seed: 0n, difficulty: 'easy', prototype: true }) : undefined}
        />
      )}
      {scr.name === 'instructions' && <Instructions onBack={() => dispatch({ type: 'BACK' })} onComputer={() => dispatch({ type: 'OPEN_COMPUTER' })} />}
      {scr.name === 'computer' && <ShipsComputer onBack={() => dispatch({ type: 'BACK' })} />}
      {scr.name === 'sound' && <SoundSettings onBack={() => dispatch({ type: 'BACK' })} />}
      {scr.name === 'paused' && hud && (
        <PauseMenu
          seedCode={hud.seedCode}
          hud={hud}
          onResume={() => dispatch({ type: 'RESUME' })}
          onRestart={() => dispatch({ type: 'REQUEST', action: 'restart' })}
          onMainMenu={() => dispatch({ type: 'REQUEST', action: 'mainMenu' })}
          onInstructions={() => dispatch({ type: 'OPEN_INSTRUCTIONS' })}
          onMap={() => dispatch({ type: 'OPEN_MAP' })}
          onSound={() => dispatch({ type: 'OPEN_SOUND' })}
        />
      )}
      {scr.name === 'map' && session && <ShipMap session={session} onClose={() => dispatch({ type: 'BACK' })} />}
      {scr.name === 'confirm' && (
        <ConfirmDialog action={scr.action} onConfirm={() => dispatch({ type: 'CONFIRM' })} onCancel={() => dispatch({ type: 'CANCEL' })} />
      )}
      {(scr.name === 'victory' || scr.name === 'gameover') && hud && session && (
        <EndScreen
          outcome={scr.name}
          stats={{ hud, bestRescued: session.map.solution.rescued, bestRemaining: session.map.solution.remaining }}
          onRestart={() => dispatch({ type: 'RESTART' })}
          onNewGame={() => newGame(newSeed(), state.run!.difficulty)}
          onMainMenu={() => dispatch({ type: 'MAIN_MENU' })}
          onDebrief={state.run?.prototype ? undefined : () => dispatch({ type: 'OPEN_DEBRIEF' })}
          autoDebrief={!state.run?.prototype && !debriefSeen.current.has(runKey(state.run))}
          onAutoDebrief={() => { debriefSeen.current.add(runKey(state.run)); dispatch({ type: 'OPEN_DEBRIEF' }); }}
        />
      )}
      {scr.name === 'debrief' && session && (
        <Debrief
          session={session}
          onBack={() => dispatch({ type: 'BACK' })}
          onRestart={() => dispatch({ type: 'RESTART' })}
          onNewGame={() => newGame(newSeed(), state.run!.difficulty)}
          onMainMenu={() => dispatch({ type: 'MAIN_MENU' })}
          onComputer={() => dispatch({ type: 'OPEN_COMPUTER' })}
        />
      )}
    </div>
  );
}
