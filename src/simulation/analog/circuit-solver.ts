import {
  COMPONENT_BY_KIND,
  DEFAULT_BUZZER_RESISTANCE,
  DEFAULT_POTENTIOMETER_POSITION,
  DEFAULT_POTENTIOMETER_RESISTANCE,
  DEFAULT_RESISTANCE,
  findLedColor,
} from '../../circuit/catalog';
import { buildElectricalNodes, pinKey } from '../../circuit/model/electrical-nodes';
import { resolveWaterSensor } from '../../circuit/water-sensor';
import type { CircuitNode, ComponentKind } from '../../types';
import type { CircuitSnapshot } from '../types';

/**
 * Nivel matemático del análisis eléctrico.
 *
 * Resuelve redes resistivas de corriente continua mediante análisis nodal
 * modificado (MNA): incógnitas = tensiones de nodo + corrientes de fuentes de
 * tensión ideales. Los LEDs se modelan como diodos ideales con tensión directa
 * Vf y se resuelven por iteración de estados (encendido/apagado).
 *
 * Las comprobaciones de Ohm, Kirchhoff y balance de potencia se calculan sobre
 * la misma solución para garantizar coherencia entre todos los componentes.
 */

const SOLVER_EPSILON = 1e-9;
const LAW_TOLERANCE = 1e-6;
const MAX_LED_ITERATIONS = 20;
const MIN_RESISTANCE = 1e-6;

export interface ElectricalLawCheck {
  passed: boolean;
  maxResidual: number;
  tolerance: number;
}

export interface PowerBalanceCheck extends ElectricalLawCheck {
  suppliedPower: number;
  consumedPower: number;
  residual: number;
}

export interface CircuitSolutionChecks {
  /** Comprueba V = I × R en cada resistencia. */
  ohm: ElectricalLawCheck;
  /** Ley de Kirchhoff de corrientes: suma de corrientes por nodo ≈ 0. */
  kcl: ElectricalLawCheck;
  /** Ley de Kirchhoff de tensiones: suma de caídas en cada malla ≈ 0. */
  kvl: ElectricalLawCheck;
  /** Potencia entregada por las fuentes = potencia consumida. */
  powerBalance: PowerBalanceCheck;
}

export interface SolvedCircuitNode {
  /** Identificador estable: pin lexicográficamente menor del nodo eléctrico. */
  id: string;
  /** Pines que forman el nodo eléctrico (`componente:pin`). */
  pins: string[];
  voltage: number;
}

export interface SolvedCircuitComponent {
  nodeId: string;
  kind: ComponentKind;
  /** Caída de tensión del pin de referencia (positivo/ánodo/terminal 1) al otro. */
  voltage: number | null;
  /** Corriente en la misma dirección de referencia. */
  current: number | null;
  /** Potencia absorbida (V·I); negativa en una fuente que suministra. */
  power: number | null;
  conducting: boolean;
  /** Solo para LEDs: tensión directa o inversa según la polarización. */
  polarity?: 'forward' | 'reverse';
}

export interface CircuitSolution {
  success: boolean;
  error?: string;
  iterations: number;
  nodes: SolvedCircuitNode[];
  /** Tensión de cada pin del circuito; null si pertenece a una isla sin referencia. */
  pinVoltages: Record<string, number | null>;
  components: Record<string, SolvedCircuitComponent>;
  checks: CircuitSolutionChecks;
}

interface ResistorBranch {
  key: string;
  componentId: string;
  kind: ComponentKind;
  a: string;
  b: string;
  resistance: number;
}

interface VoltageSourceBranch {
  key: string;
  componentId: string;
  kind: ComponentKind;
  positive: string;
  negative: string;
  voltage: number;
}

interface LedModel {
  componentId: string;
  anode: string;
  cathode: string;
  forwardVoltage: number;
}

interface CircuitModels {
  nodeAt: (nodeId: string, pinId: string) => string;
  groundRoot: string;
  resistorBranches: ResistorBranch[];
  fixedSources: VoltageSourceBranch[];
  leds: LedModel[];
}

interface IterationSolved {
  rootVoltages: Map<string, number>;
  activeRoots: Set<string>;
  sourceCurrents: Map<string, number>;
  activeSources: VoltageSourceBranch[];
  activeResistors: ResistorBranch[];
}

