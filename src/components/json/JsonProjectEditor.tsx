import { useEffect, useMemo, useState } from 'react';
import { Check } from 'lucide-react';
import { parseSimulation } from '../../storage/simulation-db';
import { useEditorStore } from '../../store/editor-store';

export function JsonProjectEditor() {
  const projectName = useEditorStore((state) => state.projectName);
  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);
  const importProject = useEditorStore((state) => state.importProject);

  const currentJson = useMemo(
    () => JSON.stringify({ projectName, nodes, edges }, null, 2),
    [projectName, nodes, edges],
  );

  const [text, setText] = useState(currentJson);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!dirty) setText(currentJson);
  }, [currentJson, dirty]);

  const handleChange = (value: string) => {
    setText(value);
    setDirty(true);
    setStatus(null);
  };

  const applyChanges = () => {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(text);
    } catch (error) {
      setStatus({
        tone: 'error',
        text: `JSON no válido: ${
          error instanceof Error ? error.message : 'error de sintaxis'
        }.`,
      });
      return;
    }

    if (
      !parsedJson ||
      typeof parsedJson !== 'object' ||
      !Array.isArray((parsedJson as { nodes?: unknown }).nodes) ||
      !Array.isArray((parsedJson as { edges?: unknown }).edges)
    ) {
      setStatus({ tone: 'error', text: 'El JSON debe incluir los arrays «nodes» y «edges».' });
      return;
    }

    const snapshot = parseSimulation(text);
    if (!snapshot) {
      setStatus({
        tone: 'error',
        text: 'Proyecto no válido: cada nodo necesita id, position y un data.kind de componente válido (p. ej. «BATTERY»), y los cables deben apuntar a nodos existentes.',
      });
      return;
    }

    importProject(snapshot);
    setDirty(false);
    setStatus({
      tone: 'ok',
      text: `Proyecto actualizado: ${snapshot.nodes.length} componentes y ${snapshot.edges.length} cables.`,
    });
  };

  const reset = () => {
    setText(currentJson);
    setDirty(false);
    setStatus(null);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-3 py-2">
        <p className="font-mono text-[10px] text-slate-500">
          {nodes.length} {nodes.length === 1 ? 'componente' : 'componentes'} · {edges.length}{' '}
          {edges.length === 1 ? 'cable' : 'cables'}
        </p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={reset}
            disabled={!dirty}
            className="rounded-md border border-slate-700 bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-300 transition hover:border-slate-500 hover:text-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Restablecer
          </button>
          <button
            type="button"
            onClick={applyChanges}
            disabled={!dirty}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-semibold text-emerald-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-emerald-500/30 disabled:text-emerald-200/40"
          >
            <Check className="size-3.5" />
            Aplicar cambios
          </button>
        </div>
      </div>

      <textarea
        value={text}
        onChange={(event) => handleChange(event.target.value)}
        spellCheck={false}
        aria-label="Editor JSON del proyecto"
        className="min-h-0 flex-1 resize-none bg-slate-950 px-3 py-2 font-mono text-[11px] leading-relaxed text-slate-300 outline-none"
      />

      {status && (
        <p
          className={`shrink-0 border-t px-3 py-2 text-[11px] ${
            status.tone === 'ok'
              ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-300'
              : 'border-amber-500/20 bg-amber-500/10 text-amber-300'
          }`}
        >
          {status.text}
        </p>
      )}
    </div>
  );
}
