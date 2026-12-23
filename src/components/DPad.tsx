import type React from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Square } from 'lucide-react';

export type DriveDirection = 'F' | 'B' | 'L' | 'R';

interface DPadProps {
  activeDirection: DriveDirection | null;
  disabled: boolean;
  onDriveStart: (dir: DriveDirection) => void;
  onDriveStop: () => void;
  onImmediateStop: () => void;
}

interface DirectionButtonConfig {
  dir: DriveDirection;
  label: string;
  code: string;
  gridClass: string;
  Icon: typeof ArrowUp;
}

const DIRECTION_BUTTONS: DirectionButtonConfig[] = [
  { dir: 'F', label: 'FWD', code: 'F', gridClass: 'col-start-2 row-start-1', Icon: ArrowUp },
  { dir: 'L', label: 'LEFT', code: 'L', gridClass: 'col-start-1 row-start-2', Icon: ArrowLeft },
  { dir: 'R', label: 'RIGHT', code: 'R', gridClass: 'col-start-3 row-start-2', Icon: ArrowRight },
  { dir: 'B', label: 'BACK', code: 'B', gridClass: 'col-start-2 row-start-3', Icon: ArrowDown },
];

export function DPad({
  activeDirection,
  disabled,
  onDriveStart,
  onDriveStop,
  onImmediateStop,
}: DPadProps) {
  const preventContext = (e: React.MouseEvent | React.SyntheticEvent) => {
    e.preventDefault();
  };

  return (
    <div className="grid grid-cols-3 grid-rows-3 gap-2.5 max-w-[320px] w-full mx-auto">
      {DIRECTION_BUTTONS.map(({ dir, label, code, gridClass, Icon }) => {
        const isActive = activeDirection === dir;
        return (
          <button
            key={dir}
            type="button"
            disabled={disabled}
            aria-label={`${label} (${code})`}
            onContextMenu={preventContext}
            onPointerDown={(e) => {
              if (disabled) return;
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              onDriveStart(dir);
            }}
            onPointerUp={(e) => {
              if (disabled) return;
              e.preventDefault();
              onDriveStop();
            }}
            onPointerLeave={() => {
              if (disabled) return;
              onDriveStop();
            }}
            onPointerCancel={() => {
              if (disabled) return;
              onDriveStop();
            }}
            className={`${gridClass} dpad-control touch-none select-none flex flex-col items-center justify-center min-h-[70px] rounded-2xl border transition-all duration-75 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              isActive
                ? 'bg-sky-500/25 border-sky-400 text-sky-200 shadow-[0_0_24px_rgba(56,189,248,0.35)] scale-[0.96]'
                : 'bg-slate-900/90 border-slate-700/80 text-slate-100 hover:bg-slate-800/90 hover:border-slate-600 active:scale-[0.96]'
            }`}
          >
            <Icon className={`w-7 h-7 mb-0.5 ${isActive ? 'text-sky-300' : 'text-slate-200'}`} />
            <span className="text-xs font-bold tracking-wider">
              {label} <span className="text-slate-400 font-mono">({code})</span>
            </span>
          </button>
        );
      })}

      {/* Center STOP button */}
      <button
        type="button"
        disabled={disabled}
        aria-label="STOP (S)"
        onContextMenu={preventContext}
        onPointerDown={(e) => {
          if (disabled) return;
          if (e.pointerType === 'mouse' && e.button !== 0) return;
          e.preventDefault();
          onImmediateStop();
        }}
        className="col-start-2 row-start-2 dpad-control touch-none select-none flex flex-col items-center justify-center min-h-[70px] rounded-2xl border border-rose-500/60 bg-rose-950/70 text-rose-100 hover:bg-rose-900/70 active:bg-rose-600 active:scale-[0.95] transition-all duration-75 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-inner"
      >
        <Square className="w-6 h-6 mb-0.5 fill-rose-400 text-rose-400" />
        <span className="text-xs font-bold tracking-wider">
          STOP <span className="text-rose-300/80 font-mono">(S)</span>
        </span>
      </button>
    </div>
  );
}
