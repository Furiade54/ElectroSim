import {
  COMPONENT_BY_KIND,
  DEFAULT_BUZZER_RESISTANCE,
  DEFAULT_POTENTIOMETER_POSITION,
  DEFAULT_POTENTIOMETER_RESISTANCE,
  DEFAULT_RESISTANCE,
  findLedColor,
  effectiveResistance,
  isExtraResistive,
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
 * Vf y se resuelven por iteración determinista de estados.
 *
 * El solucionador no devuelve componentes, tensiones ni corrientes cuando el
 * sistema es incompatible, indeterminado, está mal condicionado, no converge
 * o incumple las leyes eléctricas: en esos casos solo entrega diagnósticos.
 */

export interface CircuitSolverOptions {
  /** Tolerancia absoluta de las leyes físicas (Ohm, KCL, KVL, consistencia, potencia). */
  lawTolerance?: number;
  /** Tolerancia relativa al mayor elemento para considerar un pivote nulo. */
  pivotTolerance?: number;
  /** Tolerancia para decidir si un sistema singular es compatible o incompatible. */
  consistencyTolerance?: number;
  /** Número de condición máximo aceptable; por encima se rechaza la solución. */
  maxConditionNumber?: number;
  /** Máximo de iteraciones de estado de los LEDs. */
  maxIterations?: number;
  /** Tolerancia de conmutación de LEDs (tensión en V y corriente en A). */
  convergenceTolerance?: number;
}

export const DEFAULT_SOLVER_OPTIONS: Required<CircuitSolverOptions> = {
  lawTolerance: 1e-6,
  pivotTolerance: 1e-14,
  consistencyTolerance: 1e-8,
  maxConditionNumber: 1e12,
  maxIterations: 20,
  convergenceTolerance: 1e-9,
};

export type CircuitSolutionStatus =
  | 'unique'
  | 'inconsistent'
  | 'indeterminate'
  | 'ill-conditioned'
  | 'no-reference'
  | 'non-convergent'
  | 'unsupported'
  | 'invalid';

export type SolverDiagnosticCode =
  | 'no-reference'
  | 'short-circuited-source'
  | 'incompatible-sources'
  | 'floating-node'
  | 'singular-matrix'
  | 'ill-conditioned-matrix'
  | 'invalid-component-value'
  | 'unsupported-component'
  | 'model-limitation'
  | 'led-oscillation'
  | 'led-max-iterations'
  | 'law-check-failed';

export interface SolverDiagnostic {
  code: SolverDiagnosticCode;
  severity: 'warning' | 'error';
  message: string;
  nodeIds?: string[];
  componentIds?: string[];
  pinIds?: string[];
}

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
  /** V = I × R en cada resistencia. */
  ohm: ElectricalLawCheck;
  /** Ley de Kirchhoff de corrientes: suma de corrientes por nodo ≈ 0. */
  kcl: ElectricalLawCheck;
  /** Ley de Kirchhoff de tensiones: suma de caídas en cada malla ≈ 0. */
  kvl: ElectricalLawCheck;
  /** Coherencia entre tensiones de nodo, tensión de componente y corriente de rama. */
  consistency: ElectricalLawCheck;
  /** Potencia entregada por fuentes = potencia consumida, con signos consistentes. */
  powerBalance: PowerBalanceCheck;
}

export interface SolverMatrixInfo {
  equations: number;
  unknowns: number;
  rank: number;
  conditionNumber: number | null;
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
  /** Solo para LEDs: polarización directa o inversa. */
  polarity?: 'forward' | 'reverse';
}

