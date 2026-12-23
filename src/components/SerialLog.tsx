import { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Terminal, Trash2 } from 'lucide-react';

export interface SerialLogEntry {
  id: number;
  timestamp: string;
  direction: 'TX' | 'RX' | 'SYS';
  text: string;
}

interface SerialLogProps {
  entries: SerialLogEntry[];
  isOpen: boolean;
  onToggle: () => void;
  onClear: () => void;
}

export function SerialLog({ entries, isOpen, onToggle, onClear }: SerialLogProps) {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [entries, isOpen]);

  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/80 overflow-hidden">
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
        className="flex items-center justify-between px-3.5 py-2.5 cursor-pointer select-none hover:bg-slate-800/60 transition"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-4 h-4 text-slate-400 shrink-0" />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
            Serial Log
          </span>
          <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-400">
            {entries.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClear();
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-700/80 bg-slate-800 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-slate-700 hover:text-white cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            Clear
          </button>
          {isOpen ? (
            <ChevronUp className="w-4 h-4 text-slate-400" />
          ) : (
            <ChevronDown className="w-4 h-4 text-slate-400" />
          )}
        </div>
      </div>

      {isOpen && (
        <div
          ref={listRef}
          className="h-44 overflow-y-auto border-t border-slate-800 bg-slate-950/90 px-3 py-2 font-mono text-xs space-y-1"
        >
          {entries.length === 0 ? (
            <p className="text-slate-600 py-4 text-center">No serial traffic logged yet.</p>
          ) : (
            entries.map((entry) => {
              const badgeClass =
                entry.direction === 'TX'
                  ? 'text-sky-400'
                  : entry.direction === 'RX'
                    ? 'text-emerald-400'
                    : 'text-amber-400';
              const arrow =
                entry.direction === 'TX' ? 'TX ->' : entry.direction === 'RX' ? 'RX <-' : 'SYS  ';

              return (
                <div key={entry.id} className="flex items-start gap-2 leading-snug break-all">
                  <span className="text-slate-600 shrink-0">{entry.timestamp}</span>
                  <span className={`font-bold shrink-0 ${badgeClass}`}>{arrow}</span>
                  <span className="text-slate-200">{entry.text}</span>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
}
