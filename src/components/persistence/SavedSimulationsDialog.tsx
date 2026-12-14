import { useEffect, useState } from 'react';
import { Database, FolderOpen, Save, Trash2, X } from 'lucide-react';
import { listSimulations } from '../../storage/simulation-db';
import type { SimulationSummary } from '../../storage/simulation-db';
import { useEditorStore } from '../../store/editor-store';

interface SavedSimulationsDialogProps {
  open: boolean;
  onClose: () => void;
}

export function SavedSimulationsDialog({ open, onClose }: SavedSimulationsDialogProps) {
  const projectName = useEditorStore((state) => state.projectName);
  const saveCurrentSimulation = useEditorStore((state) => state.saveCurrentSimulation);
  const loadSavedSimulation = useEditorStore((state) => state.loadSavedSimulation);
  const deleteSavedSimulation = useEditorStore((state) => state.deleteSavedSimulation);

  const [items, setItems] = useState<SimulationSummary[]>([]);
  const [name, setName] = useState(projectName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      setItems(await listSimulations());
      setError(null);
    } catch {
      setError('IndexedDB no está disponible en este navegador.');
    }
  };

  useEffect(() => {
    if (!open) return;
    setName(projectName);
    void refresh();
  }, [open, projectName]);

  if (!open) return null;

  const handleSave = async () => {
    setBusy(true);
    const success = await saveCurrentSimulation(name.trim() || 'Simulación');
    if (success) await refresh();
    setBusy(false);
  };

  const handleLoad = async (id: string) => {
    setBusy(true);
    const success = await loadSavedSimulation(id);
    setBusy(false);
    if (success) onClose();
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    await deleteSavedSimulation(id);
    await refresh();
    setBusy(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Simulaciones guardadas"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-md flex-col overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
          <div className="flex items-center gap-2 text-slate-200">
            <Database className="size-4 text-emerald-400" />
            <h2 className="text-sm font-semibold">Simulaciones guardadas</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="grid size-7 place-items-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="border-b border-slate-800 px-4 py-3">
          <label
            htmlFor="saved-simulation-name"
            className="text-[10px] font-semibold uppercase tracking-wider text-slate-500"
          >
            Guardar circuito actual
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="saved-simulation-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  void handleSave();
                }
              }}
              placeholder="Nombre de la simulación"
              className="min-w-0 flex-1 rounded-md border border-slate-800 bg-slate-950 px-2 py-1.5 text-[11px] text-slate-200 outline-none transition placeholder:text-slate-600 focus:border-emerald-500/50"
            />
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={busy}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save className="size-3.5" />
              Guardar
            </button>
          </div>
          <p className="mt-1 text-[10px] text-slate-600">
            Se guarda en IndexedDB como objeto JSON.
          </p>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-3">
          {error && (
            <p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-300">
              {error}
            </p>
          )}

          {!error && items.length === 0 && (
            <p className="py-6 text-center text-[11px] text-slate-500">
              Todavía no hay simulaciones guardadas.
            </p>
          )}

          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-950 px-2.5 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-200">{item.name}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">
                    {new Date(item.updatedAt).toLocaleString('es')} · {item.components} comp. ·{' '}
                    {item.cables} cables
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleLoad(item.id)}
                    disabled={busy}
                    title="Abrir simulación"
                    aria-label={`Abrir ${item.name}`}
                    className="grid size-7 place-items-center rounded-md border border-slate-700 bg-slate-800 text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-50"
                  >
                    <FolderOpen className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(item.id)}
                    disabled={busy}
                    title="Eliminar simulación"
                    aria-label={`Eliminar ${item.name}`}
                    className="grid size-7 place-items-center rounded-md border border-red-500/30 bg-red-500/10 text-red-300 transition hover:border-red-500/50 hover:bg-red-500/20 disabled:opacity-50"
                  >
                    <Trash2 className="size-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
