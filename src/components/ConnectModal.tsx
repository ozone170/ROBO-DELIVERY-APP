import { useEffect, useState } from 'react';
import {
  Bluetooth,
  Cpu,
  ExternalLink,
  Loader2,
  RefreshCw,
  Usb,
  X,
  AlertCircle,
} from 'lucide-react';
import type { ConnectionStatus, RobotDevice, TransportMode } from '../services/robotTransport';

interface ConnectModalProps {
  isOpen: boolean;
  isNative: boolean;
  isWebSerialSupported: boolean;
  status: ConnectionStatus;
  mode: TransportMode;
  connectedDevice: RobotDevice | null;
  onClose: () => void;
  onListBluetoothDevices: () => Promise<RobotDevice[]>;
  onConnectBluetooth: (device: RobotDevice) => Promise<void>;
  onOpenBluetoothSettings: () => Promise<void>;
  onConnectWebSerial: (useBluetoothFilter: boolean) => Promise<boolean>;
  onToggleDemo: () => Promise<void>;
  onDisconnect: () => Promise<void>;
}

export function ConnectModal({
  isOpen,
  isNative,
  isWebSerialSupported,
  status,
  mode,
  connectedDevice,
  onClose,
  onListBluetoothDevices,
  onConnectBluetooth,
  onOpenBluetoothSettings,
  onConnectWebSerial,
  onToggleDemo,
  onDisconnect,
}: ConnectModalProps) {
  const [devices, setDevices] = useState<RobotDevice[]>([]);
  const [loadingList, setLoadingList] = useState(false);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadPairedDevices = async () => {
    setLoadingList(true);
    setErrorMsg(null);
    try {
      const list = await onListBluetoothDevices();
      setDevices(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      setDevices([]);
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setErrorMsg(null);
      setConnectingId(null);
      return;
    }
    if (isNative) {
      void loadPairedDevices();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isNative]);

  if (!isOpen) return null;

  const handleBluetoothConnect = async (device: RobotDevice) => {
    setConnectingId(device.id);
    setErrorMsg(null);
    try {
      await onConnectBluetooth(device);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingId(null);
    }
  };

  const handleWebSerial = async (filtered: boolean) => {
    setConnectingId(filtered ? 'ws-bt' : 'ws-raw');
    setErrorMsg(null);
    try {
      const connected = await onConnectWebSerial(filtered);
      if (connected) onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setConnectingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/80 backdrop-blur-sm p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-sky-500/15 text-sky-400">
              <Bluetooth className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-100">Connect to Robot</h2>
              <p className="text-xs text-slate-400">Arduino Uno + HC-05 SPP (9600 baud)</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4 max-h-[75dvh] overflow-y-auto">
          {/* Active connection banner */}
          {status === 'connected' && connectedDevice && (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                  {mode === 'demo' ? 'Demo Simulator Active' : 'Currently Connected'}
                </p>
                <p className="text-sm font-medium text-slate-100 truncate">
                  {connectedDevice.name}
                </p>
                <p className="text-xs font-mono text-slate-400 truncate">
                  {connectedDevice.address}
                </p>
              </div>
              <button
                type="button"
                onClick={async () => {
                  await onDisconnect();
                }}
                className="shrink-0 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/25 cursor-pointer"
              >
                Disconnect
              </button>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/60 p-3 text-xs text-rose-200">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Native Android Paired Devices */}
          {isNative ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Paired Bluetooth Devices
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onOpenBluetoothSettings()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-700 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    BT Settings
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadPairedDevices()}
                    disabled={loadingList}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-medium text-slate-200 hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>
              </div>

              {loadingList ? (
                <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-400">
                  <Loader2 className="w-5 h-5 animate-spin text-sky-400" />
                  <span>Checking permissions & paired devices...</span>
                </div>
              ) : devices.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-700 bg-slate-950/60 p-4 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-300">No paired Bluetooth devices found</p>
                  <p className="text-xs text-slate-400">
                    Open Android Bluetooth Settings and pair <strong className="text-slate-200">HC-05</strong> first (PIN{' '}
                    <code className="font-mono text-amber-300">1234</code> or{' '}
                    <code className="font-mono text-amber-300">0000</code>), then tap Refresh.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {devices.map((device) => {
                    const isHc =
                      device.name.toUpperCase().includes('HC-05') ||
                      device.name.toUpperCase().includes('HC-06');
                    const isConnectingThis = connectingId === device.id;
                    const isCurrent =
                      status === 'connected' &&
                      mode === 'bluetooth' &&
                      connectedDevice?.address === device.address;

                    return (
                      <button
                        key={device.address}
                        type="button"
                        disabled={connectingId !== null}
                        onClick={() => void handleBluetoothConnect(device)}
                        className={`w-full flex items-center justify-between gap-3 rounded-xl border p-3 text-left transition cursor-pointer disabled:opacity-60 ${
                          isCurrent
                            ? 'border-emerald-500/50 bg-emerald-500/10'
                            : 'border-slate-800 bg-slate-950/70 hover:border-sky-500/50 hover:bg-slate-800/70'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-slate-100 truncate">
                              {device.name}
                            </span>
                            {isHc && (
                              <span className="rounded-md bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-sky-300">
                                Robot SPP
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-mono text-slate-400">{device.address}</p>
                        </div>
                        <span className="shrink-0 rounded-lg bg-sky-500/20 px-3 py-1.5 text-xs font-semibold text-sky-300">
                          {isConnectingThis ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : isCurrent ? (
                            'Connected'
                          ) : (
                            'Connect'
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <p className="text-[11px] text-slate-400 leading-relaxed">
                Tip: Pair <span className="text-slate-200 font-medium">HC-05</span> in Android Bluetooth Settings beforehand (default PIN <code className="font-mono text-slate-300">1234</code> or <code className="font-mono text-slate-300">0000</code>).
              </p>
            </div>
          ) : (
            /* Web Serial Fallback on Desktop Chrome/Edge & Android Chrome */
            <div className="space-y-3">
              <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                Browser Serial Connection (9600 baud)
              </span>

              {isWebSerialSupported ? (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={connectingId !== null}
                    onClick={() => void handleWebSerial(true)}
                    className="w-full flex items-center justify-between gap-3 rounded-xl border border-sky-500/40 bg-sky-500/15 px-4 py-3 text-left hover:bg-sky-500/25 transition cursor-pointer disabled:opacity-60"
                  >
                    <div className="flex items-center gap-3">
                      <Bluetooth className="w-5 h-5 text-sky-400 shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-slate-100">
                          Bluetooth SPP Serial Port
                        </p>
                        <p className="text-xs text-slate-400">
                          Filters RFCOMM SPP UUID 00001101 (Chrome / Edge)
                        </p>
                      </div>
                    </div>
                    {connectingId === 'ws-bt' && (
                      <Loader2 className="w-4 h-4 animate-spin text-sky-300" />
                    )}
                  </button>

                  <button
                    type="button"
                    disabled={connectingId !== null}
                    onClick={() => void handleWebSerial(false)}
                    className="w-full flex items-center justify-between gap-3 rounded-xl border border-slate-700 bg-slate-800/70 px-4 py-3 text-left hover:bg-slate-800 transition cursor-pointer disabled:opacity-60"
                  >
                    <div className="flex items-center gap-3">
                      <Usb className="w-5 h-5 text-slate-300 shrink-0" />
                      <div>
                        <p className="text-sm font-semibold text-slate-100">
                          USB / COM Serial Port (No Filter)
                        </p>
                        <p className="text-xs text-slate-400">
                          Fallback for OS-mapped Bluetooth COM or USB cable
                        </p>
                      </div>
                    </div>
                    {connectingId === 'ws-raw' && (
                      <Loader2 className="w-4 h-4 animate-spin text-slate-300" />
                    )}
                  </button>
                </div>
              ) : (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs text-amber-200 leading-relaxed">
                  Web Serial API is unavailable in this browser. Use desktop Chrome/Edge, install the Android APK for native Bluetooth Classic, or test with Demo Mode below.
                </div>
              )}
            </div>
          )}

          {/* Demo / Simulator Switch */}
          <div className="pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={async () => {
                await onToggleDemo();
                onClose();
              }}
              className="w-full flex items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-left hover:bg-amber-500/20 transition cursor-pointer"
            >
              <div className="flex items-center gap-2.5">
                <Cpu className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <p className="text-sm font-semibold text-amber-200">
                    {mode === 'demo' ? 'Exit Demo Simulator' : 'Use Demo / Simulator Mode'}
                  </p>
                  <p className="text-xs text-amber-300/70">
                    Test hold-to-move D-pad &amp; Stop Alerts without hardware
                  </p>
                </div>
              </div>
              <span className="text-xs font-bold uppercase text-amber-300">
                {mode === 'demo' ? 'Active' : 'Start'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