interface CheckBranch {
  key: string;
  type: 'resistor' | 'source' | 'led';
  a: string;
  b: string;
  voltage: number;
  current: number;
  power: number;
}

function failedSolution(error: string, iterations = 0): CircuitSolution {
  const failedCheck = (): ElectricalLawCheck => ({
    passed: false,
    maxResidual: 0,
    tolerance: LAW_TOLERANCE,
  });
  return {
    success: false,
    error,
    iterations,
    nodes: [],
    pinVoltages: {},
    components: {},
    checks: {
      ohm: failedCheck(),
      kcl: failedCheck(),
      kvl: failedCheck(),
      powerBalance: {
        ...failedCheck(),
        suppliedPower: 0,
        consumedPower: 0,
        residual: 0,
      },
    },
  };
}

function usedPinsOf(nodeId: string, edges: CircuitSnapshot['edges']) {
  const used = new Set<string>();
  for (const edge of edges) {
    if (edge.source === nodeId && edge.sourceHandle) used.add(edge.sourceHandle);
    if (edge.target === nodeId && edge.targetHandle) used.add(edge.targetHandle);
  }
  return [...used];
}

function isValidEdge(
  edge: CircuitSnapshot['edges'][number],
  nodesById: Map<string, CircuitNode>,
) {
  if (!edge.sourceHandle || !edge.targetHandle) return false;
  const source = nodesById.get(edge.source);
  const target = nodesById.get(edge.target);
  if (!source || !target) return false;
  const sourcePins = COMPONENT_BY_KIND[source.data.kind]?.pins ?? [];
  const targetPins = COMPONENT_BY_KIND[target.data.kind]?.pins ?? [];
  return (
    sourcePins.some((pin) => pin.id === edge.sourceHandle) &&
    targetPins.some((pin) => pin.id === edge.targetHandle)
  );
}

