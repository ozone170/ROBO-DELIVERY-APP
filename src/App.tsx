import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Cpu,
  Gamepad2,
  Gauge,
  Hand,
  Minus,
  Moon,
  Navigation,
  OctagonAlert,
  Plug,
  PlugZap,
  Plus,
  Route,
  Sun,
  Unplug,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ConnectModal } from './components/ConnectModal';
import { DPad, type DriveDirection } from './components/DPad';
import { SerialLog, type SerialLogEntry } from './components/SerialLog';
import {
  type ConnectionStatus,
  type RobotCommand,
  type RobotDevice,
  RobotTransportService,
  type TransportMode,
} from './services/robotTransport';
import { playStopAlertBeep, unlockAlertAudio } from './utils/alertAudio';

type RobotMode = 'MANUAL' | 'AUTO';
type LaneMode = 'YELLOW' | 'DARK';

const KEY_TO_DIRECTION: Record<string, DriveDirection> = {
  w: 'F',
  arrowup: 'F',
  s: 'B',
  arrowdown: 'B',
  a: 'L',
  arrowleft: 'L',
  d: 'R',
  arrowright: 'R',
};

function formatTime(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

interface SpeedControlProps {
  label: string;
  speed: number;
  disabled: boolean;
  accentClass: string;
  compact?: boolean;
  onStep: (cmd: '+' | '-') => void;
}

function SpeedControl({
  label,
  speed,
  disabled,
  accentClass,
  compact = false,
  onStep,
}: SpeedControlProps) {
  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/85 px-3.5 ${
        compact ? 'py-2' : 'py-2.5'
      }`}
    >
      <div className="flex items-center gap-2.5">
        <Gauge className={`${compact ? 'w-4 h-4' : 'w-5 h-5'} ${accentClass}`} />
        {compact ? (
          <div className="flex items-baseline gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              {label}
            </span>
            <span className="text-base font-black font-mono text-white">{speed}</span>
          </div>
        ) : (
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">{label}</p>
            <p className="text-lg font-black font-mono text-white leading-tight">{speed}</p>
          </div>
        )}
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onStep('-')}
          aria-label="Decrease speed (-)"
          className={`flex items-center justify-center rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-100 font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            compact ? 'w-10 h-9' : 'w-11 h-10'
          }`}
        >
          <Minus className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onStep('+')}
          aria-label="Increase speed (+)"
          className={`flex items-center justify-center rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-100 font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            compact ? 'w-10 h-9' : 'w-11 h-10'
          }`}
        >
          <Plus className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function App() {
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [transportMode, setTransportMode] = useState<TransportMode>('none');
  const [connectedDevice, setConnectedDevice] = useState<RobotDevice | null>(null);

  const [robotMode, setRobotMode] = useState<RobotMode>('MANUAL');
  const [lane, setLane] = useState<LaneMode>('YELLOW');
  const [speed, setSpeed] = useState<number>(90);
  const [muted, setMuted] = useState<boolean>(false);

  const [activeDirection, setActiveDirection] = useState<DriveDirection | null>(null);
  const [stopAlertVisible, setStopAlertVisible] = useState<boolean>(false);
  const [connectModalOpen, setConnectModalOpen] = useState<boolean>(false);
  const [serialOpen, setSerialOpen] = useState<boolean>(false);
  const [serialEntries, setSerialEntries] = useState<SerialLogEntry[]>([]);
  const [toastError, setToastError] = useState<string | null>(null);

  const nextLogId = useRef(1);
  const activeDriveRef = useRef<DriveDirection | null>(null);
  const activeKeyRef = useRef<string | null>(null);
  const mutedRef = useRef<boolean>(muted);
  const statusRef = useRef<ConnectionStatus>(status);
  const robotModeRef = useRef<RobotMode>(robotMode);

  mutedRef.current = muted;
  statusRef.current = status;
  robotModeRef.current = robotMode;

  const appendLog = useCallback((direction: 'TX' | 'RX' | 'SYS', text: string) => {
    setSerialEntries((prev) => {
      const next = [
        ...prev,
        {
          id: nextLogId.current++,
          timestamp: formatTime(),
          direction,
          text,
        },
      ];
      return next.length > 200 ? next.slice(next.length - 200) : next;
    });
  }, []);

  const showNotice = useCallback((msg: string) => {
    setToastError(msg);
  }, []);

  useEffect(() => {
    if (!toastError) return;
    const timer = window.setTimeout(() => setToastError(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toastError]);

  const handleIncomingLine = useCallback((line: string) => {
    if (line.includes('ALERT:STOPPED')) {
      setRobotMode('MANUAL');
      setStopAlertVisible(true);
      activeDriveRef.current = null;
      activeKeyRef.current = null;
      setActiveDirection(null);

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate([300, 100, 300]);
      }
      void playStopAlertBeep(mutedRef.current);
    }

    const speedMatch = line.match(/SPEED\s*:\s*(\d+)/i);
    if (speedMatch) {
      const parsed = Number.parseInt(speedMatch[1], 10);
      if (!Number.isNaN(parsed)) {
        setSpeed(parsed);
      }
    }

    if (line.includes('STATUS:AUTO_DELIVERY') || line.includes('MODE:AUTO')) {
      setRobotMode('AUTO');
      activeDriveRef.current = null;
      activeKeyRef.current = null;
      setActiveDirection(null);
    } else if (line.includes('STATUS:MANUAL') || line.includes('MODE:MANUAL')) {
      setRobotMode('MANUAL');
    }

    if (line.includes('LANE:YELLOW_LIGHT') || line.includes('LANE:YELLOW')) {
      setLane('YELLOW');
    } else if (line.includes('LANE:DARK')) {
      setLane('DARK');
    }
  }, []);

  const transport = useMemo(
    () =>
      new RobotTransportService({
        onStatusChange: (nextStatus, nextMode, nextDevice) => {
          setStatus(nextStatus);
          setTransportMode(nextMode);
          setConnectedDevice(nextDevice);
          if (nextStatus === 'disconnected') {
            activeDriveRef.current = null;
            activeKeyRef.current = null;
            setActiveDirection(null);
          }
        },
        onLine: handleIncomingLine,
        onLog: appendLog,
        onError: showNotice,
      }),
    [appendLog, handleIncomingLine, showNotice]
  );

  // Unlock audio on any first interaction so WebView audio alerts play reliably
  useEffect(() => {
    const unlock = () => unlockAlertAudio();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Cleanup active connections on unmount
  useEffect(() => {
    return () => {
      void transport.disconnect(true);
    };
  }, [transport]);

  const sendCommand = useCallback(
    (cmd: RobotCommand) => {
      if (statusRef.current !== 'connected') {
        showNotice('Not connected. Tap Connect or enable Demo mode.');
        return;
      }
      void transport.sendCommand(cmd);
    },
    [showNotice, transport]
  );

  const startDrive = useCallback(
    (dir: DriveDirection) => {
      unlockAlertAudio();
      if (robotModeRef.current !== 'MANUAL') return;
      if (statusRef.current !== 'connected') {
        showNotice('Not connected. Tap Connect or enable Demo mode.');
        return;
      }
      if (activeDriveRef.current === dir) return;
      activeDriveRef.current = dir;
      setActiveDirection(dir);
      void transport.sendCommand(dir);
    },
    [showNotice, transport]
  );

  const stopDrive = useCallback(() => {
    if (activeDriveRef.current === null) return;
    activeDriveRef.current = null;
    activeKeyRef.current = null;
    setActiveDirection(null);
    if (statusRef.current === 'connected') {
      void transport.sendCommand('S');
    }
  }, [transport]);

  const immediateStop = useCallback(() => {
    unlockAlertAudio();
    activeDriveRef.current = null;
    activeKeyRef.current = null;
    setActiveDirection(null);
    sendCommand('S');
  }, [sendCommand]);

  // Safety stop when pointer lifts outside a D-pad button
  useEffect(() => {
    if (!activeDirection) return;
    const handleGlobalRelease = () => {
      stopDrive();
    };
    window.addEventListener('pointerup', handleGlobalRelease);
    window.addEventListener('pointercancel', handleGlobalRelease);
    return () => {
      window.removeEventListener('pointerup', handleGlobalRelease);
      window.removeEventListener('pointercancel', handleGlobalRelease);
    };
  }, [activeDirection, stopDrive]);

  // Safety stop if app goes to background or loses window focus while driving manually
  useEffect(() => {
    const handleSafetyStop = () => {
      const wasDriving = activeDriveRef.current !== null;
      if (wasDriving || (statusRef.current === 'connected' && robotModeRef.current === 'MANUAL')) {
        activeDriveRef.current = null;
        activeKeyRef.current = null;
        setActiveDirection(null);
        if (statusRef.current === 'connected') {
          void transport.sendCommand('S');
        }
      }
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        handleSafetyStop();
      }
    };

    window.addEventListener('blur', handleSafetyStop);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('blur', handleSafetyStop);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [transport]);

  // Desktop keyboard WASD / Arrow keys (Manual mode) + Space emergency stop (both modes)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (connectModalOpen || e.metaKey || e.ctrlKey || e.altKey) return;

      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) {
          immediateStop();
        }
        return;
      }

      if (robotModeRef.current !== 'MANUAL') return;

      const key = e.key.toLowerCase();
      const dir = KEY_TO_DIRECTION[key];
      if (!dir) return;

      e.preventDefault();
      if (e.repeat) return;

      activeKeyRef.current = key;
      startDrive(dir);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (KEY_TO_DIRECTION[key] && activeKeyRef.current === key) {
        e.preventDefault();
        stopDrive();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [connectModalOpen, immediateStop, startDrive, stopDrive]);

  const handleToggleDemo = async () => {
    unlockAlertAudio();
    if (transportMode === 'demo' && status === 'connected') {
      await transport.disconnect();
    } else {
      await transport.startDemo(speed);
    }
  };

  const switchToManualMode = useCallback(
    (includeStopSafety: boolean) => {
      unlockAlertAudio();
      activeDriveRef.current = null;
      activeKeyRef.current = null;
      setActiveDirection(null);
      setRobotMode('MANUAL');

      if (statusRef.current !== 'connected') {
        showNotice('Not connected. Tap Connect or enable Demo mode to send commands.');
        return;
      }

      void transport.sendCommand('M');
      if (includeStopSafety) {
        void transport.sendCommand('S');
      }
    },
    [showNotice, transport]
  );

  const switchToAutoMode = useCallback(() => {
    unlockAlertAudio();
    activeDriveRef.current = null;
    activeKeyRef.current = null;
    setActiveDirection(null);
    setRobotMode('AUTO');
    setStopAlertVisible(false);

    if (statusRef.current !== 'connected') {
      showNotice('Not connected. Tap Connect or enable Demo mode to send commands.');
      return;
    }

    void transport.sendCommand('A');
  }, [showNotice, transport]);

  const handleLaneChange = (nextLane: LaneMode) => {
    unlockAlertAudio();
    setLane(nextLane);
    if (status !== 'connected') {
      showNotice('Not connected. Tap Connect or enable Demo mode.');
      return;
    }
    void transport.sendCommand(nextLane === 'YELLOW' ? 'Y' : 'D');
  };

  const handleSpeedStep = (cmd: '+' | '-') => {
    unlockAlertAudio();
    sendCommand(cmd);
  };

  const isConnected = status === 'connected';
  const isDemo = isConnected && transportMode === 'demo';

  const connectionBadge = (() => {
    if (status === 'connecting') {
      return {
        label: 'Connecting',
        dotClass: 'bg-sky-400 animate-pulse',
        pillClass: 'border-sky-500/40 bg-sky-500/15 text-sky-200',
      };
    }
    if (isDemo) {
      return {
        label: 'Demo',
        dotClass: 'bg-amber-400',
        pillClass: 'border-amber-500/40 bg-amber-500/15 text-amber-200',
      };
    }
    if (isConnected) {
      return {
        label: 'Connected',
        dotClass: 'bg-emerald-400',
        pillClass: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-200',
      };
    }
    return {
      label: 'Disconnected',
      dotClass: 'bg-slate-500',
      pillClass: 'border-slate-700 bg-slate-800/80 text-slate-300',
    };
  })();

  return (
    <div className="min-h-[100dvh] bg-slate-950 text-slate-100 flex flex-col">
      <div className="flex-1 w-full max-w-lg mx-auto flex flex-col gap-2.5 px-3.5 pt-[max(0.65rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] pl-[max(0.875rem,env(safe-area-inset-left))] pr-[max(0.875rem,env(safe-area-inset-right))]">
        {/* Connection Header */}
        <header className="rounded-2xl border border-slate-800/90 bg-slate-900/85 p-3 shadow-lg space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="p-1.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-base font-extrabold tracking-tight text-white leading-tight truncate">
                  RoboDeliver
                </h1>
                <p className="text-[11px] text-slate-400 font-mono truncate">
                  {connectedDevice ? `${connectedDevice.name} · ${connectedDevice.address}` : 'HC-05 SPP · 9600'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  unlockAlertAudio();
                  setMuted((m) => !m);
                }}
                aria-label={muted ? 'Unmute audio alerts' : 'Mute audio alerts'}
                title={muted ? 'Audio alerts muted' : 'Audio alerts enabled'}
                className={`p-2 rounded-xl border transition cursor-pointer ${
                  muted
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => void handleToggleDemo()}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-2 text-xs font-semibold transition cursor-pointer ${
                  isDemo
                    ? 'border-amber-500/50 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                <Cpu className="w-3.5 h-3.5" />
                Demo
              </button>

              {isConnected && !isDemo ? (
                <button
                  type="button"
                  onClick={() => void transport.disconnect()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/25 transition cursor-pointer"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  Disconnect
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    unlockAlertAudio();
                    setConnectModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-sky-500 hover:bg-sky-400 px-3 py-2 text-xs font-bold text-slate-950 shadow-sm transition cursor-pointer"
                >
                  {isConnected ? <PlugZap className="w-3.5 h-3.5" /> : <Plug className="w-3.5 h-3.5" />}
                  Connect
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => setConnectModalOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wide cursor-pointer ${connectionBadge.pillClass}`}
            >
              <span className={`w-2 h-2 rounded-full ${connectionBadge.dotClass}`} />
              {connectionBadge.label}
            </button>

            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wider ${
                robotMode === 'AUTO'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-sky-500/40 bg-sky-500/15 text-sky-200'
              }`}
            >
              MODE: {robotMode}
            </span>

            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold tracking-wider ${
                lane === 'YELLOW'
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200'
              }`}
            >
              LANE: {lane === 'YELLOW' ? 'YELLOW / LIGHT' : 'DARK'}
            </span>
          </div>
        </header>

        {/* Prominent Full-Width Mode Switcher (Always Visible, Zero Scrolling) */}
        <div
          role="tablist"
          aria-label="Robot operating mode"
          className="grid grid-cols-2 gap-1.5 rounded-2xl border border-slate-800 bg-slate-900/95 p-1.5 shadow-lg"
        >
          <button
            type="button"
            role="tab"
            aria-selected={robotMode === 'MANUAL'}
            onClick={() => switchToManualMode(true)}
            className={`flex items-center justify-center gap-2 rounded-xl border py-3 px-2 text-xs sm:text-sm font-black tracking-wide transition cursor-pointer ${
              robotMode === 'MANUAL'
                ? 'border-sky-400 bg-sky-600 text-white shadow-[0_0_20px_rgba(2,132,199,0.45)]'
                : 'border-transparent bg-transparent text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
            }`}
          >
            <Gamepad2 className="w-4 h-4 shrink-0" />
            <span>MANUAL CONTROL</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={robotMode === 'AUTO'}
            onClick={switchToAutoMode}
            className={`flex items-center justify-center gap-2 rounded-xl border py-3 px-2 text-xs sm:text-sm font-black tracking-wide transition cursor-pointer ${
              robotMode === 'AUTO'
                ? 'border-emerald-400 bg-emerald-600 text-white shadow-[0_0_20px_rgba(5,150,105,0.45)]'
                : 'border-transparent bg-transparent text-slate-400 hover:bg-slate-800/70 hover:text-slate-200'
            }`}
          >
            <Route className="w-4 h-4 shrink-0" />
            <span>AUTO DELIVERY</span>
          </button>
        </div>

        {/* Stop Alert Banner (ALERT:STOPPED) */}
        {stopAlertVisible && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2.5 rounded-2xl border-2 border-rose-500 bg-rose-600/25 px-3.5 py-2.5 text-rose-100 shadow-[0_0_24px_rgba(244,63,94,0.35)] animate-pulse"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0" />
              <p className="text-xs sm:text-sm font-bold leading-snug">
                Robot Stopped at Destination — Take Manual Control
              </p>
            </div>
            <button
              type="button"
              onClick={() => setStopAlertVisible(false)}
              aria-label="Dismiss stop alert"
              className="p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-100 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Inline Error / Notice Toast */}
        {toastError && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-950/75 px-3 py-2 text-xs text-amber-200">
            <span>{toastError}</span>
            <button
              type="button"
              onClick={() => setToastError(null)}
              aria-label="Close notice"
              className="p-1 text-amber-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Demo Mode Simulator Controls (Always Accessible in Both Modes) */}
        {isDemo && (
          <div className="flex items-center justify-between gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2">
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-200">Demo Simulator Active</p>
              <p className="text-[11px] text-amber-300/75 truncate">
                Simulates Bluetooth replies &amp; destination alerts
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                unlockAlertAudio();
                transport.simulateStopAlert();
              }}
              className="shrink-0 rounded-xl border border-rose-400/50 bg-rose-500/25 px-3 py-1.5 text-xs font-bold text-rose-100 hover:bg-rose-500/40 active:scale-95 transition cursor-pointer"
            >
              Simulate Stop Alert
            </button>
          </div>
        )}

        {/* Mode-Specific Main View */}
        {robotMode === 'MANUAL' ? (
          /* MANUAL CONTROL VIEW */
          <section className="rounded-2xl border border-sky-500/25 bg-slate-900/80 p-3.5 shadow-lg space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-sky-400" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-sky-200">
                  Manual Drive D-Pad
                </h2>
              </div>
              <span className="text-[11px] font-mono text-slate-400">
                {activeDirection ? `DRIVING: ${activeDirection}` : 'IDLE (S)'}
              </span>
            </div>

            <DPad
              activeDirection={activeDirection}
              disabled={!isConnected}
              onDriveStart={startDrive}
              onDriveStop={stopDrive}
              onImmediateStop={immediateStop}
            />

            <SpeedControl
              label="Speed"
              speed={speed}
              disabled={!isConnected}
              accentClass="text-sky-400"
              compact
              onStep={handleSpeedStep}
            />

            <p className="text-center text-[11px] text-slate-500">
              Hold direction to move, release to stop · Keys: WASD / Arrows, Space = Stop
            </p>
          </section>
        ) : (
          /* AUTO DELIVERY VIEW (D-Pad Hidden to Prevent Accidental Touch) */
          <section className="rounded-2xl border border-emerald-500/35 bg-slate-900/85 p-4 shadow-lg space-y-3.5">
            {/* Active Status Card */}
            <div className="flex items-start gap-3 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5">
              <div className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300 shrink-0">
                <Navigation className="w-5 h-5 animate-pulse" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-extrabold text-emerald-200">Autonomous Lane Mode</p>
                <p className="text-xs text-emerald-100/85 leading-relaxed">
                  Auto Delivery Active — following lane until stop bar
                </p>
              </div>
            </div>

            {/* Lane Type Toggle (Y / D) */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Lane Type Calibration
              </span>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-950/85 p-1 border border-slate-800">
                <button
                  type="button"
                  onClick={() => handleLaneChange('YELLOW')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 px-2.5 text-xs font-bold transition cursor-pointer ${
                    lane === 'YELLOW'
                      ? 'bg-amber-500 text-slate-950 shadow-sm'
                      : 'text-amber-300/85 hover:bg-slate-800/70'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5 shrink-0" />
                  <span>Yellow / Light Lane</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleLaneChange('DARK')}
                  className={`flex items-center justify-center gap-1.5 rounded-lg py-2.5 px-2.5 text-xs font-bold transition cursor-pointer ${
                    lane === 'DARK'
                      ? 'bg-indigo-500 text-white shadow-sm'
                      : 'text-slate-300 hover:bg-slate-800/70'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5 shrink-0" />
                  <span>Dark Lane</span>
                </button>
              </div>
            </div>

            <SpeedControl
              label="Cruise Speed"
              speed={speed}
              disabled={!isConnected}
              accentClass="text-emerald-400"
              onStep={handleSpeedStep}
            />

            {/* Large STOP & Switch to Manual Button */}
            <button
              type="button"
              onClick={() => switchToManualMode(false)}
              className="w-full flex items-center justify-center gap-2 rounded-xl border-2 border-sky-400/70 bg-sky-600/25 hover:bg-sky-600/35 active:scale-[0.98] py-3.5 px-4 text-sm font-extrabold text-sky-100 transition cursor-pointer"
            >
              <Hand className="w-4 h-4" />
              <span>STOP &amp; Switch to Manual</span>
            </button>
          </section>
        )}

        {/* Persistent Full-Width EMERGENCY STOP (Visible in Both Modes) */}
        <button
          type="button"
          onPointerDown={(e) => {
            if (!isConnected) return;
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            e.preventDefault();
            immediateStop();
          }}
          onClick={() => {
            if (!isConnected) {
              showNotice('Not connected. Tap Connect or enable Demo mode.');
            }
          }}
          onContextMenu={(e) => e.preventDefault()}
          disabled={!isConnected}
          className="dpad-control touch-none select-none w-full flex items-center justify-center gap-2.5 rounded-2xl border-2 border-rose-500 bg-rose-600 hover:bg-rose-500 active:scale-[0.98] py-3.5 text-sm font-black uppercase tracking-wider text-white shadow-[0_0_24px_rgba(225,29,72,0.35)] transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <OctagonAlert className="w-5 h-5" />
          EMERGENCY STOP (S)
        </button>

        {/* Collapsible Serial Log */}
        <SerialLog
          entries={serialEntries}
          isOpen={serialOpen}
          onToggle={() => setSerialOpen((o) => !o)}
          onClear={() => setSerialEntries([])}
        />
      </div>

      {/* Connect Modal */}
      <ConnectModal
        isOpen={connectModalOpen}
        isNative={transport.isNativePlatform()}
        isWebSerialSupported={transport.isWebSerialSupported()}
        status={status}
        mode={transportMode}
        connectedDevice={connectedDevice}
        onClose={() => setConnectModalOpen(false)}
        onListBluetoothDevices={() => transport.prepareAndListBluetoothDevices()}
        onConnectBluetooth={(device) => transport.connectBluetooth(device)}
        onOpenBluetoothSettings={() => transport.openBluetoothSettings()}
        onConnectWebSerial={(filtered) => transport.connectWebSerial(filtered)}
        onToggleDemo={handleToggleDemo}
        onDisconnect={() => transport.disconnect()}
      />
    </div>
  );
}

export default App;
