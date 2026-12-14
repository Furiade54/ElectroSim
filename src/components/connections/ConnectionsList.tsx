import { ArrowRight, Unplug } from 'lucide-react';
import { describePin } from '../../circuit/catalog';
import { findWireColor } from '../../circuit/wires';
import { useEditorStore } from '../../store/editor-store';

export function ConnectionsList() {
  const nodes = useEditorStore((state) => state.nodes);
  const edges = useEditorStore((state) => state.edges);

  if (edges.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <Unplug className="size-4 text-slate-600" />
        <p className="text-xs font-medium text-slate-500">Sin conexiones activas</p>
        <p className="text-[11px] text-slate-600">
          Conecta dos terminales arrastrando de un pin a otro.
        </p>
      </div>
    );
  }

  const nodesById = new Map(nodes.map((node) => [node.id, node]));

  return (
    <ul className="space-y-1.5 p-3">
      {edges.map((edge, index) => {
        const sourceNode = nodesById.get(edge.source);
        const targetNode = nodesById.get(edge.target);
        const wireColor = findWireColor(edge.data?.wireColor);

        return (
          <li
            key={edge.id}
            className="flex items-center gap-2 rounded-md border border-slate-800 bg-slate-900/60 px-3 py-1.5 text-[11px]"
          >
            <span className="w-5 shrink-0 text-right font-mono text-[10px] text-slate-600">
              {index + 1}
            </span>
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: wireColor.color }}
              aria-hidden="true"
            />
            <span className="truncate text-slate-300">
              {sourceNode ? describePin(sourceNode, edge.sourceHandle) : 'Componente eliminado'}
            </span>
            <ArrowRight className="size-3.5 shrink-0 text-emerald-400" />
            <span className="truncate text-slate-300">
              {targetNode ? describePin(targetNode, edge.targetHandle) : 'Componente eliminado'}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
