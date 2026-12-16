import type { ComponentKind } from '../../types';

/**
 * Modelo de conectividad eléctrica independiente del editor visual.
 *
 * La conectividad depende únicamente de la identidad de los terminales:
 * componente + pin. El identificador de un cable nunca forma parte del nodo
 * eléctrico resultante; solo se usa como referencia externa (p. ej. para la
 * animación de corriente).
 */

/** Cable mínimo necesario para construir la conectividad. */
export interface ElectricalWire {
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

export interface ElectricalNode {
  id: string;
  data: {
    kind: ComponentKind;
    closed?: boolean;
  };
}

/** Clave estable de un terminal: `componente:pin`. */
export function pinKey(nodeId: string, pinId: string) {
  return `${nodeId}:${pinId}`;
}

/**
 * Une los pines que están conectados por cables en nodos eléctricos.
 * Los interruptores cerrados también unen sus dos terminales.
 * Devuelve una función que traduce un pin a su nodo eléctrico.
 */
export function buildElectricalNodes(
  edges: readonly ElectricalWire[],
  nodes: readonly ElectricalNode[],
) {
  const parent = new Map<string, string>();

  const find = (key: string): string => {
    const current = parent.get(key);
    if (!current || current === key) return key;
    const root = find(current);
    parent.set(key, root);
    return root;
  };

  const union = (first: string, second: string) => {
    const rootA = find(first);
    const rootB = find(second);
    if (rootA !== rootB) parent.set(rootA, rootB);
  };

  for (const edge of edges) {
    if (!edge.sourceHandle || !edge.targetHandle) continue;
    union(
      pinKey(edge.source, edge.sourceHandle),
      pinKey(edge.target, edge.targetHandle),
    );
  }

  for (const node of nodes) {
    if (node.data.kind === 'SWITCH' && (node.data.closed ?? false)) {
      union(pinKey(node.id, 'terminal1'), pinKey(node.id, 'terminal2'));
    }
  }

  const grounds = nodes.filter((node) => node.data.kind === 'GROUND');
  for (const ground of grounds.slice(1)) {
    union(pinKey(grounds[0].id, 'ground'), pinKey(ground.id, 'ground'));
  }

  return (nodeId: string, pinId: string) => find(pinKey(nodeId, pinId));
}
