import { useState } from 'react';
import { Cable, Terminal, Trash } from 'lucide-react';
import { ConnectionsList } from '../../components/connections/ConnectionsList';
import { SimulationConsole } from '../../components/simulation/SimulationConsole';
import { useEditorStore } from '../../store/editor-store';

type Tab = 'console' | 'connections';

export function BottomPanel() {
  const [tab, setTab] = useState<Tab>('console');
  const edges = useEditorStore((state) => state.edges);
  const messages = useEditorStore((state) => state.messages);
  const clearConsole = useEditorStore((state) => state.clearConsole);

  const tabClassName = (active: boolean) =>
    `inline-flex h-9 items-center gap-1.5 border-b-2 px-2.5 text-[11px] font-medium transition ${
      active
        ? 'border-emerald-400 text-emerald-300'
        : 'border-transparent text-slate-500 hover:text-slate-300'
    }`;

  return (
    <section className="flex h-full shrink-0 flex-col border-t border-slate-800 bg-slate-900/40 md:h-40">
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-800 px-2">
        <div className="flex h-full items-center gap-1" role="tablist" aria-label="Panel inferior">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'console'}
            onClick={() => setTab('console')}
            className={tabClassName(tab === 'console')}
          >
            <Terminal className="size-3.5" />
            Consola
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'connections'}
            onClick={() => setTab('connections')}
            className={tabClassName(tab === 'connections')}
          >
            <Cable className="size-3.5" />
            Conexiones
            <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              {edges.length}
            </span>
          </button>
        </div>

        {tab === 'console' && (
          <button
            type="button"
            onClick={clearConsole}
            disabled={messages.length === 0}
            className="inline-flex items-center gap-1.5 rounded px-1.5 py-1 text-[11px] text-slate-500 transition hover:bg-slate-800 hover:text-slate-300 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash className="size-3.5" />
            Limpiar
          </button>
        )}
      </div>

      <div className="flex min-h-0 flex-1 flex-col">
        {tab === 'console' ? <SimulationConsole /> : <ConnectionsList />}
      </div>
    </section>
  );
}