function buildCircuitModels(
  snapshot: CircuitSnapshot,
): { models?: CircuitModels; error?: string } {
  const nodesById = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const validEdges = snapshot.edges.filter((edge) => isValidEdge(edge, nodesById));
  const nodeAt = buildElectricalNodes(validEdges, snapshot.nodes);

  const sources = snapshot.nodes.filter(
    (node) => node.data.kind === 'BATTERY' || node.data.kind === 'POWER_SUPPLY',
  );
  if (sources.length === 0) {
    return { error: 'No hay ninguna fuente de alimentación para fijar la referencia.' };
  }

  const groundRoot = nodeAt(sources[0].id, 'negative');
  const resistorBranches: ResistorBranch[] = [];
  const fixedSources: VoltageSourceBranch[] = [];
  const leds: LedModel[] = [];

  for (const node of snapshot.nodes) {
    const kind = node.data.kind;
    const definition = COMPONENT_BY_KIND[kind];
    if (!definition) continue;

    switch (kind) {
      case 'BATTERY':
      case 'POWER_SUPPLY': {
        const voltage = node.data.voltage ?? definition.voltage ?? 0;
        const positive = nodeAt(node.id, 'positive');
        const negative = nodeAt(node.id, 'negative');
        if (positive === negative) {
          if (Math.abs(voltage) > SOLVER_EPSILON) {
            return {
              error: `Cortocircuito: el positivo y el negativo de ${definition.name} (${node.id}) están unidos.`,
            };
          }
          break;
        }
        fixedSources.push({
          key: `${node.id}:source`,
          componentId: node.id,
          kind,
          positive,
          negative,
          voltage,
        });
        break;
      }
      case 'RESISTOR':
      case 'BUZZER': {
        const resistance =
          node.data.resistance ??
          definition.resistance ??
          (kind === 'BUZZER' ? DEFAULT_BUZZER_RESISTANCE : DEFAULT_RESISTANCE);
        if (!Number.isFinite(resistance) || resistance <= 0) {
          return { error: `Resistencia inválida en ${definition.name} (${node.id}).` };
        }
        resistorBranches.push({
          key: `${node.id}:main`,
          componentId: node.id,
          kind,
          a: nodeAt(node.id, 'terminal1'),
          b: nodeAt(node.id, 'terminal2'),
          resistance,
        });
        break;
      }
      case 'POTENTIOMETER': {
        const base =
          node.data.resistance ??
          definition.resistance ??
          DEFAULT_POTENTIOMETER_RESISTANCE;
        if (!Number.isFinite(base) || base <= 0) {
          return { error: `Resistencia inválida en ${definition.name} (${node.id}).` };
        }
        const position = Math.min(
          1,
          Math.max(0, node.data.position ?? DEFAULT_POTENTIOMETER_POSITION),
        );
        resistorBranches.push(
          {
            key: `${node.id}:terminal1-wiper`,
            componentId: node.id,
            kind,
            a: nodeAt(node.id, 'terminal1'),
            b: nodeAt(node.id, 'wiper'),
            resistance: Math.max(base * position, MIN_RESISTANCE),
          },
          {
            key: `${node.id}:wiper-terminal2`,
            componentId: node.id,
            kind,
            a: nodeAt(node.id, 'wiper'),
            b: nodeAt(node.id, 'terminal2'),
            resistance: Math.max(base * (1 - position), MIN_RESISTANCE),
          },
        );
        break;
      }
      case 'WATER_GLASS': {
        const sensor = resolveWaterSensor(node, usedPinsOf(node.id, validEdges));
        if (
          sensor.conducting &&
          sensor.resistance !== null &&
          sensor.resistance > 0 &&
          sensor.pinA &&
          sensor.pinB
        ) {
          resistorBranches.push({
            key: `${node.id}:electrodes`,
            componentId: node.id,
            kind,
            a: nodeAt(node.id, sensor.pinA.id),
            b: nodeAt(node.id, sensor.pinB.id),
            resistance: sensor.resistance,
          });
        }
        break;
      }
      case 'LED': {
        const anode = nodeAt(node.id, 'anode');
        const cathode = nodeAt(node.id, 'cathode');
        if (anode === cathode) break;
        leds.push({
          componentId: node.id,
          anode,
          cathode,
          forwardVoltage: findLedColor(node.data.ledColor).forwardVoltage,
        });
        break;
      }
      // SWITCH cerrado ya está unido en buildElectricalNodes.
      // CAPACITOR es circuito abierto en DC; el transistor no es lineal.
      default:
        break;
    }
  }

  return {
    models: {
      nodeAt,
      groundRoot,
      resistorBranches,
      fixedSources,
      leds,
    },
  };
}

function solveLinearSystem(matrix: number[][], rhs: number[]): number[] | null {
  const size = rhs.length;
  if (size === 0) return [];
  const augmented = matrix.map((row, index) => [...row, rhs[index]]);

  for (let col = 0; col < size; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < size; row += 1) {
      if (Math.abs(augmented[row][col]) > Math.abs(augmented[pivot][col])) {
        pivot = row;
      }
    }
    if (Math.abs(augmented[pivot][col]) < 1e-12) return null;
    if (pivot !== col) {
      [augmented[col], augmented[pivot]] = [augmented[pivot], augmented[col]];
    }

    const pivotValue = augmented[col][col];
    for (let index = col; index <= size; index += 1) {
      augmented[col][index] /= pivotValue;
    }

    for (let row = 0; row < size; row += 1) {
      if (row === col) continue;
      const factor = augmented[row][col];
      if (Math.abs(factor) < 1e-15) continue;
      for (let index = col; index <= size; index += 1) {
        augmented[row][index] -= factor * augmented[col][index];
      }
    }
  }

  return augmented.map((row) => row[size]);
}

