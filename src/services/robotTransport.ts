import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import {
  BluetoothClassic,
  type BluetoothClassicDevice,
  type DataEvent,
  type DisconnectedEvent,
  textToBase64,
} from 'capacitor-bluetooth-classic';

export const SPP_UUID = '00001101-0000-1000-8000-00805F9B34FB';
export const SPP_UUID_LOWER = SPP_UUID.toLowerCase();
export const SERIAL_BAUD_RATE = 9600;

export type TransportMode = 'none' | 'bluetooth' | 'web-serial' | 'demo';
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected';
export type RobotCommand = 'F' | 'B' | 'L' | 'R' | 'S' | 'A' | 'M' | 'Y' | 'D' | '+' | '-';

export interface RobotDevice {
  id: string;
  address: string;
  name: string;
  deviceClass?: number | string;
}

export interface TransportCallbacks {
  onStatusChange: (status: ConnectionStatus, mode: TransportMode, device: RobotDevice | null) => void;
  onLine: (line: string) => void;
  onLog: (direction: 'TX' | 'RX' | 'SYS', text: string) => void;
  onError: (message: string) => void;
}

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

function mapBluetoothDevice(device: BluetoothClassicDevice): RobotDevice {
  const address = String(device.address ?? device.id);
  const rawName = device.name?.trim();
  return {
    id: String(device.id ?? address),
    address,
    name: rawName && rawName.length > 0 ? rawName : 'Unnamed Bluetooth Device',
    deviceClass: device.class,
  };
}

function sortDevicesForRobot(devices: RobotDevice[]): RobotDevice[] {
  const priority = (name: string): number => {
    const upper = name.toUpperCase();
    if (upper.includes('HC-05') || upper.includes('HC05')) return 0;
    if (upper.includes('HC-06') || upper.includes('HC06')) return 1;
    if (upper.includes('ROBO') || upper.includes('BT') || upper.includes('ARDUINO')) return 2;
    return 3;
  };
  return [...devices].sort((a, b) => {
    const diff = priority(a.name) - priority(b.name);
    return diff !== 0 ? diff : a.name.localeCompare(b.name);
  });
}

/**
 * Unified robot communications transport supporting:
 * 1. Native Android Bluetooth Classic SPP via `capacitor-bluetooth-classic`
 * 2. Web Serial API (Bluetooth SPP filter + unfiltered USB-COM fallback) at 9600 baud
 * 3. Built-in offline Demo / Simulator mode
 */
export class RobotTransportService {
  private callbacks: TransportCallbacks;
  private status: ConnectionStatus = 'disconnected';
  private mode: TransportMode = 'none';
  private connectedDevice: RobotDevice | null = null;

  // Native Bluetooth Classic state
  private btListeners: PluginListenerHandle[] = [];
  private btWriteQueue: Promise<void> = Promise.resolve();

  // Web Serial state
  private serialPort: SerialPort | null = null;
  private serialReader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private serialReadActive = false;
  private serialWriteQueue: Promise<void> = Promise.resolve();
  private serialDisconnectHandler: (() => void) | null = null;
  private readonly textEncoder = new TextEncoder();

  // Demo state
  private demoSpeed = 90;

  constructor(callbacks: TransportCallbacks) {
    this.callbacks = callbacks;
  }

  updateCallbacks(callbacks: TransportCallbacks): void {
    this.callbacks = callbacks;
  }

  isNativePlatform(): boolean {
    return Capacitor.isNativePlatform();
  }

  isWebSerialSupported(): boolean {
    return typeof navigator !== 'undefined' && typeof navigator.serial !== 'undefined';
  }

  getStatus(): ConnectionStatus {
    return this.status;
  }

  getMode(): TransportMode {
    return this.mode;
  }

  getConnectedDevice(): RobotDevice | null {
    return this.connectedDevice;
  }

  private setState(status: ConnectionStatus, mode: TransportMode, device: RobotDevice | null): void {
    this.status = status;
    this.mode = mode;
    this.connectedDevice = device;
    this.callbacks.onStatusChange(status, mode, device);
  }

  private handleIncomingLine(rawLine: string): void {
    const clean = rawLine.replace(/\r/g, '').replace(/\n$/, '').trim();
    if (!clean) return;
    this.callbacks.onLog('RX', clean);
    this.callbacks.onLine(clean);
  }

