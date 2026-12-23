/**
 * Lightweight Web Audio API alert synthesizer for destination stop notifications.
 * Uses a lazily initialized AudioContext unlocked on user interaction.
 */

let sharedAudioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
    sharedAudioContext = new AudioCtx();
  }
  return sharedAudioContext;
}

/**
 * Call from a user gesture (pointer/click/key) so WebView/browser audio stays unlocked.
 */
export function unlockAlertAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {
      // Ignore autoplay resume errors prior to gesture
    });
  }
}

/**
 * Plays a short two-tone alert chime unless muted.
 */
export async function playStopAlertBeep(muted: boolean): Promise<void> {
  if (muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const now = ctx.currentTime;
    const tones: Array<{ start: number; duration: number; freq: number }> = [
      { start: now, duration: 0.14, freq: 880 },
      { start: now + 0.18, duration: 0.2, freq: 660 },
    ];

    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, tone.start);

      gain.gain.setValueAtTime(0.0001, tone.start);
      gain.gain.exponentialRampToValueAtTime(0.24, tone.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, tone.start + tone.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(tone.start);
      osc.stop(tone.start + tone.duration + 0.01);
    }
  } catch {
    // Audio playback can fail gracefully if blocked by OS policy
  }
}
