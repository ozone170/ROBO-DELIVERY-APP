# Developer Task: Build "RoboDeliver" — React + Capacitor 8 Android APK (No Backend)

## 1. Goal & Stack
Build a modern, frontend-only controller app for an Arduino Uno + HC-05 (Classic Bluetooth SPP, 9600 baud) delivery robot, packaged to compile directly into an Android `.apk` via GitHub Actions (no Android Studio needed locally).

- **Frontend:** React + TypeScript + Vite + Tailwind CSS + Lucide React.
- **Native Android Wrapper:** Pin **Capacitor 8** (`@capacitor/core@^8`, `@capacitor/cli@^8`, `@capacitor/android@^8`) because the Bluetooth Classic plugin targets Capacitor 8 (Node.js 22+, JDK 21, `compileSdkVersion = 36`, `targetSdkVersion = 36`).
- **Bluetooth Classic Plugin:** Install `capacitor-bluetooth-classic` (uses native Android RFCOMM SPP UUID `00001101-0000-1000-8000-00805F9B34FB` and handles Android 12+ `BLUETOOTH_SCAN` / `BLUETOOTH_CONNECT` runtime permissions and Android 10–11 location permissions).
  - Inspect `node_modules/capacitor-bluetooth-classic` TypeScript `.d.ts` files and `README.md` to use its exact exported method names, event listeners, and delimiter options.
  - Set `minSdkVersion = 26` in `android/variables.gradle` (required by `capacitor-bluetooth-classic`, up from Capacitor 8's default 24).
  - Run `npx cap add android` and commit the generated `android/` folder to the repo so GitHub Actions can compile it cleanly.
- **Architecture:** No backend server, no database, no login.

## 2. Transport Abstraction (`src/services/robotTransport.ts`)
Create a clean transport interface with three modes:
1. **Native Android Bluetooth Classic (`Capacitor.isNativePlatform()`):**
   - Calls `requestPermissions()` first, then `list()` to display OS-paired devices (user pairs `HC-05` in Android Bluetooth Settings beforehand with PIN `1234` or `0000`).
   - Connects to the selected device over SPP UUID `00001101-0000-1000-8000-00805F9B34FB`.
   - Subscribes to incoming UTF-8 lines delimited by `\n` (trim `\r`).
   - Sends raw single-character ASCII commands (`F`, `B`, `L`, `R`, `S`, `A`, `M`, `Y`, `D`, `+`, `-`).
   - Listens for the `disconnected` event and immediately resets UI state to `Disconnected`.
2. **Web Serial API Fallback (Desktop Chrome/Edge & compatible Android Chrome):**
   - Uses `navigator.serial.requestPort()` with `bluetoothServiceClassId: '00001101-0000-1000-8000-00805f9b34fb'` filter / `allowedBluetoothServiceClassIds` (and fallback button with no filter for USB-COM Bluetooth ports) at `baudRate: 9600`.
   - Reads UTF-8 lines split on `\n` and writes single-byte ASCII commands.
3. **Demo / Simulator Mode:**
   - Toggle button to test the UI, press-and-hold D-pad, and a "Simulate Stop Alert" button injecting `ALERT:STOPPED` without hardware.

## 3. UI Design & Hold-to-Move Controls
Style as a sleek, high-contrast dark-mode mobile robotics dashboard (portrait-locked friendly, safe-area padding for Android status/navigation bars):
- **Header:** Title ("RoboDeliver"), connection badge (`Disconnected` / `Connected` / `Demo`), **Connect** button (opens clean modal listing paired Bluetooth devices on Android), Mute toggle for audio alerts, Mode badge (`MANUAL` / `AUTO`), Lane badge (`YELLOW` / `DARK`).
- **Hold-to-Move D-Pad (Fixes Continuous Movement):**
  - 5 large thumb buttons: `FWD (F)`, `BACK (B)`, `LEFT (L)`, `RIGHT (R)`, center `STOP (S)`.
  - `onPointerDown` sends the direction character (`F`, `B`, `L`, or `R`) and highlights the button.
  - `onPointerUp`, `onPointerLeave`, and `onPointerCancel` immediately send `S` so the robot stops as soon as the finger lifts.
  - Set `touch-none select-none` and `onContextMenu={(e) => e.preventDefault()}` on every D-pad button to prevent Android long-press popups/text selection.
  - Add keyboard support on desktop (`W/ArrowUp`, `S/ArrowDown`, `A/ArrowLeft`, `D/ArrowRight` ignoring `e.repeat`, sending `S` on `keyup`; `Space` sends `S`).
  - Also trigger `S` if the app goes to background (`visibilitychange` / `blur`) while driving manually.
- **Delivery, Lane & Speed Panel:**
  - **Start Auto Delivery (`A`)** (emerald), **Manual Mode (`M`)** (slate), full-width **EMERGENCY STOP (`S`)** (red).
  - **Yellow / Light Lane (`Y`)** (amber, default) vs **Dark Lane (`D`)** toggle.
  - Speed readout (default `90`, synced from `SPEED:<value>` replies) with `-` and `+` buttons.
- **Stop Alert System (when RX contains `ALERT:STOPPED`):**
  - Switch UI mode badge to `MANUAL`.
  - Show a pulsing red dismissible banner: *"Robot Stopped at Destination — Take Manual Control"*.
  - Trigger device vibration (`navigator.vibrate?.([300, 100, 300])`) and a short two-tone beep via Web Audio API (respecting mute toggle).
- **Collapsible Serial Log:** Timestamped `TX ->` and `RX <-` viewer with Clear button.

## 4. Cloud APK Build Workflow (`.github/workflows/build-apk.yml`)
GitHub Actions workflow so every push to `main` (or manual run) outputs a downloadable debug APK (`RoboDeliver.apk`) using Capacitor 8, Node 22, JDK 21 (Temurin), and Android SDK.

## 5. Verification & GitHub Repository
- Ensure `.gitignore` excludes `node_modules/`, `dist/`, and `android/local.properties`, while keeping the rest of `android/` and `.github/workflows/build-apk.yml` tracked.
- Verify `npm run build` succeeds with zero TypeScript errors.
- Verify `npx cap sync android` succeeds without errors.
- Remote: `https://github.com/ozone170/ROBO-DELIVERY-APP.git` (`main` branch).