  // ---------------------------------------------------------------------------
  // 1. Native Android Bluetooth Classic (SPP 00001101-...)
  // ---------------------------------------------------------------------------

  async prepareAndListBluetoothDevices(): Promise<RobotDevice[]> {
    if (!this.isNativePlatform()) {
      throw new Error('Bluetooth Classic paired device listing is available on Android native builds.');
    }

    const perm = await BluetoothClassic.requestPermissions();
    if (perm.bluetooth !== 'granted' || perm.location !== 'granted') {
      throw new Error(
        'Bluetooth or location permission was denied. Grant Nearby Devices permission in Android Settings to connect to HC-05.'
      );
    }

    const { enabled } = await BluetoothClassic.isEnabled();
    if (!enabled) {
      try {
        await BluetoothClassic.enable();
      } catch {
        throw new Error('Bluetooth is turned off. Please enable Bluetooth to connect to HC-05.');
      }
    }

    const { devices } = await BluetoothClassic.list();
    return sortDevicesForRobot(devices.map(mapBluetoothDevice));
  }

  async openBluetoothSettings(): Promise<void> {
    if (!this.isNativePlatform()) return;
    await BluetoothClassic.showBluetoothSettings();
  }

  async connectBluetooth(device: RobotDevice): Promise<void> {
    await this.disconnect(true);
    this.setState('connecting', 'bluetooth', device);
    this.callbacks.onLog('SYS', `Connecting Bluetooth SPP to ${device.name} (${device.address})...`);

    try {
      await this.clearBluetoothListeners();

      const dataHandle = await BluetoothClassic.addListener('data', (event: DataEvent) => {
        if (String(event.deviceId) !== device.address && String(event.deviceId) !== device.id) {
          return;
        }
        // Handle multi-line chunks defensively while preserving line splitting on \n
        const lines = event.data.split('\n');
        for (const line of lines) {
          this.handleIncomingLine(line);
        }
      });

      const disconnectHandle = await BluetoothClassic.addListener(
        'disconnected',
        (event: DisconnectedEvent) => {
          if (String(event.deviceId) !== device.address && String(event.deviceId) !== device.id) {
            return;
          }
          const reason = event.message || 'Bluetooth connection closed';
          this.callbacks.onLog('SYS', reason);
          void this.clearBluetoothListeners();
          if (this.mode === 'bluetooth') {
            this.setState('disconnected', 'none', null);
          }
        }
      );

      this.btListeners.push(dataHandle, disconnectHandle);

      await BluetoothClassic.connect({
        deviceId: device.address,
        interfaces: [SPP_UUID],
      });

      await BluetoothClassic.subscribe({
        deviceId: device.address,
        interfaceId: SPP_UUID,
        delimiter: '\n',
      });

      this.setState('connected', 'bluetooth', device);
      this.callbacks.onLog('SYS', `Connected to ${device.name} via SPP.`);
    } catch (err) {
      await this.clearBluetoothListeners();
      this.setState('disconnected', 'none', null);
      const msg = getErrorMessage(err);
      this.callbacks.onLog('SYS', `Bluetooth connect failed: ${msg}`);
      this.callbacks.onError(`Failed to connect to ${device.name}: ${msg}`);
      throw err;
    }
  }

  private async clearBluetoothListeners(): Promise<void> {
    const handles = this.btListeners.splice(0, this.btListeners.length);
    await Promise.allSettled(handles.map((h) => h.remove()));
  }

  // ---------------------------------------------------------------------------
  // 2. Web Serial API Fallback (Desktop Chrome/Edge & compatible Android Chrome)
  // ---------------------------------------------------------------------------