function solveForLedStates(
  models: CircuitModels,
  ledStates: Map<string, boolean>,
): { solved?: IterationSolved; error?: string } {
  const voltageSources: VoltageSourceBranch[] = [...models.fixedSources];
  for (const led of models.leds) {
    if (!ledStates.get(led.componentId)) continue;
    voltageSources.push({
      key: `led:${led.componentId}`,
      componentId: led.componentId,
      kind: 'LED',
      positive: led.anode,
      negative: led.cathode,
      voltage: led.forwardVoltage,
    });
  }

  // Solo se resuelve la isla conectada a la referencia (negativo de la primera fuente).
  const adjacency = new Map<string, Set<string>>();
  const addGraphEdge = (a: string, b: string) => {
    if (a === b) return;
    const linksA = adjacency.get(a);
    if (linksA) linksA.add(b);
    else adjacency.set(a, new Set([b]));
    const linksB = adjacency.get(b);
    if (linksB) linksB.add(a);
    else adjacency.set(b, new Set([a]));
  };
  for (const branch of models.resistorBranches) addGraphEdge(branch.a, branch.b);
  for (const source of voltageSources) addGraphEdge(source.positive, source.negative);

  const activeRoots = new Set<string>([models.groundRoot]);
  const queue = [models.groundRoot];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of adjacency.get(current) ?? []) {
      if (activeRoots.has(next)) continue;
      activeRoots.add(next);
      queue.push(next);
    }
  }

  const activeResistors = models.resistorBranches.filter(
    (branch) =>
      branch.a !== branch.b &&
      activeRoots.has(branch.a) &&
      activeRoots.has(branch.b),
  );

  const activeSources: VoltageSourceBranch[] = [];
  for (const source of voltageSources) {
    if (!activeRoots.has(source.positive) || !activeRoots.has(source.negative)) continue;
    if (source.positive === source.negative) {
      if (Math.abs(source.voltage) > SOLVER_EPSILON) {
        return {
          error: `Fuente en cortocircuito (${source.componentId}).`,
        };
      }
      continue;
    }
    activeSources.push(source);
  }

  const nodeRoots = [...activeRoots]
    .filter((root) => root !== models.groundRoot)
    .sort();
  const nodeIndex = new Map(nodeRoots.map((root, index) => [root, index]));
  const nodeCount = nodeRoots.length;
  const size = nodeCount + activeSources.length;

  const matrix = Array.from({ length: size }, () => new Array<number>(size).fill(0));
  const rhs = new Array<number>(size).fill(0);

  // Estampado de resistencias: G = 1/R.
  for (const branch of activeResistors) {
    const conductance = 1 / branch.resistance;
    const indexA = nodeIndex.get(branch.a);
    const indexB = nodeIndex.get(branch.b);
    if (indexA !== undefined) matrix[indexA][indexA] += conductance;
    if (indexB !== undefined) matrix[indexB][indexB] += conductance;
    if (indexA !== undefined && indexB !== undefined) {
      matrix[indexA][indexB] -= conductance;
      matrix[indexB][indexA] -= conductance;
    }
  }

  // Estampado de fuentes de tensión ideales (y LEDs encendidos como Vf).
  activeSources.forEach((source, offset) => {
    const row = nodeCount + offset;
    const col = row;
    const indexP = nodeIndex.get(source.positive);
    const indexN = nodeIndex.get(source.negative);

    if (indexP !== undefined) {
      matrix[indexP][col] += 1;
      matrix[row][indexP] += 1;
    }
    if (indexN !== undefined) {
      matrix[indexN][col] -= 1;
      matrix[row][indexN] -= 1;
    }
    rhs[row] = source.voltage;
  });

  const vector = solveLinearSystem(matrix, rhs);
  if (!vector) {
    return {
      error:
        'El sistema de ecuaciones no tiene solución única (circuito inconsistente o sin referencia).',
    };
  }

  const rootVoltages = new Map<string, number>();
  rootVoltages.set(models.groundRoot, 0);
  nodeRoots.forEach((root, index) => {
    const value = vector[index];
    rootVoltages.set(root, Math.abs(value) < 1e-12 ? 0 : value);
  });

  const sourceCurrents = new Map<string, number>();
  activeSources.forEach((source, offset) => {
    const value = vector[nodeCount + offset];
    sourceCurrents.set(source.key, Math.abs(value) < 1e-12 ? 0 : value);
  });

  return {
    solved: {
      rootVoltages,
      activeRoots,
      sourceCurrents,
      activeSources,
      activeResistors,
    },
  };
}