export interface CircuitSolution {
  success: boolean;
  status: CircuitSolutionStatus;
  error?: string;
  diagnostics: SolverDiagnostic[];
  iterations: number;
  matrix: SolverMatrixInfo | null;
  nodes: SolvedCircuitNode[];
  /** Tensión de cada pin; vacío si la solución no es válida. */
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
  kind: ComponentKind;
  breakdownVoltage?: number;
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

type LinearSolveStatus = 'unique' | 'inconsistent' | 'indeterminate' | 'ill-conditioned';

interface LinearSystemResult {
  status: LinearSolveStatus;
  solution?: number[];
  matrix: SolverMatrixInfo;
  diagnostics: SolverDiagnostic[];
}

type LedIterationResult =
  | { solved: IterationSolved; matrix: SolverMatrixInfo }
  | {
      failure: {
        status: CircuitSolutionStatus;
        diagnostics: SolverDiagnostic[];
        matrix: SolverMatrixInfo | null;
      };
    };

interface CheckBranch {
  key: string;
  type: 'resistor' | 'source' | 'led';
  componentId: string;
  a: string;
  b: string;
  voltage: number;
  current: number;
  power: number;
}

function resolveOptions(options: CircuitSolverOptions = {}): Required<CircuitSolverOptions> {
  const merged = { ...DEFAULT_SOLVER_OPTIONS, ...options };
  const nonNegative = (value: number, fallback: number) =>
    Number.isFinite(value) && value >= 0 ? value : fallback;
  const positive = (value: number, fallback: number) =>
    Number.isFinite(value) && value > 0 ? value : fallback;
  return {
    lawTolerance: nonNegative(merged.lawTolerance, DEFAULT_SOLVER_OPTIONS.lawTolerance),
    pivotTolerance: nonNegative(
      merged.pivotTolerance,
      DEFAULT_SOLVER_OPTIONS.pivotTolerance,
    ),
    consistencyTolerance: nonNegative(
      merged.consistencyTolerance,
      DEFAULT_SOLVER_OPTIONS.consistencyTolerance,
    ),
    maxConditionNumber: positive(
      merged.maxConditionNumber,
      DEFAULT_SOLVER_OPTIONS.maxConditionNumber,
    ),
    maxIterations: Math.max(
      1,
      Math.floor(
        positive(merged.maxIterations, DEFAULT_SOLVER_OPTIONS.maxIterations),
      ),
    ),
    convergenceTolerance: nonNegative(
      merged.convergenceTolerance,
      DEFAULT_SOLVER_OPTIONS.convergenceTolerance,
    ),
  };
}

function failedChecks(): CircuitSolutionChecks {
  const failedCheck = (): ElectricalLawCheck => ({
    passed: false,
    maxResidual: 0,
    tolerance: DEFAULT_SOLVER_OPTIONS.lawTolerance,
  });
  return {
    ohm: failedCheck(),
    kcl: failedCheck(),
    kvl: failedCheck(),
    consistency: failedCheck(),
    powerBalance: {
      ...failedCheck(),
      suppliedPower: 0,
      consumedPower: 0,
      residual: 0,
    },
  };
}

function failedSolution(input: {
  status: CircuitSolutionStatus;
  diagnostics: SolverDiagnostic[];
  error?: string;
  iterations?: number;
  matrix?: SolverMatrixInfo | null;
  checks?: CircuitSolutionChecks;
}): CircuitSolution {
  const firstError = input.diagnostics.find((item) => item.severity === 'error')?.message;
  return {
    success: false,
    status: input.status,
    error: input.error ?? firstError ?? 'No se pudo resolver el circuito.',
    diagnostics: input.diagnostics,
    iterations: input.iterations ?? 0,
    matrix: input.matrix ?? null,
    nodes: [],
    pinVoltages: {},
    components: {},
    checks: input.checks ?? failedChecks(),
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

function buildCircuitModels(snapshot: CircuitSnapshot): {
  models?: CircuitModels;
  diagnostics: SolverDiagnostic[];
  status?: CircuitSolutionStatus;
} {
  const diagnostics: SolverDiagnostic[] = [];
  const nodesById = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const validEdges = snapshot.edges.filter((edge) => isValidEdge(edge, nodesById));
  const nodeAt = buildElectricalNodes(validEdges, snapshot.nodes);

  const sources = snapshot.nodes.filter(
    (node) => node.data.kind === 'BATTERY' || node.data.kind === 'POWER_SUPPLY',
  );
  if (sources.length === 0) {
    diagnostics.push({
      code: 'no-reference',
      severity: 'error',
      message:
        'No hay ninguna fuente de alimentación: falta una referencia eléctrica para resolver el circuito.',
    });
    return { diagnostics, status: 'no-reference' };
  }

  const transistor = snapshot.nodes.find((node) => node.data.kind === 'NPN_TRANSISTOR');
  if (transistor) {
    diagnostics.push({
      code: 'unsupported-component',
      severity: 'error',
      message:
        'El transistor NPN no está soportado por el solucionador nodal lineal; se requiere un modelo no lineal específico.',
      componentIds: [transistor.id],
    });
    return { diagnostics, status: 'unsupported' };
  }

  const ground = snapshot.nodes.find((node) => node.data.kind === 'GROUND' && usedPinsOf(node.id, validEdges).includes('ground'));
  const groundRoot = ground ? nodeAt(ground.id, 'ground') : nodeAt(sources[0].id, 'negative');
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
          if (Math.abs(voltage) > DEFAULT_SOLVER_OPTIONS.convergenceTolerance) {
            diagnostics.push({
              code: 'short-circuited-source',
              severity: 'error',
              message: `Cortocircuito: el positivo y el negativo de ${definition.name} (${node.id}) están unidos.`,
              componentIds: [node.id],
              pinIds: ['positive', 'negative'],
            });
            return { diagnostics, status: 'inconsistent' };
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
      case 'LDR':
      case 'NTC':
      case 'PTC':
      case 'INDUCTOR':
      case 'BUZZER': {
        const resistance = isExtraResistive(kind) ? effectiveResistance(node.data) :
          node.data.resistance ??
          definition.resistance ??
          (kind === 'BUZZER' ? DEFAULT_BUZZER_RESISTANCE : DEFAULT_RESISTANCE);
        if (!Number.isFinite(resistance) || resistance <= 0) {
          diagnostics.push({
            code: 'invalid-component-value',
            severity: 'error',
            message: `Resistencia inválida en ${definition.name} (${node.id}).`,
            componentIds: [node.id],
          });
          return { diagnostics, status: 'invalid' };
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
          diagnostics.push({
            code: 'invalid-component-value',
            severity: 'error',
            message: `Resistencia inválida en ${definition.name} (${node.id}).`,
            componentIds: [node.id],
          });
          return { diagnostics, status: 'invalid' };
        }
        const position = Math.min(
          1,
          Math.max(0, node.data.position ?? DEFAULT_POTENTIOMETER_POSITION),
        );
        if (position <= 0 || position >= 1) {
          diagnostics.push({
            code: 'model-limitation',
            severity: 'warning',
            message: `El potenciómetro (${node.id}) está en un extremo: el tramo de resistencia nula se modela con 1 nΩ como salvaguarda numérica.`,
            componentIds: [node.id],
          });
        }
        resistorBranches.push(
          {
            key: `${node.id}:terminal1-wiper`,
            componentId: node.id,
            kind,
            a: nodeAt(node.id, 'terminal1'),
            b: nodeAt(node.id, 'wiper'),
            resistance: Math.max(base * position, 1e-9),
          },
          {
            key: `${node.id}:wiper-terminal2`,
            componentId: node.id,
            kind,
            a: nodeAt(node.id, 'wiper'),
            b: nodeAt(node.id, 'terminal2'),
            resistance: Math.max(base * (1 - position), 1e-9),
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
      case 'DIODE':
      case 'SCHOTTKY':
      case 'ZENER':
      case 'LED': {
        const anode = nodeAt(node.id, 'anode');
        const cathode = nodeAt(node.id, 'cathode');
        if (anode === cathode) break;
        leds.push({
          componentId: node.id,
          anode,
          cathode,
          kind,
          forwardVoltage: kind === 'LED' ? findLedColor(node.data.ledColor).forwardVoltage : definition.forwardVoltage ?? 0.7,
          breakdownVoltage: definition.breakdownVoltage,
        });
        break;
      }
      case 'ELECTROLYTIC_CAPACITOR':
      case 'CAPACITOR':
        diagnostics.push({
          code: 'model-limitation',
          severity: 'warning',
          message: `El capacitor (${node.id}) se modela como circuito abierto en corriente continua.`,
          componentIds: [node.id],
        });
        break;
      // SWITCH cerrado ya está unido en buildElectricalNodes.
      // Otros componentes sin modelo lineal se tratan de forma explícita.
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
    diagnostics,
  };
}

/**
 * Resuelve A·x = b con eliminación de Gauss-Jordan y pivoteo parcial,
 * clasificando el sistema como único, incompatible, indeterminado o mal
 * condicionado.
 */
function analyzeLinearSystem(
  matrix: number[][],
  rhs: number[],
  options: Required<CircuitSolverOptions>,
): LinearSystemResult {
  const unknowns = rhs.length;
  if (unknowns === 0) {
    return {
      status: 'unique',
      solution: [],
      matrix: { equations: 0, unknowns: 0, rank: 0, conditionNumber: 1 },
      diagnostics: [],
    };
  }

  let maxAbsMatrix = 0;
  let maxAbsRhs = 0;
  for (let row = 0; row < unknowns; row += 1) {
    maxAbsRhs = Math.max(maxAbsRhs, Math.abs(rhs[row]));
    for (let col = 0; col < unknowns; col += 1) {
      maxAbsMatrix = Math.max(maxAbsMatrix, Math.abs(matrix[row][col]));
    }
  }
  const rhsScale = Math.max(1, maxAbsRhs);
  const consistencyThreshold = options.consistencyTolerance * rhsScale;
  const pivotThreshold = options.pivotTolerance * maxAbsMatrix;

  if (maxAbsMatrix === 0) {
    const inconsistent = rhs.some((value) => Math.abs(value) > consistencyThreshold);
    if (inconsistent) {
      return {
        status: 'inconsistent',
        matrix: { equations: unknowns, unknowns, rank: 0, conditionNumber: null },
        diagnostics: [
          {
            code: 'incompatible-sources',
            severity: 'error',
            message:
              'Sistema incompatible: la matriz es nula pero las fuentes imponen tensiones no nulas; no existe solución.',
          },
        ],
      };
    }
    return {
      status: 'indeterminate',
      matrix: { equations: unknowns, unknowns, rank: 0, conditionNumber: null },
      diagnostics: [
        {
          code: 'singular-matrix',
          severity: 'error',
          message: `Matriz singular: rango 0 de ${unknowns}; las soluciones son indeterminadas.`,
        },
      ],
    };
  }

  // Matriz ampliada [A | b | I] para obtener solución e inversa en una pasada.
  const width = unknowns * 2 + 1;
  const work = matrix.map((row, rowIndex) => {
    const augmented = new Array<number>(width).fill(0);
    for (let col = 0; col < unknowns; col += 1) augmented[col] = row[col];
    augmented[unknowns] = rhs[rowIndex];
    augmented[unknowns + 1 + rowIndex] = 1;
    return augmented;
  });

  let rank = 0;

  for (let col = 0; col < unknowns; col += 1) {
    let pivotRow = rank;
    let pivotMagnitude = 0;
    for (let row = rank; row < unknowns; row += 1) {
      const magnitude = Math.abs(work[row][col]);
      if (magnitude > pivotMagnitude) {
        pivotMagnitude = magnitude;
        pivotRow = row;
      }
    }

    if (pivotMagnitude <= pivotThreshold) continue;

    if (pivotRow !== rank) {
      [work[rank], work[pivotRow]] = [work[pivotRow], work[rank]];
    }

    const pivotValue = work[rank][col];
    for (let index = col; index < width; index += 1) {
      work[rank][index] /= pivotValue;
    }

    for (let row = 0; row < unknowns; row += 1) {
      if (row === rank) continue;
      const factor = work[row][col];
      if (factor === 0) continue;
      for (let index = col; index < width; index += 1) {
        work[row][index] -= factor * work[rank][index];
      }
    }

    rank += 1;
  }

  if (rank < unknowns) {
    let inconsistent = false;
    for (let row = rank; row < unknowns; row += 1) {
      if (Math.abs(work[row][unknowns]) > consistencyThreshold) {
        inconsistent = true;
        break;
      }
    }

    const matrixInfo: SolverMatrixInfo = {
      equations: unknowns,
      unknowns,
      rank,
      conditionNumber: null,
    };

    if (inconsistent) {
      return {
        status: 'inconsistent',
        matrix: matrixInfo,
        diagnostics: [
          {
            code: 'incompatible-sources',
            severity: 'error',
            message:
              'Sistema incompatible: las fuentes ideales o restricciones de tensión se contradicen y no existe solución.',
          },
        ],
      };
    }

    return {
      status: 'indeterminate',
      matrix: matrixInfo,
      diagnostics: [
        {
          code: 'singular-matrix',
          severity: 'error',
          message: `Matriz singular: el sistema tiene rango ${rank} de ${unknowns}; existen ecuaciones redundantes y la solución no es única.`,
        },
      ],
    };
  }

  // Rango completo: los pivotes quedaron en todas las columnas 0..n-1.
  const solution = work.map((row) => row[unknowns]);
  const inverseRows = work.map((row) => row.slice(unknowns + 1));

  let matrixInfinityNorm = 0;
  for (const row of matrix) {
    matrixInfinityNorm = Math.max(
      matrixInfinityNorm,
      row.reduce((sum, value) => sum + Math.abs(value), 0),
    );
  }
  let inverseInfinityNorm = 0;
  for (const row of inverseRows) {
    inverseInfinityNorm = Math.max(
      inverseInfinityNorm,
      row.reduce((sum, value) => sum + Math.abs(value), 0),
    );
  }
  const conditionNumber = matrixInfinityNorm * inverseInfinityNorm;

  if (
    !Number.isFinite(conditionNumber) ||
    conditionNumber > options.maxConditionNumber
  ) {
    const matrixInfo: SolverMatrixInfo = {
      equations: unknowns,
      unknowns,
      rank,
      conditionNumber: Number.isFinite(conditionNumber) ? conditionNumber : null,
    };
    return {
      status: 'ill-conditioned',
      matrix: matrixInfo,
      diagnostics: [
        {
          code: 'ill-conditioned-matrix',
          severity: 'error',
          message: Number.isFinite(conditionNumber)
            ? `Sistema mal condicionado: número de condición ≈ ${conditionNumber.toExponential(3)} mayor que ${options.maxConditionNumber.toExponential(3)}; se rechaza la solución numérica.`
            : 'Sistema mal condicionado: no se pudo estimar un número de condición finito.',
        },
      ],
    };
  }

  return {
    status: 'unique',
    solution,
    matrix: { equations: unknowns, unknowns, rank, conditionNumber },
    diagnostics: [],
  };
}

function solveForLedStates(
  models: CircuitModels,
  ledStates: Map<string, number>,
  options: Required<CircuitSolverOptions>,
): LedIterationResult {
  const voltageSources: VoltageSourceBranch[] = [...models.fixedSources];
  for (const led of models.leds) {
    const state = ledStates.get(led.componentId) ?? 0;
    if (!state) continue;
    voltageSources.push({
      key: `led:${led.componentId}`,
      componentId: led.componentId,
      kind: led.kind,
      positive: led.anode,
      negative: led.cathode,
      voltage: state === -1 ? -(led.breakdownVoltage ?? 0) : led.forwardVoltage,
    });
  }

  // Solo se ensambla la isla conectada a la referencia con ramas conductoras.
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
    if (!activeRoots.has(source.positive) || !activeRoots.has(source.negative)) {
      continue;
    }
    if (source.positive === source.negative) {
      if (Math.abs(source.voltage) > options.convergenceTolerance) {
        return {
          failure: {
            status: 'inconsistent',
            diagnostics: [
              {
                code: 'incompatible-sources',
                severity: 'error',
                message: `Fuente en cortocircuito (${source.componentId}).`,
                componentIds: [source.componentId],
              },
            ],
            matrix: null,
          },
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

  const linear = analyzeLinearSystem(matrix, rhs, options);
  if (linear.status !== 'unique' || !linear.solution) {
    const status: CircuitSolutionStatus =
      linear.status === 'inconsistent'
        ? 'inconsistent'
        : linear.status === 'ill-conditioned'
          ? 'ill-conditioned'
          : 'indeterminate';
    return {
      failure: {
        status,
        diagnostics: linear.diagnostics,
        matrix: linear.matrix,
      },
    };
  }

  const rootVoltages = new Map<string, number>();
  rootVoltages.set(models.groundRoot, 0);
  nodeRoots.forEach((root, index) => {
    const value = linear.solution![index];
    rootVoltages.set(root, Math.abs(value) < 1e-12 ? 0 : value);
  });

  const sourceCurrents = new Map<string, number>();
  activeSources.forEach((source, offset) => {
    const value = linear.solution![nodeCount + offset];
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
    matrix: linear.matrix,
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
    // Cierre de la malla: la rama no perteneciente al árbol se recorre en sentido inverso.
    sum -= branch.voltage;
    maxResidual = Math.max(maxResidual, Math.abs(sum));
  });

  return maxResidual;
}

function makeCheck(maxResidual: number, tolerance: number): ElectricalLawCheck {
  return {
    passed: maxResidual <= tolerance,
    maxResidual,
    tolerance,
  };
}

function collectPinsByRoot(
  snapshot: CircuitSnapshot,
  nodeAt: (nodeId: string, pinId: string) => string,
) {
  const pinsByRoot = new Map<string, string[]>();
  for (const node of snapshot.nodes) {
    const definition = COMPONENT_BY_KIND[node.data.kind];
    if (!definition) continue;
    for (const pin of definition.pins) {
      const root = nodeAt(node.id, pin.id);
      const key = pinKey(node.id, pin.id);
      const pins = pinsByRoot.get(root);
      if (pins) pins.push(key);
      else pinsByRoot.set(root, [key]);
    }
  }
  for (const pins of pinsByRoot.values()) pins.sort();
  return pinsByRoot;
}

function ledStateSignature(models: CircuitModels, states: Map<string, number>) {
  return models.leds
    .map((led) => `${led.componentId}:${states.get(led.componentId) ?? 0}`)
    .join('|');
}

/**
 * Resuelve un circuito de corriente continua mediante análisis nodal
 * modificado y verifica las leyes eléctricas sobre la solución obtenida.
 */
export function solveCircuit(
  snapshot: CircuitSnapshot,
  optionsInput: CircuitSolverOptions = {},
): CircuitSolution {
  const options = resolveOptions(optionsInput);
  const built = buildCircuitModels(snapshot);
  if (!built.models) {
    return failedSolution({
      status: built.status ?? 'invalid',
      diagnostics: built.diagnostics,
    });
  }
  const models = built.models;
  const baseDiagnostics = built.diagnostics;

  const ledStates = new Map<string, number>(
    models.leds.map((led) => [led.componentId, 0]),
  );
  const seenStates = new Set<string>([ledStateSignature(models, ledStates)]);
  let iterations = 0;
  let finalSolved: IterationSolved | null = null;
  let finalMatrix: SolverMatrixInfo | null = null;
  let converged = false;

  for (let iteration = 1; iteration <= options.maxIterations; iteration += 1) {
    iterations = iteration;
    const outcome = solveForLedStates(models, ledStates, options);
    if ('failure' in outcome) {
      return failedSolution({
        status: outcome.failure.status,
        diagnostics: [...baseDiagnostics, ...outcome.failure.diagnostics],
        iterations,
        matrix: outcome.failure.matrix,
      });
    }

    const solved = outcome.solved;
    finalSolved = solved;
    finalMatrix = outcome.matrix;
    let changed = false;
    const changedComponents: string[] = [];

    for (const led of models.leds) {
      const state = ledStates.get(led.componentId) ?? 0;
      if (state) {
        const current = solved.sourceCurrents.get(`led:${led.componentId}`) ?? 0;
        if (current * state < -options.convergenceTolerance) {
          ledStates.set(led.componentId, 0);
          changed = true;
          changedComponents.push(led.componentId);
        }
      } else {
        const anodeVoltage = solved.rootVoltages.get(led.anode);
        const cathodeVoltage = solved.rootVoltages.get(led.cathode);
        if (
          anodeVoltage !== undefined &&
          cathodeVoltage !== undefined &&
          anodeVoltage - cathodeVoltage > led.forwardVoltage + options.convergenceTolerance
        ) {
          ledStates.set(led.componentId, 1);
          changed = true;
          changedComponents.push(led.componentId);
        } else if (led.breakdownVoltage !== undefined && anodeVoltage !== undefined &&
          cathodeVoltage !== undefined && cathodeVoltage - anodeVoltage > led.breakdownVoltage + options.convergenceTolerance) {
          ledStates.set(led.componentId, -1);
          changed = true;
          changedComponents.push(led.componentId);
        }
      }
    }

    if (!changed) {
      converged = true;
      break;
    }

    const nextSignature = ledStateSignature(models, ledStates);
    if (seenStates.has(nextSignature)) {
      return failedSolution({
        status: 'non-convergent',
        diagnostics: [
          ...baseDiagnostics,
          {
            code: 'led-oscillation',
            severity: 'error',
            message: `Oscilación detectada en el estado de los LEDs tras ${iteration} iteraciones (${changedComponents.join(', ')}).`,
            componentIds: [...new Set(changedComponents)],
          },
        ],
        iterations,
        matrix: finalMatrix,
      });
    }
    seenStates.add(nextSignature);
  }

  if (!converged || !finalSolved || !finalMatrix) {
    return failedSolution({
      status: 'non-convergent',
      diagnostics: [
        ...baseDiagnostics,
        {
          code: 'led-max-iterations',
          severity: 'error',
          message: `No se alcanzó la convergencia del estado de los LEDs en ${options.maxIterations} iteraciones (tolerancia ${options.convergenceTolerance.toString()}).`,
          componentIds: models.leds.map((led) => led.componentId),
        },
      ],
      iterations,
      matrix: finalMatrix,
    });
  }

  const solved = finalSolved;
  const { rootVoltages, activeRoots, sourceCurrents } = solved;
  const pinsByRoot = collectPinsByRoot(snapshot, models.nodeAt);

  // Detección de nodos flotantes: nodos del modelo fuera de la isla de referencia.
  const universeRoots = new Set<string>();
  for (const branch of models.resistorBranches) {
    universeRoots.add(branch.a);
    universeRoots.add(branch.b);
  }
  for (const source of models.fixedSources) {
    universeRoots.add(source.positive);
    universeRoots.add(source.negative);
  }
  for (const led of models.leds) {
    universeRoots.add(led.anode);
    universeRoots.add(led.cathode);
  }

  const floatingRoots = [...universeRoots]
    .filter((root) => !activeRoots.has(root))
    .sort();
  const solutionDiagnostics: SolverDiagnostic[] = [...baseDiagnostics];
  if (floatingRoots.length > 0) {
    const floatingPins = floatingRoots.flatMap((root) => pinsByRoot.get(root) ?? []);
    floatingPins.sort();
    const floatingNodeIds = [
      ...new Set(floatingPins.map((pin) => pin.slice(0, pin.indexOf(':')))),
    ];
    solutionDiagnostics.push({
      code: 'floating-node',
      severity: 'warning',
      message: `Nodos flotantes sin referencia eléctrica (valores indeterminados): ${floatingPins.join(', ') || floatingRoots.join(', ')}.`,
      ...(floatingNodeIds.length > 0 ? { nodeIds: floatingNodeIds } : {}),
      ...(floatingPins.length > 0 ? { pinIds: floatingPins } : {}),
    });
  }

  const pinVoltages: Record<string, number | null> = {};
  for (const node of snapshot.nodes) {
    const definition = COMPONENT_BY_KIND[node.data.kind];
    if (!definition) continue;
    for (const pin of definition.pins) {
      const root = models.nodeAt(node.id, pin.id);
      const voltage = rootVoltages.get(root);
      pinVoltages[pinKey(node.id, pin.id)] = voltage === undefined ? null : voltage;
    }
  }

  const nodes: SolvedCircuitNode[] = [];
  for (const [root, pins] of pinsByRoot) {
    const voltage = rootVoltages.get(root);
    if (voltage === undefined) continue;
    nodes.push({ id: pins[0], pins, voltage });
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
  const zeroTolerance = options.convergenceTolerance;

  // Resultados de ramas resistivas agrupadas por componente.
  const resistorGroups = new Map<
    string,
    { branch: ResistorBranch; voltage: number; current: number; power: number }[]
  >();
  for (const branch of solved.activeResistors) {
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
      componentId: branch.componentId,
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
        conducting: entries.some((entry) => Math.abs(entry.current) > zeroTolerance),
      };
    } else {
      components[componentId] = {
        ...components[componentId],
        voltage: first.voltage,
        current: first.current,
        power: first.power,
        conducting: Math.abs(first.current) > zeroTolerance,
      };
    }
  }

  // Resultados de fuentes ideales.
  for (const source of solved.activeSources) {
    if (source.key.startsWith('led:')) continue;
    const current = sourceCurrents.get(source.key);
    if (current === undefined) continue;
    const power = source.voltage * current;
    components[source.componentId] = {
      ...components[source.componentId],
      voltage: source.voltage,
      current,
      power,
      conducting: Math.abs(current) > zeroTolerance,
    };
    checkBranches.push({
      key: source.key,
      type: 'source',
      componentId: source.componentId,
      a: source.positive,
      b: source.negative,
      voltage: source.voltage,
      current,
      power,
    });
  }

  // Resultados de LEDs (encendidos o en corte).
  for (const led of models.leds) {
    const state = ledStates.get(led.componentId) ?? 0;
    const indexKey = `led:${led.componentId}`;
    const anodeVoltage = rootVoltages.get(led.anode);
    const cathodeVoltage = rootVoltages.get(led.cathode);
    const drop =
      anodeVoltage !== undefined && cathodeVoltage !== undefined
        ? anodeVoltage - cathodeVoltage
        : null;

    if (state) {
      const current = sourceCurrents.get(indexKey) ?? 0;
      const voltage = state === -1 ? -(led.breakdownVoltage ?? 0) : led.forwardVoltage;
      const power = voltage * current;
      components[led.componentId] = {
        ...components[led.componentId],
        voltage,
        current,
        power,
        conducting: Math.abs(current) > zeroTolerance,
        polarity: state === -1 ? 'reverse' : 'forward',
      };
      checkBranches.push({
        key: indexKey,
        type: 'led',
        componentId: led.componentId,
        a: led.anode,
        b: led.cathode,
        voltage,
        current,
        power,
      });
    } else if (drop === null) {
      // LED en una rama flotante: no se fabrican valores eléctricos para él.
      components[led.componentId] = {
        ...components[led.componentId],
        voltage: null,
        current: null,
        power: null,
        conducting: false,
      };
    } else {
      components[led.componentId] = {
        ...components[led.componentId],
        voltage: drop,
        current: 0,
        power: 0,
        conducting: false,
        polarity: drop < -zeroTolerance ? 'reverse' : 'forward',
      };
    }
  }

  for (const node of snapshot.nodes) {
    if (node.data.kind === 'GROUND') {
      components[node.id] = { ...components[node.id], voltage: pinVoltages[pinKey(node.id, 'ground')] ?? null, current: null, power: null };
    }
    if (node.data.kind === 'CAPACITOR' || node.data.kind === 'ELECTROLYTIC_CAPACITOR') {
      const first = pinVoltages[pinKey(node.id, 'terminal1')];
      const second = pinVoltages[pinKey(node.id, 'terminal2')];
      const voltage = first != null && second != null ? first - second : null;
      // Capacitores: estado estacionario DC, corriente cero.
      // Mantener resultados históricos del capacitor genérico.
      if (node.data.kind === 'ELECTROLYTIC_CAPACITOR') {
        components[node.id] = { ...components[node.id], voltage, current: 0, power: 0 };
        if (voltage != null && voltage < -zeroTolerance) solutionDiagnostics.push({
          severity: 'warning', code: 'model-limitation', componentIds: [node.id],
          message: 'Capacitor electrolítico con polaridad invertida: revisa los terminales + y −.',
        });
      }
    }
  }

  // Ley de Ohm: V = I × R en cada resistencia.
  let ohmResidual = 0;
  for (const branch of checkBranches) {
    if (branch.type !== 'resistor') continue;
    const resistor = solved.activeResistors.find((item) => item.key === branch.key);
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

  // Consistencia entre tensiones de nodo, componentes y corrientes de ramas.
  let consistencyResidual = 0;
  for (const branch of checkBranches) {
    const voltageA = rootVoltages.get(branch.a);
    const voltageB = rootVoltages.get(branch.b);
    if (voltageA === undefined || voltageB === undefined) continue;
    consistencyResidual = Math.max(
      consistencyResidual,
      Math.abs(voltageA - voltageB - branch.voltage),
    );
    const component = components[branch.componentId];
    if (
      component &&
      component.current !== null &&
      branch.type !== 'source' &&
      branch.componentId &&
      component.kind !== 'POTENTIOMETER' &&
      component.kind !== 'WATER_GLASS'
    ) {
      consistencyResidual = Math.max(
        consistencyResidual,
        Math.abs(component.current - branch.current),
      );
    }
  }
  const componentPinPairs: Partial<Record<ComponentKind, [string, string]>> = {
    BATTERY: ['positive', 'negative'],
    POWER_SUPPLY: ['positive', 'negative'],
    RESISTOR: ['terminal1', 'terminal2'],
    LDR: ['terminal1', 'terminal2'], NTC: ['terminal1', 'terminal2'], PTC: ['terminal1', 'terminal2'], INDUCTOR: ['terminal1', 'terminal2'],
    DIODE: ['anode', 'cathode'], SCHOTTKY: ['anode', 'cathode'], ZENER: ['anode', 'cathode'],
    BUZZER: ['terminal1', 'terminal2'],
    LED: ['anode', 'cathode'],
    POTENTIOMETER: ['terminal1', 'terminal2'],
  };
  for (const node of snapshot.nodes) {
    const pair = componentPinPairs[node.data.kind];
    const component = components[node.id];
    if (!pair || !component || component.voltage === null) continue;
    const first = pinVoltages[pinKey(node.id, pair[0])];
    const second = pinVoltages[pinKey(node.id, pair[1])];
    if (first === null || first === undefined || second === null || second === undefined) {
      continue;
    }
    consistencyResidual = Math.max(
      consistencyResidual,
      Math.abs(component.voltage - (first - second)),
    );
  }

  // Balance de potencia con signos consistentes:
  // potencias absorbidas positivas en cargas y negativas en fuentes que suministran.
  let suppliedPower = 0;
  let consumedPower = 0;
  for (const branch of checkBranches) {
    if (branch.type === 'source') suppliedPower += -branch.power;
    else consumedPower += branch.power;
  }
  const powerResidual = Math.abs(suppliedPower - consumedPower);

  const checks: CircuitSolutionChecks = {
    ohm: makeCheck(ohmResidual, options.lawTolerance),
    kcl: makeCheck(kclResidual, options.lawTolerance),
    kvl: makeCheck(kvlResidual, options.lawTolerance),
    consistency: makeCheck(consistencyResidual, options.lawTolerance),
    powerBalance: {
      ...makeCheck(powerResidual, options.lawTolerance),
      suppliedPower,
      consumedPower,
      residual: powerResidual,
    },
  };

  const failedLawNames = (Object.keys(checks) as (keyof CircuitSolutionChecks)[]).filter(
    (key) => !checks[key].passed,
  );
  if (failedLawNames.length > 0) {
    return failedSolution({
      status: 'invalid',
      diagnostics: [
        ...solutionDiagnostics,
        {
          code: 'law-check-failed',
          severity: 'error',
          message: `Comprobaciones físicas fallidas: ${failedLawNames.join(', ')} (tolerancia ${options.lawTolerance.toString()}).`,
        },
      ],
      iterations,
      matrix: finalMatrix,
      checks,
    });
  }

  return {
    success: true,
    status: 'unique',
    diagnostics: solutionDiagnostics,
    iterations,
    matrix: finalMatrix,
    nodes,
    pinVoltages,
    components,
    checks,
  };
}