  async connectWebSerial(useBluetoothFilter: boolean): Promise<boolean> {
    if (!this.isWebSerialSupported() || !navigator.serial) {
      throw new Error('Web Serial API is not supported in this browser. Use Chrome or Edge.');
    }

    let port: SerialPort;
    try {
      if (useBluetoothFilter) {
        try {
          port = await navigator.serial.requestPort({
            filters: [{ bluetoothServiceClassId: SPP_UUID_LOWER }],
            allowedBluetoothServiceClassIds: [SPP_UUID_LOWER],
          });
        } catch (filterErr) {
          // Some browsers only accept filters without allowedBluetoothServiceClassIds
          if (filterErr instanceof TypeError) {
            port = await navigator.serial.requestPort({
              filters: [{ bluetoothServiceClassId: SPP_UUID_LOWER }],
            });
          } else {
            throw filterErr;
          }
        }
      } else {
        port = await navigator.serial.requestPort();
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        // User cancelled the port chooser dialog
        return false;
      }
      throw err;
    }

    await this.disconnect(true);

    const info = port.getInfo();
    const label = info.bluetoothServiceClassId
      ? 'Bluetooth Serial Port'
      : info.usbVendorId
        ? `USB Serial (0x${info.usbVendorId.toString(16)})`
        : 'Serial Port';

    const device: RobotDevice = {
      id: 'web-serial',
      address: `${SERIAL_BAUD_RATE} baud`,
      name: label,
    };

    this.setState('connecting', 'web-serial', device);
    this.callbacks.onLog('SYS', `Opening Web Serial (${label}) at ${SERIAL_BAUD_RATE} baud...`);

    try {
      await port.open({ baudRate: SERIAL_BAUD_RATE });
      this.serialPort = port;

      const onPortDisconnect = () => {
        if (this.serialPort === port) {
          this.callbacks.onLog('SYS', 'Web Serial port disconnected.');
          void this.cleanupWebSerial();
          this.setState('disconnected', 'none', null);
        }
      };

      this.serialDisconnectHandler = onPortDisconnect;
      port.addEventListener('disconnect', onPortDisconnect);

      this.setState('connected', 'web-serial', device);
      this.callbacks.onLog('SYS', `Connected via Web Serial (${SERIAL_BAUD_RATE} baud).`);
      void this.startWebSerialReadLoop(port);
      return true;
    } catch (err) {
      await this.cleanupWebSerial();
      this.setState('disconnected', 'none', null);
      const msg = getErrorMessage(err);
      this.callbacks.onLog('SYS', `Web Serial error: ${msg}`);
      this.callbacks.onError(`Unable to open serial port: ${msg}`);
      throw err;
    }
  }

  private async startWebSerialReadLoop(port: SerialPort): Promise<void> {
    if (!port.readable) return;

    this.serialReadActive = true;
    const decoder = new TextDecoder('utf-8');
    let lineBuffer = '';

    try {
      const reader = port.readable.getReader();
      this.serialReader = reader;

      while (this.serialReadActive) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) {
          lineBuffer += decoder.decode(value, { stream: true });
          const parts = lineBuffer.split('\n');
          lineBuffer = parts.pop() ?? '';
          for (const part of parts) {
            this.handleIncomingLine(part);
          }
        }
      }

