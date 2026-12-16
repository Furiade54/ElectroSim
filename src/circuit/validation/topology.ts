import {
  COMPONENT_BY_KIND,
  type PinDefinition,
} from '../catalog';
import { buildElectricalNodes, pinKey } from '../model/electrical-nodes';
import type { CircuitNodeData, ComponentKind } from '../../types';

/**
 * Motor de validación de topología eléctrica.
 *
 * Trabaja únicamente con componentes (id + data) y conexiones (extremos y
 * terminales). No conoce posiciones, estilos, zoom ni el estado del editor
 * visual, por lo que puede usarse desde el simulador, la interfaz o pruebas.
 */

export interface TopologyNode {
  id: string;
  data: CircuitNodeData;
}

export interface TopologyEdge {
  id?: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

export interface TopologySnapshot {
  nodes: readonly TopologyNode[];
  edges: readonly TopologyEdge[];
}

export type TopologyIssueSeverity = 'error' | 'warning' | 'info';

export type TopologyIssueCode =
  | 'invalid-edge'
  | 'duplicate-edge'
  | 'floating-terminal'
  | 'missing-source'
  | 'short-circuit'
  | 'open-circuit';

export interface TopologyIssue {
  code: TopologyIssueCode;
  severity: TopologyIssueSeverity;
  message: string;
  nodeIds?: string[];
  edgeIds?: string[];
  pinIds?: string[];
}

export interface TopologyValidationResult {
  /** `true` si no hay ningún problema con severidad `error`. */
  valid: boolean;
  issues: TopologyIssue[];
}

function componentName(kind: ComponentKind) {
  return COMPONENT_BY_KIND[kind]?.name ?? kind;
}

function nodeLabel(node: TopologyNode) {
  return `${componentName(node.data.kind)} (${node.id})`;
}

function findPin(kind: ComponentKind, pinId: string): PinDefinition | undefined {
  return COMPONENT_BY_KIND[kind]?.pins.find((pin) => pin.id === pinId);
}

function addConductiveLink(
  adjacency: Map<string, Set<string>>,
  first: string,
  second: string,
) {
  if (first === second) return;
  const firstLinks = adjacency.get(first);
  if (firstLinks) firstLinks.add(second);
  else adjacency.set(first, new Set([second]));

  const secondLinks = adjacency.get(second);
  if (secondLinks) secondLinks.add(first);
  else adjacency.set(second, new Set([first]));
}

function hasConductivePath(
  adjacency: Map<string, Set<string>>,
  start: string,
  target: string,
) {
  if (start === target) return true;
  const visited = new Set<string>([start]);
  const queue: string[] = [start];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of adjacency.get(current) ?? []) {
      if (next === target) return true;
      if (visited.has(next)) continue;
      visited.add(next);
      queue.push(next);
    }
  }
  return false;
}

/**
 * Construye el grafo de conducción interna de los componentes. Los cables ya
 * están colapsados en nodos eléctricos (`nodeAt`); aquí solo se añaden los
 * enlaces conductores propios de cada componente.
 */
function buildConductiveAdjacency(
  nodes: readonly TopologyNode[],
  nodeAt: (nodeId: string, pinId: string) => string,
) {
  const adjacency = new Map<string, Set<string>>();

  const linkPins = (nodeId: string, kind: ComponentKind, pins: string[]) => {
    const roots = [
      ...new Set(
        pins
          .filter((pinId) => findPin(kind, pinId))
          .map((pinId) => nodeAt(nodeId, pinId)),
      ),
    ];
    for (let i = 0; i < roots.length; i += 1) {
      for (let j = i + 1; j < roots.length; j += 1) {
        addConductiveLink(adjacency, roots[i], roots[j]);
      }
    }
  };

  for (const node of nodes) {
    const kind = node.data.kind;
    switch (kind) {
      case 'RESISTOR':
      case 'BUZZER':
      case 'LDR':
      case 'NTC':
      case 'PTC':
      case 'INDUCTOR':
      case 'ELECTROLYTIC_CAPACITOR':
      case 'CAPACITOR':
        linkPins(node.id, kind, ['terminal1', 'terminal2']);
        break;
      case 'DIODE':
      case 'SCHOTTKY':
      case 'ZENER':
      case 'LED':
        linkPins(node.id, kind, ['anode', 'cathode']);
        break;
      case 'SWITCH':
        if (node.data.closed ?? false) linkPins(node.id, kind, ['terminal1', 'terminal2']);
        break;
      case 'POTENTIOMETER':
        linkPins(node.id, kind, ['terminal1', 'wiper', 'terminal2']);
        break;
      case 'WATER_GLASS':
        linkPins(node.id, kind, ['surfaceLeft', 'deepLeft', 'surfaceRight', 'deepRight']);
        break;
      case 'NPN_TRANSISTOR':
        // Enlaces internos potenciales: base-emisor y colector-emisor.
        linkPins(node.id, kind, ['base', 'emitter']);
        linkPins(node.id, kind, ['collector', 'emitter']);
        break;
      case 'BATTERY':
      case 'POWER_SUPPLY':
        // La fuente no se enlaza internamente para no ocultar cortocircuitos.
        break;
    }
  }

  return adjacency;
}

