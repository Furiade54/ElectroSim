import type { Edge } from '@xyflow/react';

export interface EdgeEndpoints {
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

/**
 * Genera un identificador descriptivo y estable a partir de los terminales
 * reales del cable. Así el ID siempre refleja los extremos que conecta, incluso
 * si después se intercambian los pines de un componente.
 */
export function createEdgeId({
  source,
  sourceHandle,
  target,
  targetHandle,
}: EdgeEndpoints): string {
  return `xy-edge__${encodeURIComponent(source)}:${encodeURIComponent(
    sourceHandle ?? '',
  )}-${encodeURIComponent(target)}:${encodeURIComponent(targetHandle ?? '')}`;
}

/**
 * Reconstruye el ID de cada cable desde sus terminales actuales. Si dos cables
 * comparten los mismos extremos, añade un sufijo para mantener los IDs únicos.
 */
export function normalizeEdgeIds(edges: Edge[]): Edge[] {
  const used = new Set<string>();
  return edges.map((edge) => {
    const base = createEdgeId(edge);
    let id = base;
    let suffix = 2;
    while (used.has(id)) {
      id = `${base}~${suffix}`;
      suffix += 1;
    }
    used.add(id);
    return id === edge.id ? edge : { ...edge, id };
  });
}