      const tail = decoder.decode();
      if (tail || lineBuffer) {
        this.handleIncomingLine(lineBuffer + tail);
      }
    } catch (err) {
      if (this.serialReadActive) {
        const msg = getErrorMessage(err);
        this.callbacks.onLog('SYS', `Serial read ended: ${msg}`);
      }
    } finally {
      if (this.serialReader) {
        try {
          this.serialReader.releaseLock();
        } catch {
          // Ignore lock release failures
        }
        this.serialReader = null;
      }

      if (this.serialReadActive && this.mode === 'web-serial') {
        this.serialReadActive = false;
        await this.cleanupWebSerial();
        this.setState('disconnected', 'none', null);
      }
    }
  }

  private async cleanupWebSerial(): Promise<void> {
    this.serialReadActive = false;

    const reader = this.serialReader;
    this.serialReader = null;
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        // Ignore cancel failures
      }
      try {
        reader.releaseLock();
      } catch {
        // Ignore release errors
      }
    }

    const port = this.serialPort;
    this.serialPort = null;
    if (port) {
      if (this.serialDisconnectHandler) {
        port.removeEventListener('disconnect', this.serialDisconnectHandler);
        this.serialDisconnectHandler = null;
      }
      try {
        await port.close();
      } catch {
        // Port may already be closed
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Demo / Simulator Mode
  // ---------------------------------------------------------------------------

  async startDemo(initialSpeed = 90): Promise<void> {
    await this.disconnect(true);
    this.demoSpeed = initialSpeed;
    const demoDevice: RobotDevice = {
      id: 'demo-hc05',
      address: 'SIMULATED SPP 9600',
      name: 'HC-05 Simulator',
    };
    this.setState('connected', 'demo', demoDevice);
    this.callbacks.onLog('SYS', 'Demo simulator active. Press & hold controls or test Stop Alert.');
  }

  simulateStopAlert(): void {
    if (this.mode !== 'demo') return;
    this.handleIncomingLine('ALERT:STOPPED');
  }

  private handleDemoCommand(command: RobotCommand): void {
    if (command === '+') {
      this.demoSpeed = Math.min(255, this.demoSpeed + 15);
      this.handleIncomingLine(`SPEED:${this.demoSpeed}`);
    } else if (command === '-') {
      this.demoSpeed = Math.max(30, this.demoSpeed - 15);
      this.handleIncomingLine(`SPEED:${this.demoSpeed}`);
    } else if (command === 'A') {
      this.handleIncomingLine('STATUS:AUTO_DELIVERY');
    } else if (command === 'M') {
      this.handleIncomingLine('STATUS:MANUAL');
    } else if (command === 'Y') {
      this.handleIncomingLine('LANE:YELLOW_LIGHT');
    } else if (command === 'D') {
      this.handleIncomingLine('LANE:DARK');
    }
  }

  // ---------------------------------------------------------------------------
  // Command Transmission & Disconnect
  // ---------------------------------------------------------------------------

  async sendCommand(command: RobotCommand): Promise<boolean> {
    if (this.status !== 'connected') {
      return false;
    }

    if (this.mode === 'demo') {
      this.callbacks.onLog('TX', command);
      this.handleDemoCommand(command);
      return true;
    }

    if (this.mode === 'bluetooth' && this.connectedDevice) {
      const address = this.connectedDevice.address;
      this.callbacks.onLog('TX', command);
      let ok = true;
      this.btWriteQueue = this.btWriteQueue
        .then(async () => {
          if (this.mode !== 'bluetooth' || this.connectedDevice?.address !== address) {
            ok = false;
            return;
          }
          await BluetoothClassic.write({
            deviceId: address,
            interfaceId: SPP_UUID,
            data: textToBase64(command),
          });
        })
        .catch((err) => {
          ok = false;
          const msg = getErrorMessage(err);
          this.callbacks.onLog('SYS', `Bluetooth write error: ${msg}`);
          this.callbacks.onError(`Command '${command}' failed: ${msg}`);
        });

      await this.btWriteQueue;
      return ok;
    }

    if (this.mode === 'web-serial' && this.serialPort?.writable) {
      const port = this.serialPort;
      const payload = this.textEncoder.encode(command);
      this.callbacks.onLog('TX', command);

      this.serialWriteQueue = this.serialWriteQueue
        .then(async () => {
          if (!port.writable) return;
          const writer = port.writable.getWriter();
          try {
            await writer.write(payload);
          } finally {
            writer.releaseLock();
          }
        })
        .catch((err) => {
          const msg = getErrorMessage(err);
          this.callbacks.onLog('SYS', `Serial write error: ${msg}`);
          this.callbacks.onError(`Serial write failed: ${msg}`);
        });

      await this.serialWriteQueue;
      return true;
    }

    return false;
  }

  async disconnect(silent = false): Promise<void> {
    const prevMode = this.mode;
    const prevDevice = this.connectedDevice;

    if (prevMode === 'bluetooth' && prevDevice) {
      await this.clearBluetoothListeners();
      try {
        await BluetoothClassic.unsubscribe({
          deviceId: prevDevice.address,
          interfaceId: SPP_UUID,
        });
      } catch {
        // Ignore if already unsubscribed
      }
      try {
        await BluetoothClassic.disconnect({
          deviceId: prevDevice.address,
          interfaceId: SPP_UUID,
        });
      } catch {
        // Ignore if already disconnected
      }
    } else if (prevMode === 'web-serial') {
      await this.cleanupWebSerial();
    }

    this.setState('disconnected', 'none', null);
    if (!silent && prevMode !== 'none') {
      this.callbacks.onLog('SYS', 'Disconnected.');
    }
  }
}