function computeKvlResidual(activeRoots: Set<string>, branches: CheckBranch[]) {
  const graphBranches = branches.filter((branch) => branch.a !== branch.b);
  if (graphBranches.length === 0) return 0;

  const adjacency = new Map<string, { edgeIndex: number; to: string }[]>();
  const addAdjacency = (from: string, to: string, edgeIndex: number) => {
    const list = adjacency.get(from);
    if (list) list.push({ edgeIndex, to });
    else adjacency.set(from, [{ edgeIndex, to }]);
  };
  graphBranches.forEach((branch, edgeIndex) => {
    addAdjacency(branch.a, branch.b, edgeIndex);
    addAdjacency(branch.b, branch.a, edgeIndex);
  });

  const start = [...activeRoots][0] ?? graphBranches[0].a;
  const visited = new Set<string>([start]);
  const parentEdge = new Map<string, { parent: string; edgeIndex: number }>();
  const queue = [start];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const { edgeIndex, to } of adjacency.get(current) ?? []) {
      if (visited.has(to)) continue;
      visited.add(to);
      parentEdge.set(to, { parent: current, edgeIndex });
      queue.push(to);
    }
  }

  const treeEdgeIndices = new Set(
    [...parentEdge.values()].map((entry) => entry.edgeIndex),
  );
  const treeAdjacency = new Map<string, { edgeIndex: number; to: string }[]>();
  const addTreeAdjacency = (from: string, to: string, edgeIndex: number) => {
    const list = treeAdjacency.get(from);
    if (list) list.push({ edgeIndex, to });
    else treeAdjacency.set(from, [{ edgeIndex, to }]);
  };
  for (const [child, { parent, edgeIndex }] of parentEdge) {
    addTreeAdjacency(parent, child, edgeIndex);
    addTreeAdjacency(child, parent, edgeIndex);
  }

  const findTreePath = (from: string, to: string) => {
    const previous = new Map<string, { from: string; edgeIndex: number }>();
    const seen = new Set<string>([from]);
    const pathQueue = [from];
    while (pathQueue.length > 0) {
      const current = pathQueue.shift()!;
      if (current === to) break;
      for (const { edgeIndex, to: next } of treeAdjacency.get(current) ?? []) {
        if (seen.has(next)) continue;
        seen.add(next);
        previous.set(next, { from: current, edgeIndex });
        pathQueue.push(next);
      }
    }

    const steps: { from: string; to: string; edgeIndex: number }[] = [];
    let current = to;
    while (current !== from) {
      const entry = previous.get(current);
      if (!entry) break;
      steps.push({ from: entry.from, to: current, edgeIndex: entry.edgeIndex });
      current = entry.from;
    }
    return steps.reverse();
  };

  let maxResidual = 0;
  graphBranches.forEach((branch, edgeIndex) => {
    if (treeEdgeIndices.has(edgeIndex)) return;
    const path = findTreePath(branch.a, branch.b);
    let sum = 0;
    for (const step of path) {
      const treeBranch = graphBranches[step.edgeIndex];
      const forward = step.from === treeBranch.a && step.to === treeBranch.b;
      sum += forward ? treeBranch.voltage : -treeBranch.voltage;
    }
    // Cierre de la malla: se recorre la rama no perteneciente al árbol en sentido inverso.
    sum -= branch.voltage;
    maxResidual = Math.max(maxResidual, Math.abs(sum));
  });

  return maxResidual;
}

function makeCheck(maxResidual: number): ElectricalLawCheck {
  return {
    passed: maxResidual <= LAW_TOLERANCE,
    maxResidual,
    tolerance: LAW_TOLERANCE,
  };
}

/**
 * Resuelve un circuito de corriente continua mediante análisis nodal
 * modificado y verifica las leyes eléctricas sobre la solución obtenida.
 */
