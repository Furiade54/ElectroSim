import { useState } from 'react';
import { Braces, CircuitBoard, FolderOpen, Play, Share2, Square } from 'lucide-react';
import { SavedSimulationsDialog } from '../../components/persistence/SavedSimulationsDialog';
import { ShareProjectDialog } from '../../components/persistence/ShareProjectDialog';
import { useEditorStore } from '../../store/editor-store';
import type { SimulationStatus } from '../../types';

const STATUS_META: Record<SimulationStatus, { label: string; dot: string; text: string }> = {
  idle: { label: 'En espera', dot: 'bg-slate-500', text: 'text-slate-400' },
  running: { label: 'Simulando', dot: 'bg-emerald-400 animate-pulse', text: 'text-emerald-400' },
  stopped: { label: 'Detenida', dot: 'bg-amber-400', text: 'text-amber-400' },
};

interface TopBarProps {
  jsonOpen?: boolean;
  onToggleJson?: () => void;
}

export function TopBar({ jsonOpen = false, onToggleJson }: TopBarProps = {}) {
  const projectName = useEditorStore((state) => state.projectName);
  const setProjectName = useEditorStore((state) => state.setProjectName);
  const status = useEditorStore((state) => state.status);
  const startSimulation = useEditorStore((state) => state.startSimulation);
  const stopSimulation = useEditorStore((state) => state.stopSimulation);
  const [savedOpen, setSavedOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  const meta = STATUS_META[status];

  return (
    <>
      <header className="electro-topbar flex h-14 shrink-0 items-center justify-between gap-2 border-b border-slate-800 bg-slate-900/70 px-3 sm:gap-4 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <div className="grid size-8 shrink-0 place-items-center rounded-md bg-emerald-500/10 ring-1 ring-emerald-500/30">
            <CircuitBoard className="size-5 text-emerald-400" />
          </div>
          <div className="leading-tight">
            <h1 className="text-sm font-semibold tracking-wide text-slate-100">ElectroSim</h1>
            <p className="hidden text-[11px] text-slate-500 sm:block">
              Simulador de circuitos electrónicos
            </p>
          </div>
        </div>

        <label className="hidden items-center gap-2 rounded-md border border-slate-800 bg-slate-950/60 px-3 py-1.5 sm:flex">
          <span className="text-[10px] uppercase tracking-wider text-slate-500">Proyecto</span>
          <input
            value={projectName}
            onChange={(event) => setProjectName(event.target.value)}
            placeholder="Sin nombre"
            aria-label="Nombre del proyecto"
            maxLength={60}
            className="w-40 bg-transparent text-xs font-medium text-slate-300 outline-none placeholder:text-slate-600 focus:text-slate-100"
          />
        </label>

        <div className="electro-actions flex min-w-0 shrink-0 items-center gap-2 sm:gap-3">
          <div className={`flex items-center gap-2 ${meta.text}`}>
            <span className={`size-2 rounded-full ${meta.dot}`} />
            <span className="hidden text-xs sm:inline">{meta.label}</span>
          </div>

          <button
            type="button"
            onClick={() => setSavedOpen(true)}
            title="Simulaciones guardadas"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-500/40 hover:text-emerald-300 sm:px-3 sm:text-xs"
          >
            <FolderOpen className="size-3.5" />
            <span className="hidden sm:inline">Guardados</span>
          </button>

          <button
            type="button"
            onClick={() => setShareOpen(true)}
            title="Compartir o exportar proyecto"
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-emerald-500/40 hover:text-emerald-300 sm:px-3 sm:text-xs"
          >
            <Share2 className="size-3.5" />
            <span className="hidden sm:inline">Compartir</span>
          </button>

          {onToggleJson && (
            <button
              type="button"
              onClick={onToggleJson}
              aria-pressed={jsonOpen}
              title={jsonOpen ? 'Cerrar editor JSON' : 'Abrir editor JSON en split'}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] font-semibold transition sm:px-3 sm:text-xs ${
                jsonOpen
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300'
              }`}
            >
              <Braces className="size-3.5" />
              JSON
            </button>
          )}

          <button
            type="button"
            aria-label="Iniciar simulación"
            onClick={startSimulation}
            disabled={status === 'running'}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-emerald-500/30 disabled:text-emerald-200/40 sm:px-3.5 sm:text-xs"
          >
            <Play className="size-3.5 fill-current" />
            <span className="hidden min-[390px]:inline">PLAY</span>
          </button>

          <button
            type="button"
            aria-label="Detener simulación"
            onClick={stopSimulation}
            disabled={status === 'idle'}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 transition hover:border-red-500/40 hover:bg-slate-700 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40 sm:px-3.5 sm:text-xs"
          >
            <Square className="size-3.5 fill-current" />
            <span className="hidden min-[390px]:inline">STOP</span>
          </button>
        </div>
      </header>

      <SavedSimulationsDialog open={savedOpen} onClose={() => setSavedOpen(false)} />
      <ShareProjectDialog open={shareOpen} onClose={() => setShareOpen(false)} />
    </>
  );
}
