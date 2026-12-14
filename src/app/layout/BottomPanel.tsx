import { useState } from 'react';
import { Braces, Cable, Terminal, Trash } from 'lucide-react';
import { ConnectionsList } from '../../components/connections/ConnectionsList';
import { JsonProjectEditor } from '../../components/json/JsonProjectEditor';
import { SimulationConsole } from '../../components/simulation/SimulationConsole';
import { useEditorStore } from '../../store/editor-store';

type Tab = 'console' | 'connections' | 'json';

interface BottomPanelProps {
  showJsonTab?: boolean;
}

export function BottomPanel({ showJsonTab = true }: BottomPanelProps) {
  const [tab, setTab] = useState<Tab>('console');
  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);
  const messages = useEditorStore((state) => state.messages);
  const clearConsole = useEditorStore((state) => state.clearConsole);

  const tabClassName = (active: boolean) =>
    `inline-flex h-9 items-center gap-1.5 border-b-2 px-2.5 text-[11px] font-medium transition ${
      active
        ? 'border-emerald-400 text-emerald-300'
        : 'border-transparent text-slate-500 hover:text-slate-300'
    }`;

  const activeTab: Tab = tab === 'json' && !showJsonTab ? 'console' : tab;
  const isJson = activeTab === 'json';

  return (
    <section
      className={`flex h-full shrink-0 flex-col border-t border-slate-800 bg-slate-900/40 ${
        isJson ? 'md:h-72' : 'md:h-40'
      }`}
    >
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-slate-800 px-2">
        <div className="flex h-full items-center gap-1" role="tablist" aria-label="Panel inferior">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'console'}
            onClick={() => setTab('console')}
            className={tabClassName(activeTab === 'console')}
          >
            <Terminal className="size-3.5" />
            Consola
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'connections'}
            onClick={() => setTab('connections')}
            className={tabClassName(activeTab === 'connections')}
          >
            <Cable className="size-3.5" />
            Conexiones
            <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              {edges.length}
            </span>
          </button>
          {showJsonTab && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'json'}
              onClick={() => setTab('json')}
              className={tabClassName(activeTab === 'json')}
            >
              <Braces className="size-3.5" />
              JSON
              <span className="rounded-full bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                {nodes.length}
              </span>
            </button>
          )}
        </div>

        {activeTab === 'console' && (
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
        {activeTab === 'console' && <SimulationConsole />}
        {activeTab === 'connections' && <ConnectionsList />}
        {activeTab === 'json' && <JsonProjectEditor />}
      </div>
    </section>
  );
}