export function solveCircuit(snapshot: CircuitSnapshot): CircuitSolution {
  const built = buildCircuitModels(snapshot);
  if (!built.models) {
    return failedSolution(built.error ?? 'No se pudo construir el modelo eléctrico.');
  }
  const models = built.models;

  const ledStates = new Map<string, boolean>(
    models.leds.map((led) => [led.componentId, false]),
  );
  let iterations = 0;
  let finalSolved: IterationSolved | null = null;
  let converged = false;

  for (let iteration = 1; iteration <= MAX_LED_ITERATIONS; iteration += 1) {
    iterations = iteration;
    const solvedResult = solveForLedStates(models, ledStates);
    if (!solvedResult.solved) {
      return failedSolution(
        solvedResult.error ?? 'No se pudo resolver el sistema eléctrico.',
        iterations,
      );
    }
    const solved = solvedResult.solved;
    let changed = false;

    for (const led of models.leds) {
      const isOn = ledStates.get(led.componentId) ?? false;
      if (isOn) {
        const current = solved.sourceCurrents.get(`led:${led.componentId}`) ?? 0;
        if (current < -SOLVER_EPSILON) {
          ledStates.set(led.componentId, false);
          changed = true;
        }
      } else {
        const anodeVoltage = solved.rootVoltages.get(led.anode);
        const cathodeVoltage = solved.rootVoltages.get(led.cathode);
        if (
          anodeVoltage !== undefined &&
          cathodeVoltage !== undefined &&
          anodeVoltage - cathodeVoltage > led.forwardVoltage + SOLVER_EPSILON
        ) {
          ledStates.set(led.componentId, true);
          changed = true;
        }
      }
    }

    finalSolved = solved;
    if (!changed) {
      converged = true;
      break;
    }
  }

  if (!converged || !finalSolved) {
    return failedSolution(
      'El estado de los LEDs no convergió tras varias iteraciones.',
      iterations,
    );
  }

  const { rootVoltages, activeRoots, sourceCurrents } = finalSolved;

  // Mapa de pines por nodo eléctrico y tensiones por pin.
  const pinsByRoot = new Map<string, string[]>();
  const pinVoltages: Record<string, number | null> = {};
  for (const node of snapshot.nodes) {
    const definition = COMPONENT_BY_KIND[node.data.kind];
    if (!definition) continue;
    for (const pin of definition.pins) {
      const root = models.nodeAt(node.id, pin.id);
      const key = pinKey(node.id, pin.id);
      const voltage = rootVoltages.get(root);
      pinVoltages[key] = voltage === undefined ? null : voltage;
      const pins = pinsByRoot.get(root);
      if (pins) pins.push(key);
      else pinsByRoot.set(root, [key]);
    }
  }

  const nodes: SolvedCircuitNode[] = [];
  for (const [root, pins] of pinsByRoot) {
    const voltage = rootVoltages.get(root);
    if (voltage === undefined) continue;
    const sortedPins = [...pins].sort();
    nodes.push({ id: sortedPins[0], pins: sortedPins, voltage });
  }
  nodes.sort((first, second) => first.id.localeCompare(second.id));

  const components: Record<string, SolvedCircuitComponent> = {};
  for (const node of snapshot.nodes) {
    components[node.id] = {
      nodeId: node.id,
      kind: node.data.kind,
      voltage: null,
      current: null,
      power: null,
      conducting: false,
    };
  }

  const checkBranches: CheckBranch[] = [];

  // Resultados de ramas resistivas agrupadas por componente.
  const resistorGroups = new Map<
    string,
    { branch: ResistorBranch; voltage: number; current: number; power: number }[]
  >();
  for (const branch of finalSolved.activeResistors) {
    const voltageA = rootVoltages.get(branch.a);
    const voltageB = rootVoltages.get(branch.b);
    if (voltageA === undefined || voltageB === undefined) continue;
    const voltage = voltageA - voltageB;
    const current = voltage / branch.resistance;
    const power = voltage * current;
    const list = resistorGroups.get(branch.componentId);
    const entry = { branch, voltage, current, power };
    if (list) list.push(entry);
    else resistorGroups.set(branch.componentId, [entry]);
    checkBranches.push({
      key: branch.key,
      type: 'resistor',
      a: branch.a,
      b: branch.b,
      voltage,
      current,
      power,
    });
  }

  for (const [componentId, entries] of resistorGroups) {
    const first = entries[0];
    if (first.branch.kind === 'POTENTIOMETER') {
      const voltageA = rootVoltages.get(models.nodeAt(componentId, 'terminal1'));
      const voltageB = rootVoltages.get(models.nodeAt(componentId, 'terminal2'));
      const power = entries.reduce((sum, entry) => sum + entry.power, 0);
      components[componentId] = {
        ...components[componentId],
        voltage: voltageA !== undefined && voltageB !== undefined ? voltageA - voltageB : null,
        current: first.current,
        power,
        conducting: entries.some((entry) => Math.abs(entry.current) > SOLVER_EPSILON),
      };
    } else {
      components[componentId] = {
        ...components[componentId],
        voltage: first.voltage,
        current: first.current,
        power: first.power,
        conducting: Math.abs(first.current) > SOLVER_EPSILON,
      };
    }
  }

  // Resultados de fuentes ideales.
  for (const source of finalSolved.activeSources) {
    if (source.kind === 'LED') continue;
    const current = sourceCurrents.get(source.key);
    if (current === undefined) continue;
    const power = source.voltage * current;
    components[source.componentId] = {
      ...components[source.componentId],
      voltage: source.voltage,
      current,
      power,
      conducting: Math.abs(current) > SOLVER_EPSILON,
    };
    checkBranches.push({
      key: source.key,
      type: 'source',
      a: source.positive,
      b: source.negative,
      voltage: source.voltage,
      current,
      power,
    });
  }

  // Resultados de LEDs (encendidos o en corte).
  for (const led of models.leds) {
    const isOn = ledStates.get(led.componentId) ?? false;
    const indexKey = `led:${led.componentId}`;
    const anodeVoltage = rootVoltages.get(led.anode);
    const cathodeVoltage = rootVoltages.get(led.cathode);
    const drop =
      anodeVoltage !== undefined && cathodeVoltage !== undefined
        ? anodeVoltage - cathodeVoltage
        : null;

    if (isOn) {
      const current = sourceCurrents.get(indexKey) ?? 0;
      const voltage = led.forwardVoltage;
      const power = voltage * current;
      components[led.componentId] = {
        ...components[led.componentId],
        voltage,
        current,
        power,
        conducting: current > SOLVER_EPSILON,
        polarity: 'forward',
      };
      checkBranches.push({
        key: indexKey,
        type: 'led',
        a: led.anode,
        b: led.cathode,
        voltage,
        current,
        power,
      });
    } else {
      components[led.componentId] = {
        ...components[led.componentId],
        voltage: drop,
        current: 0,
        power: 0,
        conducting: false,
        ...(drop !== null
          ? { polarity: drop < -SOLVER_EPSILON ? 'reverse' : 'forward' }
          : {}),
      };
    }
  }

  // Ley de Ohm: V = I × R en cada resistencia.
  let ohmResidual = 0;
  for (const branch of checkBranches) {
    if (branch.type !== 'resistor') continue;
    const resistor = finalSolved.activeResistors.find((item) => item.key === branch.key);
    if (!resistor) continue;
    const expectedCurrent = branch.voltage / resistor.resistance;
    ohmResidual = Math.max(
      ohmResidual,
      Math.abs(branch.current - expectedCurrent),
      Math.abs(branch.voltage - branch.current * resistor.resistance),
    );
  }

  // Ley de Kirchhoff de corrientes: suma de corrientes que salen de cada nodo ≈ 0.
  const nodeResiduals = new Map<string, number>();
  for (const root of activeRoots) nodeResiduals.set(root, 0);
  for (const branch of checkBranches) {
    nodeResiduals.set(branch.a, (nodeResiduals.get(branch.a) ?? 0) + branch.current);
    nodeResiduals.set(branch.b, (nodeResiduals.get(branch.b) ?? 0) - branch.current);
  }
  let kclResidual = 0;
  for (const value of nodeResiduals.values()) {
    kclResidual = Math.max(kclResidual, Math.abs(value));
  }

  // Ley de Kirchhoff de tensiones sobre mallas fundamentales.
  const kvlResidual = computeKvlResidual(activeRoots, checkBranches);

  // Balance de potencia: potencia entregada frente a potencia consumida.
  let suppliedPower = 0;
  let consumedPower = 0;
  for (const branch of checkBranches) {
    if (branch.type === 'source') suppliedPower += -branch.power;
    else consumedPower += branch.power;
  }
  const powerResidual = Math.abs(suppliedPower - consumedPower);

  return {
    success: true,
    iterations,
    nodes,
    pinVoltages,
    components,
    checks: {
      ohm: makeCheck(ohmResidual),
      kcl: makeCheck(kclResidual),
      kvl: makeCheck(kvlResidual),
      powerBalance: {
        ...makeCheck(powerResidual),
        suppliedPower,
        consumedPower,
        residual: powerResidual,
      },
    },
  };
}