export function validateTopology({
  nodes,
  edges,
}: TopologySnapshot): TopologyValidationResult {
  const issues: TopologyIssue[] = [];
  if (nodes.length === 0) return { valid: true, issues };

  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const validEdges: TopologyEdge[] = [];
  const seenConnections = new Set<string>();
  const connectedPins = new Map<string, Set<string>>();

  const markPinConnected = (nodeId: string, pinId: string) => {
    const pins = connectedPins.get(nodeId);
    if (pins) pins.add(pinId);
    else connectedPins.set(nodeId, new Set([pinId]));
  };

  for (const edge of edges) {
    const sourceNode = nodesById.get(edge.source);
    const targetNode = nodesById.get(edge.target);
    const edgeIds = edge.id ? [edge.id] : undefined;

    if (!sourceNode || !targetNode) {
      const missing = !sourceNode ? edge.source : edge.target;
      issues.push({
        code: 'invalid-edge',
        severity: 'error',
        message: `Cable inválido: conecta con un componente inexistente (${missing}).`,
        ...(edgeIds ? { edgeIds } : {}),
      });
      continue;
    }

    if (!edge.sourceHandle || !edge.targetHandle) {
      issues.push({
        code: 'invalid-edge',
        severity: 'error',
        message: `Cable inválido entre ${nodeLabel(sourceNode)} y ${nodeLabel(targetNode)}: falta indicar el terminal de origen o de destino.`,
        ...(edgeIds ? { edgeIds } : {}),
        nodeIds: [sourceNode.id, targetNode.id],
      });
      continue;
    }

    const sourcePin = findPin(sourceNode.data.kind, edge.sourceHandle);
    const targetPin = findPin(targetNode.data.kind, edge.targetHandle);
    if (!sourcePin || !targetPin) {
      const missingPin = !sourcePin
        ? `el terminal «${edge.sourceHandle}» no existe en ${nodeLabel(sourceNode)}`
        : `el terminal «${edge.targetHandle}» no existe en ${nodeLabel(targetNode)}`;
      issues.push({
        code: 'invalid-edge',
        severity: 'error',
        message: `Cable inválido: ${missingPin}.`,
        ...(edgeIds ? { edgeIds } : {}),
        nodeIds: [sourceNode.id, targetNode.id],
        pinIds: [edge.sourceHandle, edge.targetHandle],
      });
      continue;
    }

    const firstPin = pinKey(edge.source, edge.sourceHandle);
    const secondPin = pinKey(edge.target, edge.targetHandle);
    const connectionKey =
      firstPin < secondPin ? `${firstPin}|${secondPin}` : `${secondPin}|${firstPin}`;
    if (seenConnections.has(connectionKey)) {
      issues.push({
        code: 'duplicate-edge',
        severity: 'warning',
        message: `Cable duplicado entre ${nodeLabel(sourceNode)} · ${sourcePin.label} y ${nodeLabel(targetNode)} · ${targetPin.label}.`,
        ...(edgeIds ? { edgeIds } : {}),
        nodeIds: [sourceNode.id, targetNode.id],
        pinIds: [edge.sourceHandle, edge.targetHandle],
      });
      continue;
    }
    seenConnections.add(connectionKey);

    markPinConnected(edge.source, edge.sourceHandle);
    markPinConnected(edge.target, edge.targetHandle);
    validEdges.push(edge);
  }

  // Terminales de cada componente que no participan en ninguna conexión válida.
  for (const node of nodes) {
    const definition = COMPONENT_BY_KIND[node.data.kind];
    if (!definition) continue;
    const connected = connectedPins.get(node.id);
    for (const pin of definition.pins) {
      if (connected?.has(pin.id)) continue;
      issues.push({
        code: 'floating-terminal',
        severity: 'warning',
        message: `Terminal flotante: ${nodeLabel(node)} · ${pin.label} (${pin.shortLabel}) no está conectado.`,
        nodeIds: [node.id],
        pinIds: [pin.id],
      });
    }
  }

  const nodeAt = buildElectricalNodes(validEdges, nodes);
  const sources = nodes.filter(
    (node) => node.data.kind === 'BATTERY' || node.data.kind === 'POWER_SUPPLY',
  );

  if (sources.length === 0) {
    issues.push({
      code: 'missing-source',
      severity: 'error',
      message: 'No hay ninguna fuente de alimentación en el circuito.',
    });
  }

  const adjacency = buildConductiveAdjacency(nodes, nodeAt);
  const hasOpenSwitch = nodes.some(
    (node) => node.data.kind === 'SWITCH' && !(node.data.closed ?? false),
  );

  for (const source of sources) {
    const positive = nodeAt(source.id, 'positive');
    const negative = nodeAt(source.id, 'negative');
    const sourceLabel = source.data.kind === 'POWER_SUPPLY' ? 'la fuente' : 'la batería';

    if (positive === negative) {
      issues.push({
        code: 'short-circuit',
        severity: 'error',
        message: `Cortocircuito: el positivo y el negativo de ${sourceLabel} están unidos sin pasar por ningún componente.`,
        nodeIds: [source.id],
        pinIds: ['positive', 'negative'],
      });
      continue;
    }

    if (!hasConductivePath(adjacency, positive, negative)) {
      issues.push({
        code: 'open-circuit',
        severity: 'error',
        message: `Circuito abierto: no hay un camino conductor completo entre el positivo y el negativo de ${sourceLabel}${hasOpenSwitch ? ' (revisa el interruptor abierto)' : ''}.`,
        nodeIds: [source.id],
        pinIds: ['positive', 'negative'],
      });
    }
  }

  return {
    valid: issues.every((issue) => issue.severity !== 'error'),
    issues,
  };
}
