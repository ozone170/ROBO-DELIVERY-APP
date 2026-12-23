import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Cpu,
  Gauge,
  Hand,
  Minus,
  Moon,
  OctagonAlert,
  Play,
  Plug,
  PlugZap,
  Plus,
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
    const timer = window.setTimeout(() => setToastError(null), 4500);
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

    if (line.includes('MODE:AUTO')) {
      setRobotMode('AUTO');
    } else if (line.includes('MODE:MANUAL')) {
      setRobotMode('MANUAL');
    }

    if (line.includes('LANE:YELLOW')) {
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

  // Safety stop when pointer lifts outside a button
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

  // Desktop keyboard WASD / Arrow keys + Space stop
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

  const handleAutoMode = () => {
    unlockAlertAudio();
    if (status !== 'connected') {
      showNotice('Not connected. Tap Connect or enable Demo mode.');
      return;
    }
    activeDriveRef.current = null;
    activeKeyRef.current = null;
    setActiveDirection(null);
    setRobotMode('AUTO');
    setStopAlertVisible(false);
    void transport.sendCommand('A');
  };

  const handleManualMode = () => {
    unlockAlertAudio();
    if (status !== 'connected') {
      showNotice('Not connected. Tap Connect or enable Demo mode.');
      return;
    }
    setRobotMode('MANUAL');
    void transport.sendCommand('M');
  };

  const handleLaneChange = (nextLane: LaneMode) => {
    unlockAlertAudio();
    if (status !== 'connected') {
      showNotice('Not connected. Tap Connect or enable Demo mode.');
      return;
    }
    setLane(nextLane);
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
      <div className="flex-1 w-full max-w-lg mx-auto flex flex-col gap-3.5 px-4 pt-[max(0.85rem,env(safe-area-inset-top))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]">
        {/* Header */}
        <header className="rounded-2xl border border-slate-800/90 bg-slate-900/85 p-3.5 shadow-lg space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="p-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
                <Bot className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h1 className="text-lg font-extrabold tracking-tight text-white leading-tight truncate">
                  RoboDeliver
                </h1>
                <p className="text-[11px] text-slate-400 font-mono truncate">
                  {connectedDevice ? `${connectedDevice.name} · ${connectedDevice.address}` : 'HC-05 SPP · 9600'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Mute Audio Alerts Toggle */}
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

              {/* Quick Demo Mode Toggle */}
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

              {/* Connect / Disconnect */}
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

          {/* Status Badges Row */}
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-800/80">
            <button
              type="button"
              onClick={() => setConnectModalOpen(true)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-wide cursor-pointer ${connectionBadge.pillClass}`}
            >
              <span className={`w-2 h-2 rounded-full ${connectionBadge.dotClass}`} />
              {connectionBadge.label}
            </button>

            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-wider ${
                robotMode === 'AUTO'
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-cyan-500/40 bg-cyan-500/15 text-cyan-200'
              }`}
            >
              MODE: {robotMode}
            </span>

            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold tracking-wider ${
                lane === 'YELLOW'
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-indigo-400/40 bg-indigo-500/15 text-indigo-200'
              }`}
            >
              LANE: {lane}
            </span>
          </div>
        </header>

        {/* Stop Alert Banner (ALERT:STOPPED) */}
        {stopAlertVisible && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-2xl border-2 border-rose-500 bg-rose-600/25 px-4 py-3 text-rose-100 shadow-[0_0_25px_rgba(244,63,94,0.3)] animate-pulse"
          >
            <div className="flex items-center gap-2.5 min-w-0">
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
          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-950/70 px-3.5 py-2 text-xs text-amber-200">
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

        {/* Demo Mode Quick Simulator Bar */}
        {isDemo && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-bold text-amber-200">Simulator Active</p>
              <p className="text-[11px] text-amber-300/75 truncate">
                Test D-pad &amp; trigger destination stop alert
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

        {/* Hold-to-Move D-Pad */}
        <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 shadow-lg space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Manual Drive Control
            </h2>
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

          <p className="text-center text-[11px] text-slate-500">
            Hold button to move, release to stop · Desktop: WASD / Arrows, Space = Stop
          </p>
        </section>

        {/* Delivery, Lane & Speed Panel */}
        <section className="rounded-2xl border border-slate-800/90 bg-slate-900/75 p-4 shadow-lg space-y-3.5">
          {/* Auto / Manual Row */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleAutoMode}
              disabled={!isConnected}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                robotMode === 'AUTO' && isConnected
                  ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100 shadow-[0_0_18px_rgba(16,185,129,0.25)]'
                  : 'border-emerald-600/50 bg-emerald-600/15 text-emerald-200 hover:bg-emerald-600/25'
              }`}
            >
              <Play className="w-4 h-4 fill-current" />
              <span>Start Auto Delivery (A)</span>
            </button>

            <button
              type="button"
              onClick={handleManualMode}
              disabled={!isConnected}
              className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-3 text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                robotMode === 'MANUAL' && isConnected
                  ? 'border-slate-400 bg-slate-700/60 text-white'
                  : 'border-slate-700 bg-slate-800/80 text-slate-200 hover:bg-slate-700/80'
              }`}
            >
              <Hand className="w-4 h-4" />
              <span>Manual Mode (M)</span>
            </button>
          </div>

          {/* Full-width EMERGENCY STOP */}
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
            className="dpad-control touch-none select-none w-full flex items-center justify-center gap-2.5 rounded-xl border-2 border-rose-500 bg-rose-600 hover:bg-rose-500 active:scale-[0.98] py-3.5 text-sm font-black uppercase tracking-wider text-white shadow-[0_0_24px_rgba(225,29,72,0.35)] transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <OctagonAlert className="w-5 h-5" />
            EMERGENCY STOP (S)
          </button>

          {/* Lane Toggle */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Line / Lane Calibration
            </span>
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-950/80 p-1 border border-slate-800">
              <button
                type="button"
                disabled={!isConnected}
                onClick={() => handleLaneChange('YELLOW')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-2.5 text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  lane === 'YELLOW'
                    ? 'bg-amber-500 text-slate-950 shadow-sm'
                    : 'text-amber-300/80 hover:bg-slate-800/70'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                Yellow / Light (Y)
              </button>

              <button
                type="button"
                disabled={!isConnected}
                onClick={() => handleLaneChange('DARK')}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-2.5 text-xs font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                  lane === 'DARK'
                    ? 'bg-indigo-500 text-white shadow-sm'
                    : 'text-slate-300 hover:bg-slate-800/70'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                Dark Lane (D)
              </button>
            </div>
          </div>

          {/* Speed Readout & Adjustment */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/80 px-3.5 py-2.5">
            <div className="flex items-center gap-2.5">
              <Gauge className="w-5 h-5 text-sky-400" />
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Motor Speed
                </p>
                <p className="text-lg font-black font-mono text-white leading-tight">{speed}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={!isConnected}
                onClick={() => handleSpeedStep('-')}
                aria-label="Decrease speed (-)"
                className="flex items-center justify-center w-11 h-10 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-100 font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Minus className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={!isConnected}
                onClick={() => handleSpeedStep('+')}
                aria-label="Increase speed (+)"
                className="flex items-center justify-center w-11 h-10 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-100 font-bold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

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
