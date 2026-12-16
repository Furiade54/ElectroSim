import type { Edge } from '@xyflow/react';
import {
  COMPONENT_BY_KIND,
  DEFAULT_BUZZER_RESISTANCE,
  DEFAULT_POTENTIOMETER_POSITION,
  DEFAULT_POTENTIOMETER_RESISTANCE,
  DEFAULT_RESISTOR_POWER,
  findLedColor,
  formatCurrentLimit,
  formatPower,
  formatResistance,
  formatVoltage,
} from '../../circuit/catalog';
import { buildElectricalNodes, pinKey } from '../../circuit/model/electrical-nodes';
import { validateTopology } from '../../circuit/validation/topology';
import type { TopologyValidationResult } from '../../circuit/validation/topology';
import { resolveWaterSensor } from '../../circuit/water-sensor';
import type { WaterSensorState } from '../../circuit/water-sensor';
import type { CircuitNode, ComponentKind } from '../../types';
import { simulateExtendedDC, usesExtendedDC } from './extended-dc';
import { solveCircuit } from './circuit-solver';
import type { CircuitSolution } from './circuit-solver';
import type {
  ActuatorKind,
  ActuatorState,
  CircuitSnapshot,
  EdgeFlow,
  SimulationDiagnostic,
  SimulationFix,
  SimulationResult,
} from '../types';

/** Movimiento dentro de la red de pines durante la búsqueda de camino. */
interface Move {
  pin: string;
  via: 'external' | 'resistor' | 'led' | 'ledReverse' | 'transistor' | 'switch';
  edgeId?: string;
  reversed?: boolean;
}

interface ExternalLink {
  pin: string;
  edgeId: string;
  reversed: boolean;
}

/** Elemento resistivo en serie, ya resuelto a sus dos nodos eléctricos. */
interface SeriesCandidate {
  a: string;
  b: string;
  resistance: number;
  label: string;
  /** Conexión interna entre dos pines del mismo componente (agua, potenciómetro, zumbador). */
  internalLink?: { from: string; to: string };
  /** El elemento es un zumbador: suena si la corriente está en rango. */
  isBuzzer?: boolean;
  extra?: SimulationDiagnostic;
}

function splitKey(key: string) {
  const separator = key.indexOf(':');
  return { nodeId: key.slice(0, separator), pinId: key.slice(separator + 1) };
}

/** Pines de un componente que tienen al menos un cable conectado. */
function usedPinsOf(nodeId: string, edges: Edge[]) {
  const used = new Set<string>();
  for (const edge of edges) {
    if (edge.source === nodeId && edge.sourceHandle) used.add(edge.sourceHandle);
    if (edge.target === nodeId && edge.targetHandle) used.add(edge.targetHandle);
  }
  return [...used];
}

function clampUnit(value: number) {
  return Math.min(1, Math.max(0, value));
}

/**
 * Resistencia efectiva del potenciómetro entre dos de sus terminales.
 * El cursor reparte la resistencia total: 1↔W = R·p y W↔2 = R·(1−p).
 */
function potentiometerResistance(node: CircuitNode, firstPin: string, secondPin: string) {
  const definition = COMPONENT_BY_KIND.POTENTIOMETER;
  const base = node.data.resistance ?? definition.resistance ?? DEFAULT_POTENTIOMETER_RESISTANCE;
  const position = clampUnit(node.data.position ?? DEFAULT_POTENTIOMETER_POSITION);
  const pins = new Set([firstPin, secondPin]);

  if (pins.has('terminal1') && pins.has('terminal2')) return Math.round(base);
  if (pins.has('terminal1') && pins.has('wiper')) return Math.round(base * position);
  if (pins.has('wiper') && pins.has('terminal2')) return Math.round(base * (1 - position));
  return 0;
}

function buildExternalLinks(edges: Edge[]) {
  const links = new Map<string, ExternalLink[]>();

  const connect = (from: string, to: string, edgeId: string, reversed: boolean) => {
    const targets = links.get(from);
    const link = { pin: to, edgeId, reversed };
    if (targets) targets.push(link);
    else links.set(from, [link]);
  };

  for (const edge of edges) {
    if (!edge.sourceHandle || !edge.targetHandle) continue;
    const source = pinKey(edge.source, edge.sourceHandle);
    const target = pinKey(edge.target, edge.targetHandle);
    connect(source, target, edge.id, false);
    connect(target, source, edge.id, true);
  }

  return links;
}

/**
 * Busca un camino desde un pin de la batería hasta el otro.
 * `ledDirection` permite recorrer el LED en sentido inverso para distinguir
 * un circuito abierto de una polaridad equivocada.
 */
function findPath(
  nodesById: Map<string, CircuitNode>,
  links: Map<string, ExternalLink[]>,
  start: string,
  target: string,
  ledDirection: 'forward' | 'any',
  transistorOn = false,
  internalLinks: Array<{ from: string; to: string }> = [],
): Move[] | null {
  const visited = new Set<string>();

  const nextMoves = (pin: string): Move[] => {
    const moves: Move[] = (links.get(pin) ?? []).map((link) => ({
      pin: link.pin,
      via: 'external',
      edgeId: link.edgeId,
      reversed: link.reversed,
    }));

    const { nodeId, pinId } = splitKey(pin);
    const node = nodesById.get(nodeId);
    if (!node) return moves;

    if (node.data.kind === 'RESISTOR') {
      const other = pinId === 'terminal1' ? 'terminal2' : pinId === 'terminal2' ? 'terminal1' : null;
      if (other) moves.push({ pin: pinKey(nodeId, other), via: 'resistor' });
    }

    if (node.data.kind === 'LED') {
      if (pinId === 'anode') {
        moves.push({ pin: pinKey(nodeId, 'cathode'), via: 'led' });
      } else if (pinId === 'cathode' && ledDirection === 'any') {
        moves.push({ pin: pinKey(nodeId, 'anode'), via: 'ledReverse' });
      }
    }

    if (node.data.kind === 'NPN_TRANSISTOR' && transistorOn && pinId === 'collector') {
      moves.push({ pin: pinKey(nodeId, 'emitter'), via: 'transistor' });
    }

    for (const link of internalLinks) {
      if (pin === link.from) {
        moves.push({ pin: link.to, via: 'resistor' });
      } else if (pin === link.to) {
        moves.push({ pin: link.from, via: 'resistor' });
      }
    }

    if (node.data.kind === 'SWITCH' && (node.data.closed ?? false)) {
      if (pinId === 'terminal1') {
        moves.push({ pin: pinKey(nodeId, 'terminal2'), via: 'switch' });
      } else if (pinId === 'terminal2') {
        moves.push({ pin: pinKey(nodeId, 'terminal1'), via: 'switch' });
      }
    }

    return moves;
  };

  const visit = (pin: string): Move[] | null => {
    if (pin === target) return [];
    visited.add(pin);

    for (const move of nextMoves(pin)) {
      if (visited.has(move.pin)) continue;
      const rest = visit(move.pin);
      if (rest) return [move, ...rest];
    }

    return null;
  };

  return visit(start);
}

function fail(diagnostics: SimulationDiagnostic[], fix?: SimulationFix): SimulationResult {
  return {
    ledOn: false,
    buzzerOn: false,
    active: false,
    current: null,
    flow: {},
    diagnostics,
    ...(fix ? { fix } : {}),
  };
}

export function formatCurrent(current: number) {
  return `${(current * 1000).toFixed(1).replace('.', ',')} mA`;
}

function describeWaterSensor(state: WaterSensorState, resistance: number) {
  const depthA = Math.round((state.pinA?.offset ?? 0) * 100);
  const depthB = Math.round((state.pinB?.offset ?? 0) * 100);
  return `Vaso de agua: nivel ${Math.round(state.level)} % (umbral ${Math.round(state.threshold)} %), electrodos al ${depthA} % y al ${depthB} % de profundidad; resistencia estimada ${formatResistance(resistance)}.`;
}

function waterSensorFailure(state: WaterSensorState): SimulationDiagnostic | null {
  if (state.reason === 'low-level') {
    return {
      level: 'error',
      message: `Vaso de agua: nivel ${Math.round(state.level)} % por debajo del umbral ${Math.round(state.threshold)} %; el sensor no conduce.`,
    };
  }
  if (state.reason === 'dry') {
    return {
      level: 'error',
      message: `Vaso de agua: no hay dos electrodos sumergidos al nivel ${Math.round(state.level)} %; el sensor no conduce.`,
    };
  }
  return null;
}

function simulateCore({ nodes, edges }: CircuitSnapshot): SimulationResult {
  // Ignora cables que apunten a componentes eliminados: no deben conducir.
  const nodeIds = new Set(nodes.map((node) => node.id));
  const liveEdges = edges.filter(
    (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
  );

  const isConnected = (node: CircuitNode) => usedPinsOf(node.id, liveEdges).length > 0;
  const connectedNodes = nodes.filter(isConnected);

  const allSources = nodes.filter(
    (node) => node.data.kind === 'BATTERY' || node.data.kind === 'POWER_SUPPLY',
  );
  // Una fuente suelta sin cables solo es relevante si no hay ninguna conectada:
  // así el mensaje de "sin carga" se conserva para una pila sola en el lienzo.
  const connectedSources = connectedNodes.filter(
    (node) => node.data.kind === 'BATTERY' || node.data.kind === 'POWER_SUPPLY',
  );
  const sources = connectedSources.length > 0 ? connectedSources : allSources;
  const resistors = connectedNodes.filter((node) => node.data.kind === 'RESISTOR');
  const waterGlasses = connectedNodes.filter((node) => node.data.kind === 'WATER_GLASS');
  const potentiometers = connectedNodes.filter((node) => node.data.kind === 'POTENTIOMETER');
  const capacitors = connectedNodes.filter((node) => node.data.kind === 'CAPACITOR');
  const leds = connectedNodes.filter((node) => node.data.kind === 'LED');
  const transistors = connectedNodes.filter((node) => node.data.kind === 'NPN_TRANSISTOR');
  const buzzers = connectedNodes.filter((node) => node.data.kind === 'BUZZER');
  const openSwitch = connectedNodes.some(
    (node) => node.data.kind === 'SWITCH' && !(node.data.closed ?? false),
  );

  if (sources.length === 0) {
    return fail([{ level: 'error', message: 'No hay ninguna fuente de alimentación en el circuito.' }]);
  }
  if (sources.length > 1 || leds.length > 1 || transistors.length > 1 || buzzers.length > 1) {
    return fail([
      {
        level: 'error',
        message:
          'Esta versión solo admite una fuente de alimentación, un LED, un transistor y un zumbador como máximo.',
      },
    ]);
  }

  // Solo se consideran potenciómetros con dos terminales conectados (reóstato).
  const potentiometerUsage = potentiometers.map((node) => ({
    node,
    used: usedPinsOf(node.id, liveEdges),
  }));
  const activePotentiometers = potentiometerUsage.filter((entry) => entry.used.length >= 2);

  if (potentiometerUsage.some((entry) => entry.used.length > 2)) {
    return fail([
      {
        level: 'error',
        message:
          'El potenciómetro tiene sus tres terminales conectados. En esta versión se simula como reóstato: deja un extremo libre y conecta el cursor (W) con el otro extremo.',
      },
    ]);
  }

  const [source] = sources;
  const [resistor] = resistors;
  const [led] = leds;
  const [waterGlass] = waterGlasses;
  const [buzzer] = buzzers;

  const sourceDefinition = COMPONENT_BY_KIND[source.data.kind];
  const sourceLabel = source.data.kind === 'POWER_SUPPLY' ? 'fuente' : 'batería';

  const voltage = source.data.voltage ?? sourceDefinition.voltage ?? 0;
  const supplyLimit =
    source.data.kind === 'POWER_SUPPLY'
      ? (source.data.maxCurrent ?? sourceDefinition.maxCurrent ?? Infinity)
      : Infinity;
  const resistance = resistor
    ? (resistor.data.resistance ?? COMPONENT_BY_KIND[resistor.data.kind].resistance ?? 0)
    : 0;

  const nodeAt = buildElectricalNodes(liveEdges, nodes);
  const positive = nodeAt(source.id, 'positive');
  const negative = nodeAt(source.id, 'negative');
  const resistorA = resistor ? nodeAt(resistor.id, 'terminal1') : null;
  const resistorB = resistor ? nodeAt(resistor.id, 'terminal2') : null;

  if (positive === negative) {
    return fail([
      {
        level: 'error',
        message:
          `Cortocircuito: el positivo y el negativo de la ${sourceLabel} están unidos sin pasar por ningún componente. Revisa el cableado; la ${sourceLabel} podría dañarse.`,
      },
    ]);
  }

  /**
   * Solo bloquea un capacitor realmente en serie: sus dos terminales deben
   * estar en nodos distintos y no debe estar en paralelo con la fuente.
   */
  const activeCapacitors = capacitors.filter((node) => {
    const used = usedPinsOf(node.id, liveEdges);
    if (used.length !== 2) return false;
    const first = nodeAt(node.id, used[0]);
    const second = nodeAt(node.id, used[1]);
    if (first === second) return false;
    const acrossSource =
      (first === positive && second === negative) ||
      (first === negative && second === positive);
    return !acrossSource;
  });

  if (transistors.length === 1) {
    if (activeCapacitors.length > 0) {
      return fail([
        {
          level: 'warning',
          message:
            'El capacitor bloquea la corriente continua: se carga y después se comporta como un circuito abierto, así que el transistor no recibe corriente.',
        },
      ]);
    }
    return transistorResult(transistors[0]);
  }

  // Circuitos sin LED: zumbador directo o una carga resistiva.
  if (!led) {
    if (buzzer) return buzzerOnlyResult(buzzer);
    return resistiveOnlyResult();
  }

  const forwardVoltage = findLedColor(led.data.ledColor).forwardVoltage;
  const anode = nodeAt(led.id, 'anode');
  const cathode = nodeAt(led.id, 'cathode');

  const buzzerPins = buzzer ? usedPinsOf(buzzer.id, liveEdges) : [];

  const ledBypassed = anode === cathode;
  const resistorAcrossBattery =
    resistor !== undefined &&
    ((resistorA === positive && resistorB === negative) ||
      (resistorA === negative && resistorB === positive));

  function reversedPolarity(): SimulationResult {
    return fail(
      [
        {
          level: 'error',
          message:
            'Polaridad invertida: la corriente entra por el cátodo (K) del LED. Para corregirlo, intercambia los cables del LED: el ánodo (A) debe quedar hacia el positivo y el cátodo (K) hacia el negativo.',
        },
      ],
      { kind: 'invert-led', nodeId: led.id, label: 'Corregir polaridad' },
    );
  }

  const ledNotInCircuit = () =>
    fail([
      {
        level: 'error',
        message: `El LED no forma parte de un camino cerrado entre el positivo y el negativo de la ${sourceLabel}.`,
      },
    ]);

  const openCircuit = () =>
    fail([
      {
        level: 'error',
        message: `Circuito abierto: no existe un camino cerrado entre el positivo y el negativo de la ${sourceLabel}.`,
      },
    ]);

  function ledBypassedWarning(): SimulationResult {
    return fail([
      {
        level: 'warning',
        message: 'El LED está puenteado por un cable: no conduce y permanece apagado.',
      },
    ]);
  }

  function switchOpenFailure(): SimulationResult {
    return {
      ledOn: false,
      buzzerOn: false,
      active: true,
      current: 0,
      flow: {},
      diagnostics: [
        {
          level: 'warning',
          message:
            'Hay un interruptor abierto: la simulación sigue activa pero no circula corriente. Ciérralo para permitir el paso de la corriente.',
        },
      ],
    };
  }

  if (
    resistors.length +
      waterGlasses.length +
      activePotentiometers.length +
      (buzzerPins.length === 2 ? 1 : 0) >
    1
  ) {
    return fail([
      {
        level: 'error',
        message:
          'Esta versión solo admite una fuente de alimentación, un elemento resistivo (o un zumbador) y un LED.',
      },
    ]);
  }

  if (resistorAcrossBattery) {
    if (!ledBypassed && anode === positive && cathode === negative) return directSourceResult();
    if (!ledBypassed && anode === negative && cathode === positive) return reversedPolarity();
    if (ledBypassed) return ledBypassedWarning();
    return ledNotInCircuit();
  }

  if (!ledBypassed && anode === positive && cathode === negative) return directSourceResult();
  if (!ledBypassed && anode === negative && cathode === positive) return reversedPolarity();

  const waterUsedPins: string[] = [];
  let waterSensor: WaterSensorState | null = null;
  if (waterGlass) {
    waterUsedPins.push(...usedPinsOf(waterGlass.id, liveEdges));
    waterSensor = resolveWaterSensor(waterGlass, waterUsedPins);
    if (waterSensor.reason === 'too-many-pins') {
      return fail([
        {
          level: 'error',
          message:
            'El vaso de agua admite solo dos electrodos conectados a la vez. Desconecta los demás.',
        },
      ]);
    }
  }

  const candidates: SeriesCandidate[] = [];
  if (resistor && resistorA && resistorB) {
    candidates.push({
      a: resistorA,
      b: resistorB,
      resistance,
      label: 'resistencia',
    });
  }
  if (
    waterGlass &&
    waterSensor?.conducting &&
    waterSensor.resistance !== null &&
    waterSensor.pinA &&
    waterSensor.pinB
  ) {
    candidates.push({
      a: nodeAt(waterGlass.id, waterSensor.pinA.id),
      b: nodeAt(waterGlass.id, waterSensor.pinB.id),
      resistance: waterSensor.resistance,
      label: 'vaso de agua',
      internalLink: {
        from: pinKey(waterGlass.id, waterSensor.pinA.id),
        to: pinKey(waterGlass.id, waterSensor.pinB.id),
      },
      extra: {
        level: 'info',
        message: describeWaterSensor(waterSensor, waterSensor.resistance),
      },
    });
  }

  for (const { node, used } of activePotentiometers) {
    const potResistance = potentiometerResistance(node, used[0], used[1]);
    if (potResistance <= 0) {
      return fail([
        {
          level: 'error',
          message:
            'El cursor del potenciómetro está en un extremo: el tramo usado tiene 0 Ω y el LED quedaría sin resistencia. Mueve el cursor para limitar la corriente.',
        },
      ]);
    }

    const percent = Math.round(
      clampUnit(node.data.position ?? DEFAULT_POTENTIOMETER_POSITION) * 100,
    );
    candidates.push({
      a: nodeAt(node.id, used[0]),
      b: nodeAt(node.id, used[1]),
      resistance: potResistance,
      label: 'potenciómetro',
      internalLink: {
        from: pinKey(node.id, used[0]),
        to: pinKey(node.id, used[1]),
      },
      extra: {
        level: 'info',
        message: `Potenciómetro: cursor al ${percent} %; tramo usado ${formatResistance(potResistance)}.`,
      },
    });
  }

  if (buzzer && buzzerPins.length === 2) {
    const buzzerDefinition = COMPONENT_BY_KIND.BUZZER;
    const buzzerResistance =
      buzzer.data.resistance ?? buzzerDefinition.resistance ?? DEFAULT_BUZZER_RESISTANCE;
    if (buzzerResistance <= 0) {
      return fail([
        { level: 'error', message: 'El zumbador no tiene una resistencia interna válida.' },
      ]);
    }

    candidates.push({
      a: nodeAt(buzzer.id, buzzerPins[0]),
      b: nodeAt(buzzer.id, buzzerPins[1]),
      resistance: buzzerResistance,
      label: 'zumbador',
      internalLink: {
        from: pinKey(buzzer.id, buzzerPins[0]),
        to: pinKey(buzzer.id, buzzerPins[1]),
      },
      isBuzzer: true,
      extra: {
        level: 'info',
        message: `Zumbador en serie: resistencia interna ${formatResistance(buzzerResistance)}.`,
      },
    });
  }

  for (const candidate of candidates) {
    const result = trySeries(candidate);
    if (result) return result;
  }

  if (openSwitch) return switchOpenFailure();
  if (waterSensor) {
    const waterDiagnostic = waterSensorFailure(waterSensor);
    if (waterDiagnostic) return fail([waterDiagnostic]);
  }
  if (activeCapacitors.length > 0) {
    return fail([
      {
        level: 'warning',
        message:
          'El capacitor bloquea la corriente continua: se carga y después deja de conducir, por eso el LED permanece apagado. En régimen permanente el capacitor se comporta como un circuito abierto.',
      },
    ]);
  }
  return openCircuit();

  function trySeries(candidate: SeriesCandidate): SimulationResult | null {
    if (candidate.a === candidate.b) return null;

    const remote = (terminal: string) =>
      candidate.a === terminal ? candidate.b : candidate.b === terminal ? candidate.a : null;

    const positiveRemote = remote(positive);
    if (!ledBypassed && positiveRemote !== null) {
      if (anode === positiveRemote && cathode === negative) return seriesResult(candidate);
      if (anode === negative && cathode === positiveRemote) return reversedPolarity();
    }

    const negativeRemote = remote(negative);
    if (!ledBypassed && negativeRemote !== null) {
      if (anode === positive && cathode === negativeRemote) return seriesResult(candidate);
      if (cathode === positive && anode === negativeRemote) return reversedPolarity();
    }

    return null;
  }

  function buildFlow(
    transistorOn = false,
    internalLinks: Array<{ from: string; to: string }> = [],
  ): EdgeFlow {
    const nodesById = new Map(nodes.map((node) => [node.id, node]));
    const grounds = nodes.filter(node => node.data.kind === 'GROUND');
    const virtual = grounds.slice(1).map((node, i) => ({
      id: `__ground_virtual_${i}`, source: grounds[0].id, sourceHandle: 'ground',
      target: node.id, targetHandle: 'ground',
    }));
    const links = buildExternalLinks([...liveEdges, ...virtual]);
    const path = findPath(
      nodesById,
      links,
      pinKey(source.id, 'positive'),
      pinKey(source.id, 'negative'),
      'forward',
      transistorOn,
      internalLinks,
    );

    const flow: EdgeFlow = {};
    for (const move of path ?? []) {
      if (move.via === 'external' && move.edgeId && !virtual.some(e => e.id === move.edgeId)) {
        flow[move.edgeId] = move.reversed ? 'reverse' : 'forward';
      }
    }
    return flow;
  }

  /**
   * Circuito con un zumbador conectado directamente entre el positivo y el
   * negativo de la fuente. No requiere LED.
   */
  function buzzerOnlyResult(buzzerNode: CircuitNode): SimulationResult {
    const definition = COMPONENT_BY_KIND.BUZZER;
    const buzzerResistance =
      buzzerNode.data.resistance ?? definition.resistance ?? DEFAULT_BUZZER_RESISTANCE;
    const pins = usedPinsOf(buzzerNode.id, liveEdges);

    if (buzzerResistance <= 0) {
      return fail([
        { level: 'error', message: 'El zumbador no tiene una resistencia interna válida.' },
      ]);
    }
    if (pins.length !== 2) {
      return fail([
        {
          level: 'error',
          message: 'Conecta el zumbador entre el positivo y el negativo de la fuente.',
        },
      ]);
    }

    const first = nodeAt(buzzerNode.id, pins[0]);
    const second = nodeAt(buzzerNode.id, pins[1]);
    const acrossSource =
      (first === positive && second === negative) ||
      (first === negative && second === positive);

    if (!acrossSource) {
      if (openSwitch) return switchOpenFailure();
      return fail([
        {
          level: 'error',
          message:
            'El zumbador debe conectarse entre el positivo y el negativo de la fuente (o en serie con un LED).',
        },
      ]);
    }

    const demandedCurrent = voltage / buzzerResistance;
    const currentLimited = demandedCurrent > supplyLimit;
    const current = currentLimited ? supplyLimit : demandedCurrent;
    const maxCurrent = definition.maxCurrent ?? 0.03;
    const minCurrent = definition.minCurrent ?? 0.001;

    if (current > maxCurrent) {
      return fail([
        {
          level: 'error',
          message: `Corriente excesiva: el zumbador recibiría ${formatCurrent(current)} y admite como máximo ${formatCurrent(maxCurrent)}. Añade una resistencia en serie.`,
        },
      ]);
    }
    if (current < minCurrent) {
      return fail([
        {
          level: 'warning',
          message: `Corriente insuficiente: el zumbador recibe ${formatCurrent(current)} y necesita al menos ${formatCurrent(minCurrent)} para sonar.`,
        },
      ]);
    }

    const flow = buildFlow(false, [
      { from: pinKey(buzzerNode.id, pins[0]), to: pinKey(buzzerNode.id, pins[1]) },
    ]);
    const diagnostics: SimulationDiagnostic[] = [];

    if (currentLimited) {
      diagnostics.push({
        level: 'warning',
        message: `La fuente alcanzó su límite de ${formatCurrentLimit(supplyLimit)}: el zumbador sonará con menos intensidad.`,
      });
    }

    diagnostics.push(
      {
        level: 'success',
        message: `Corriente del zumbador: I = ${formatVoltage(voltage)} / ${formatResistance(buzzerResistance)} = ${formatCurrent(current)}.`,
      },
      { level: 'success', message: 'Zumbador activo.' },
    );

    return { ledOn: false, buzzerOn: true, active: true, current, flow, diagnostics };
  }

  /**
   * Evalúa un LED conectado directamente a la fuente, sin resistencia en serie.
   * No es peligroso si la tensión no supera la del LED o si una fuente de poder
   * limita la corriente por debajo del máximo del LED.
   */
  function directSourceResult(): SimulationResult {
    const maxCurrent = COMPONENT_BY_KIND[led.data.kind].maxCurrent ?? 0.02;

    if (voltage <= forwardVoltage) {
      return fail([
        {
          level: 'error',
          message: `La tensión de la ${sourceLabel} (${formatVoltage(voltage)}) no supera la tensión directa del LED (${formatVoltage(forwardVoltage)}); no circulará corriente y el LED permanecerá apagado.`,
        },
      ]);
    }

    if (Number.isFinite(supplyLimit)) {
      if (supplyLimit <= maxCurrent) {
        return {
          ledOn: true,
          buzzerOn: false,
          active: true,
          current: supplyLimit,
          flow: buildFlow(),
          diagnostics: [
            {
              level: 'warning',
              message: `El LED está conectado sin resistencia, pero la fuente limita la corriente a ${formatCurrentLimit(supplyLimit)}, por debajo del máximo del LED (${formatCurrent(maxCurrent)}).`,
            },
            { level: 'success', message: 'LED encendido.' },
          ],
        };
      }

      return fail([
        {
          level: 'error',
          message: `Corriente excesiva: sin resistencia, la fuente podría entregar hasta ${formatCurrentLimit(supplyLimit)} y el LED admite como máximo ${formatCurrent(maxCurrent)}. Añade una resistencia en serie o baja el límite de corriente de la fuente.`,
        },
      ]);
    }

    return fail([
      {
        level: 'error',
        message: `El LED está conectado sin resistencia limitadora efectiva y la ${sourceLabel} no limita la corriente. Recibiría una corriente excesiva y podría dañarse; añade una resistencia en serie.`,
      },
    ]);
  }

  /**
   * Simulación simplificada de un transistor NPN como interruptor:
   * la base se polariza a través de una resistencia desde el positivo y el
   * emisor se conecta al negativo. En saturación el colector-emisor conduce
   * y el LED se alimenta a través de una resistencia de colector.
   */
  function transistorResult(transistor: CircuitNode): SimulationResult {
    const VBE_ON = 0.7;
    const VCE_SAT = 0.2;
    /** Ganancia de corriente típica del BC547 usada para limitar Ic sin Rc. */
    const TRANSISTOR_BETA = 100;

    const loadKind: ActuatorKind | null = led ? 'LED' : buzzer ? 'BUZZER' : null;
    if (!loadKind) {
      return fail([
        {
          level: 'error',
          message: 'El transistor requiere un LED o un zumbador en el colector en esta versión.',
        },
      ]);
    }

    const base = nodeAt(transistor.id, 'base');
    const collector = nodeAt(transistor.id, 'collector');
    const emitter = nodeAt(transistor.id, 'emitter');

    const ledAnode = led ? nodeAt(led.id, 'anode') : null;
    const ledCathode = led ? nodeAt(led.id, 'cathode') : null;
    const forwardVoltage = led ? findLedColor(led.data.ledColor).forwardVoltage : 0;

    const buzzerTerm1 = buzzer ? nodeAt(buzzer.id, 'terminal1') : null;
    const buzzerTerm2 = buzzer ? nodeAt(buzzer.id, 'terminal2') : null;
    const buzzerDefinition = COMPONENT_BY_KIND.BUZZER;
    const buzzerResistance = buzzer
      ? (buzzer.data.resistance ?? buzzerDefinition.resistance ?? DEFAULT_BUZZER_RESISTANCE)
      : 0;

    if (led && ledAnode === ledCathode) return ledBypassedWarning();
    if (buzzer && buzzerTerm1 === buzzerTerm2) {
      return fail([
        {
          level: 'warning',
          message: 'El zumbador está puenteado por un cable: no conduce y permanece en silencio.',
        },
      ]);
    }

    const pairs: Array<{ a: string; b: string; resistance: number }> = [];
    for (const element of resistors) {
      const definition = COMPONENT_BY_KIND[element.data.kind];
      pairs.push({
        a: nodeAt(element.id, 'terminal1'),
        b: nodeAt(element.id, 'terminal2'),
        resistance: element.data.resistance ?? definition.resistance ?? 0,
      });
    }
    for (const entry of activePotentiometers) {
      const element = entry.node;
      const used = usedPinsOf(element.id, liveEdges);
      const value = potentiometerResistance(element, used[0], used[1]);
      if (value <= 0) {
        return fail([
          {
            level: 'error',
            message:
              'El tramo usado del potenciómetro tiene 0 Ω: mueve el cursor para limitar la corriente del transistor.',
          },
        ]);
      }
      pairs.push({ a: nodeAt(element.id, used[0]), b: nodeAt(element.id, used[1]), resistance: value });
    }

    const waterLinks: Array<{ from: string; to: string }> = [];
    let conductingWaterCount = 0;
    for (const element of waterGlasses) {
      const used = usedPinsOf(element.id, liveEdges);
      const state = resolveWaterSensor(element, used);
      if (state.reason === 'too-many-pins') {
        return fail([
          {
            level: 'error',
            message:
              'El vaso de agua admite solo dos electrodos conectados a la vez. Desconecta los demás.',
          },
        ]);
      }
      if (state.conducting && state.resistance !== null && state.pinA && state.pinB) {
        conductingWaterCount += 1;
        pairs.push({
          a: nodeAt(element.id, state.pinA.id),
          b: nodeAt(element.id, state.pinB.id),
          resistance: state.resistance,
        });
        waterLinks.push({
          from: pinKey(element.id, state.pinA.id),
          to: pinKey(element.id, state.pinB.id),
        });
      }
    }

    if (resistors.length + activePotentiometers.length + conductingWaterCount > 2) {
      return fail([
        {
          level: 'error',
          message:
            'Esta versión solo admite hasta dos elementos resistivos (base y colector) con un transistor.',
        },
      ]);
    }

    const sameLink = (a: string | null, b: string | null, x: string, y: string) =>
      (a === x && b === y) || (a === y && b === x);

    if (base === positive) {
      return fail([
        {
          level: 'error',
          message:
            'La base del transistor está conectada directamente al positivo: la unión base-emisor recibiría corriente excesiva. Añade una resistencia de base.',
        },
      ]);
    }

    if (emitter !== negative) {
      if (openSwitch) return switchOpenFailure();
      return fail([
        {
          level: 'error',
          message:
            'El transistor está en corte: el emisor debe conectarse al negativo de la fuente para que circule la corriente de colector.',
        },
      ]);
    }

    if (base === emitter || base === negative) {
      if (openSwitch) return switchOpenFailure();
      return fail([
        {
          level: 'error',
          message:
            'El transistor está en corte: la base está unida al emisor o al negativo (VBE = 0) y la unión base-emisor no se polariza. Conecta la base al positivo mediante una resistencia de base.',
        },
      ]);
    }

    const baseResistor = pairs.find((pair) => sameLink(pair.a, pair.b, positive, base));
    if (!baseResistor) {
      if (openSwitch) return switchOpenFailure();
      return fail([
        {
          level: 'error',
          message:
            'El transistor está en corte: la base no recibe corriente. Conecta la base al positivo mediante una resistencia y el emisor al negativo.',
        },
      ]);
    }

    if (voltage <= VBE_ON) {
      return fail([
        {
          level: 'error',
          message: `La tensión de la ${sourceLabel} no alcanza para polarizar la base del transistor (necesita más de ${VBE_ON} V).`,
        },
      ]);
    }

    const maxPower = COMPONENT_BY_KIND.RESISTOR.maxPower ?? DEFAULT_RESISTOR_POWER;
    const basePullDown = pairs.find((pair) => sameLink(pair.a, pair.b, base, negative));

    /*
     * Divisor de base: si hay una resistencia de la base al negativo, la
     * tensión de base es V · Rdown / (Rup + Rdown). Si no llega a VBE, el
     * transistor no conduce (circuito de alarma con el cable intacto).
     */
    if (basePullDown) {
      const baseVoltage =
        (voltage * basePullDown.resistance) /
        (baseResistor.resistance + basePullDown.resistance);
      if (baseVoltage <= VBE_ON) {
        if (openSwitch) return switchOpenFailure();
        return fail([
          {
            level: 'error',
            message: `El transistor está en corte: el divisor de base deja la base a ${formatVoltage(baseVoltage)} (por debajo de ${VBE_ON} V). Para activarlo, desconecta la resistencia que va de la base al negativo.`,
          },
        ]);
      }
    }

    const driverCurrent = (voltage - VBE_ON) / baseResistor.resistance;
    const basePower = driverCurrent * driverCurrent * baseResistor.resistance;
    if (basePower > maxPower) {
      return fail([
        {
          level: 'error',
          message: `Sobrecarga en la resistencia de base: disiparía ${formatPower(basePower)} y su máximo es ${formatPower(maxPower)}. Usa una resistencia de base mayor.`,
        },
      ]);
    }

    const baseCurrent = basePullDown
      ? driverCurrent - VBE_ON / basePullDown.resistance
      : driverCurrent;

    const potLinks = [
      ...activePotentiometers.map((entry) => ({
        from: pinKey(entry.node.id, entry.used[0]),
        to: pinKey(entry.node.id, entry.used[1]),
      })),
      ...waterLinks,
    ];

    if (loadKind === 'LED' && led && ledAnode !== null && ledCathode !== null) {
      const anode = ledAnode;
      const cathode = ledCathode;

      const collectorResistor =
        pairs.find((pair) => sameLink(pair.a, pair.b, positive, anode) && cathode === collector) ??
        (anode === positive
          ? pairs.find((pair) => sameLink(pair.a, pair.b, cathode, collector))
          : undefined);

      const reversedLed =
        (pairs.some((pair) => sameLink(pair.a, pair.b, positive, cathode)) &&
          anode === collector) ||
        (cathode === positive &&
          pairs.some((pair) => sameLink(pair.a, pair.b, anode, collector)));
      if (reversedLed) return reversedPolarity();

      if (!collectorResistor) {
        if (anode === positive && cathode === collector) {
          // Sin Rc, la corriente del LED queda limitada por la ganancia β del transistor.
          if (voltage <= forwardVoltage + VCE_SAT) {
            return fail([
              {
                level: 'error',
                message: `La tensión de la ${sourceLabel} no supera la tensión directa del LED más la caída del transistor.`,
              },
            ]);
          }

          const maxCurrent = COMPONENT_BY_KIND[led.data.kind].maxCurrent ?? 0.02;
          const transistorCurrent = TRANSISTOR_BETA * baseCurrent;
          const currentLimited = transistorCurrent > supplyLimit;
          const current = currentLimited ? supplyLimit : transistorCurrent;

          if (current > maxCurrent) {
            return fail([
              {
                level: 'error',
                message: `Corriente excesiva: sin resistencia de colector, el LED recibiría ${formatCurrent(current)} (β · Ib) y su máximo es ${formatCurrent(maxCurrent)}. Añade una resistencia de colector o aumenta la resistencia de base.`,
              },
            ]);
          }

          const flow = buildFlow(true, potLinks);
          const diagnostics: SimulationDiagnostic[] = [];
          if (currentLimited) {
            diagnostics.push({
              level: 'warning',
              message: `La fuente alcanzó su límite de ${formatCurrentLimit(supplyLimit)}: el LED lucirá con menos intensidad.`,
            });
          }
          diagnostics.push(
            {
              level: 'success',
              message:
                'Transistor NPN en saturación: la base conduce y el colector-emisor actúa como interruptor cerrado.',
            },
            {
              level: 'success',
              message: `Corriente de colector limitada por la ganancia: Ic = β · Ib ≈ ${TRANSISTOR_BETA} × ${(baseCurrent * 1e6).toFixed(1).replace('.', ',')} µA ≈ ${formatCurrent(transistorCurrent)}.`,
            },
            { level: 'success', message: 'LED encendido.' },
          );

          return { ledOn: true, buzzerOn: false, active: true, current, flow, diagnostics };
        }
        if (openSwitch) return switchOpenFailure();
        return fail([
          {
            level: 'error',
            message:
              'El transistor conduce, pero el LED no está en un lazo de colector cerrado. Conecta el LED entre el colector y el positivo con una resistencia en serie.',
          },
        ]);
      }

      const rc = collectorResistor.resistance;
      if (rc <= 0) {
        return fail([
          { level: 'error', message: 'La resistencia de colector no tiene un valor válido.' },
        ]);
      }

      if (voltage <= forwardVoltage + VCE_SAT) {
        return fail([
          {
            level: 'error',
            message: `La tensión de la ${sourceLabel} no supera la tensión directa del LED más la caída del transistor.`,
          },
        ]);
      }

      const demandedCurrent = (voltage - forwardVoltage - VCE_SAT) / rc;
      const currentLimited = demandedCurrent > supplyLimit;
      const current = currentLimited ? supplyLimit : demandedCurrent;

      const maxCurrent = COMPONENT_BY_KIND[led.data.kind].maxCurrent ?? 0.02;
      if (current > maxCurrent) {
        const minimumResistance =
          Math.ceil((voltage - forwardVoltage - VCE_SAT) / maxCurrent / 10) * 10;
        return fail([
          {
            level: 'error',
            message: `Corriente excesiva: el LED recibiría ${formatCurrent(current)} y su máximo es ${formatCurrent(maxCurrent)}. Podría dañarse; usa una resistencia de colector de al menos ${formatResistance(minimumResistance)}.`,
          },
        ]);
      }

      const collectorPower = current * current * rc;
      if (collectorPower > maxPower) {
        return fail([
          {
            level: 'error',
            message: `Sobrecarga en la resistencia de colector: disiparía ${formatPower(collectorPower)} y su máximo es ${formatPower(maxPower)}. Usa una resistencia de mayor potencia o reduce la corriente.`,
          },
        ]);
      }

      const flow = buildFlow(true, potLinks);
      const diagnostics: SimulationDiagnostic[] = [];

      if (currentLimited) {
        diagnostics.push({
          level: 'warning',
          message: `La fuente alcanzó su límite de ${formatCurrentLimit(supplyLimit)}: el LED lucirá con menos intensidad.`,
        });
      }

      diagnostics.push(
        {
          level: 'success',
          message:
            'Transistor NPN en saturación: la base conduce y el colector-emisor actúa como interruptor cerrado.',
        },
        {
          level: 'success',
          message: currentLimited
            ? `Corriente de colector: ${formatCurrent(current)} (limitada por la fuente).`
            : `Corriente de colector: I = (${voltage} V − ${forwardVoltage} V − ${VCE_SAT} V) / ${rc} Ω = ${formatCurrent(current)}.`,
        },
        { level: 'success', message: 'LED encendido.' },
      );

      return { ledOn: true, buzzerOn: false, active: true, current, flow, diagnostics };
    }

    if (loadKind === 'BUZZER' && buzzer && buzzerTerm1 !== null && buzzerTerm2 !== null) {
      if (buzzerResistance <= 0) {
        return fail([
          { level: 'error', message: 'El zumbador no tiene una resistencia interna válida.' },
        ]);
      }

      const directlyAcrossCollector =
        (buzzerTerm1 === positive && buzzerTerm2 === collector) ||
        (buzzerTerm2 === positive && buzzerTerm1 === collector);

      const collectorResistor = directlyAcrossCollector
        ? undefined
        : (buzzerTerm1 === collector
            ? pairs.find((pair) => sameLink(pair.a, pair.b, positive, buzzerTerm2))
            : undefined) ??
          (buzzerTerm2 === collector
            ? pairs.find((pair) => sameLink(pair.a, pair.b, positive, buzzerTerm1))
            : undefined) ??
          (buzzerTerm1 === positive
            ? pairs.find((pair) => sameLink(pair.a, pair.b, buzzerTerm2, collector))
            : undefined) ??
          (buzzerTerm2 === positive
            ? pairs.find((pair) => sameLink(pair.a, pair.b, buzzerTerm1, collector))
            : undefined);

      if (!directlyAcrossCollector && !collectorResistor) {
        if (openSwitch) return switchOpenFailure();
        return fail([
          {
            level: 'error',
            message:
              'El transistor conduce, pero el zumbador no está en un lazo de colector cerrado. Conecta el zumbador entre el colector y el positivo.',
          },
        ]);
      }

      const rc = collectorResistor?.resistance ?? 0;
      if (rc < 0) {
        return fail([
          { level: 'error', message: 'La resistencia de colector no tiene un valor válido.' },
        ]);
      }

      const totalResistance = buzzerResistance + rc;
      const gainCurrent = TRANSISTOR_BETA * baseCurrent;
      const rawCurrent = (voltage - VCE_SAT) / totalResistance;
      const gainLimited = rawCurrent > gainCurrent;
      const demandedCurrent = Math.min(rawCurrent, gainCurrent);
      const currentLimited = demandedCurrent > supplyLimit;
      const current = currentLimited ? supplyLimit : demandedCurrent;

      const maxCurrent = buzzerDefinition.maxCurrent ?? 0.03;
      const minCurrent = buzzerDefinition.minCurrent ?? 0.001;
      if (current > maxCurrent) {
        return fail([
          {
            level: 'error',
            message: `Corriente excesiva: el zumbador recibiría ${formatCurrent(current)} y admite como máximo ${formatCurrent(maxCurrent)}. Añade una resistencia de colector o aumenta la resistencia de base.`,
          },
        ]);
      }

      if (rc > 0) {
        const collectorPower = current * current * rc;
        if (collectorPower > maxPower) {
          return fail([
            {
              level: 'error',
              message: `Sobrecarga en la resistencia de colector: disiparía ${formatPower(collectorPower)} y su máximo es ${formatPower(maxPower)}. Usa una resistencia de mayor potencia o reduce la corriente.`,
            },
          ]);
        }
      }

      if (current < minCurrent) {
        return fail([
          {
            level: 'warning',
            message: `Corriente insuficiente: el zumbador recibe ${formatCurrent(current)} y necesita al menos ${formatCurrent(minCurrent)} para sonar.`,
          },
        ]);
      }

      const flow = buildFlow(true, [
        ...potLinks,
        {
          from: pinKey(buzzer.id, 'terminal1'),
          to: pinKey(buzzer.id, 'terminal2'),
        },
      ]);
      const diagnostics: SimulationDiagnostic[] = [];

      if (currentLimited) {
        diagnostics.push({
          level: 'warning',
          message: `La fuente alcanzó su límite de ${formatCurrentLimit(supplyLimit)}: el zumbador sonará con menos intensidad.`,
        });
      }
      if (gainLimited) {
        diagnostics.push({
          level: 'warning',
          message: `La corriente del zumbador queda limitada por la ganancia del transistor: Ic = β · Ib ≈ ${formatCurrent(gainCurrent)}.`,
        });
      }

      diagnostics.push(
        {
          level: 'success',
          message:
            'Transistor NPN en saturación: la base conduce y el colector-emisor actúa como interruptor cerrado.',
        },
        {
          level: 'success',
          message: currentLimited
            ? `Corriente de colector: ${formatCurrent(current)} (limitada por la fuente).`
            : `Corriente de colector: I = (${voltage} V − ${VCE_SAT} V) / ${formatResistance(totalResistance)} = ${formatCurrent(current)}.`,
        },
        { level: 'success', message: 'Zumbador activo.' },
      );

      return { ledOn: false, buzzerOn: true, active: true, current, flow, diagnostics };
    }

    return fail([
      {
        level: 'error',
        message: 'El transistor requiere un LED o un zumbador en el colector en esta versión.',
      },
    ]);
  }

  /**
   * Circuito sin LED con una carga resistiva (resistencia, potenciómetro o
   * vaso de agua) conectada entre los terminales de la fuente.
   */
  function resistiveOnlyResult(): SimulationResult {
    const candidates: SeriesCandidate[] = [];

    if (resistor && resistorA && resistorB) {
      candidates.push({ a: resistorA, b: resistorB, resistance, label: 'resistencia' });
    }

    for (const { node, used } of activePotentiometers) {
      const potResistance = potentiometerResistance(node, used[0], used[1]);
      if (potResistance <= 0) {
        return fail([
          {
            level: 'error',
            message:
              'El cursor del potenciómetro está en un extremo: el tramo usado tiene 0 Ω. Mueve el cursor para limitar la corriente.',
          },
        ]);
      }
      const percent = Math.round(
        clampUnit(node.data.position ?? DEFAULT_POTENTIOMETER_POSITION) * 100,
      );
      candidates.push({
        a: nodeAt(node.id, used[0]),
        b: nodeAt(node.id, used[1]),
        resistance: potResistance,
        label: 'potenciómetro',
        internalLink: {
          from: pinKey(node.id, used[0]),
          to: pinKey(node.id, used[1]),
        },
        extra: {
          level: 'info',
          message: `Potenciómetro: cursor al ${percent} %; tramo usado ${formatResistance(potResistance)}.`,
        },
      });
    }

    let waterSensor: WaterSensorState | null = null;
    if (waterGlass) {
      const usedPins = usedPinsOf(waterGlass.id, liveEdges);
      waterSensor = resolveWaterSensor(waterGlass, usedPins);
      if (waterSensor.reason === 'too-many-pins') {
        return fail([
          {
            level: 'error',
            message:
              'El vaso de agua admite solo dos electrodos conectados a la vez. Desconecta los demás.',
          },
        ]);
      }
      if (
        waterSensor.conducting &&
        waterSensor.resistance !== null &&
        waterSensor.pinA &&
        waterSensor.pinB
      ) {
        candidates.push({
          a: nodeAt(waterGlass.id, waterSensor.pinA.id),
          b: nodeAt(waterGlass.id, waterSensor.pinB.id),
          resistance: waterSensor.resistance,
          label: 'vaso de agua',
          internalLink: {
            from: pinKey(waterGlass.id, waterSensor.pinA.id),
            to: pinKey(waterGlass.id, waterSensor.pinB.id),
          },
          extra: {
            level: 'info',
            message: describeWaterSensor(waterSensor, waterSensor.resistance),
          },
        });
      }
    }

    if (candidates.length > 1) {
      return fail([
        {
          level: 'error',
          message:
            'Esta versión solo admite un elemento resistivo como carga cuando no hay LED.',
        },
      ]);
    }

    const candidate = candidates[0];
    if (!candidate) {
      if (openSwitch) return switchOpenFailure();
      if (waterSensor) {
        const waterDiagnostic = waterSensorFailure(waterSensor);
        if (waterDiagnostic) return fail([waterDiagnostic]);
      }
      if (activeCapacitors.length > 0) {
        return fail([
          {
            level: 'warning',
            message:
              'El capacitor bloquea la corriente continua: se carga y después se comporta como un circuito abierto.',
          },
        ]);
      }
      return fail([
        {
          level: 'error',
          message:
            'No hay ninguna carga en el circuito: añade un LED, un zumbador o un componente resistivo.',
        },
      ]);
    }

    if (candidate.a === candidate.b) {
      return fail([
        {
          level: 'error',
          message: 'La carga está puenteada por un cable y no conduce corriente.',
        },
      ]);
    }

    const acrossSource =
      (candidate.a === positive && candidate.b === negative) ||
      (candidate.a === negative && candidate.b === positive);
    if (!acrossSource) {
      if (openSwitch) return switchOpenFailure();
      return fail([
        {
          level: 'error',
          message: `Circuito abierto: no existe un camino cerrado entre el positivo y el negativo de la ${sourceLabel}.`,
        },
      ]);
    }

    if (candidate.resistance <= 0) {
      return fail([
        { level: 'error', message: 'El componente resistivo no tiene un valor válido.' },
      ]);
    }

    const demandedCurrent = voltage / candidate.resistance;
    const currentLimited = demandedCurrent > supplyLimit;
    const current = currentLimited ? supplyLimit : demandedCurrent;

    const loadPower = current * current * candidate.resistance;
    const maxPower = COMPONENT_BY_KIND.RESISTOR.maxPower ?? DEFAULT_RESISTOR_POWER;
    if (loadPower > maxPower) {
      return fail([
        {
          level: 'error',
          message: `Sobrecarga en el componente resistivo: con ${formatCurrent(current)} disiparía ${formatPower(loadPower)} y su máximo es ${formatPower(maxPower)}. Podría sobrecalentarse; reduce la corriente o usa un componente de mayor potencia.`,
        },
      ]);
    }

    const flow = buildFlow(false, candidate.internalLink ? [candidate.internalLink] : []);
    const diagnostics: SimulationDiagnostic[] = candidate.extra ? [candidate.extra] : [];

    if (currentLimited) {
      diagnostics.push({
        level: 'warning',
        message: `La fuente alcanzó su límite de ${formatCurrentLimit(supplyLimit)}: el circuito demanda ${formatCurrent(demandedCurrent)}.`,
      });
    }

    diagnostics.push(
      {
        level: 'success',
        message: `Circuito cerrado correctamente: ${sourceLabel} → ${candidate.label} → negativo.`,
      },
      {
        level: 'success',
        message: currentLimited
          ? `Corriente entregada: ${formatCurrent(current)} (limitada por la fuente).`
          : `Corriente calculada: I = ${formatVoltage(voltage)} / ${formatResistance(candidate.resistance)} = ${formatCurrent(current)}.`,
      },
    );

    return { ledOn: false, buzzerOn: false, active: true, current, flow, diagnostics };
  }

  function seriesResult(candidate: SeriesCandidate): SimulationResult {
    const elementResistance = candidate.resistance;
    const resistanceLabel = candidate.label;

    if (elementResistance <= 0) {
      return fail([{ level: 'error', message: 'El componente resistivo no tiene un valor válido.' }]);
    }

    const demandedCurrent = (voltage - forwardVoltage) / elementResistance;
    if (demandedCurrent <= 0) {
      return fail([
        {
          level: 'error',
          message: `La tensión de la ${sourceLabel} no supera la tensión directa del LED.`,
        },
      ]);
    }

    const currentLimited = demandedCurrent > supplyLimit;
    const current = currentLimited ? supplyLimit : demandedCurrent;

    const maxCurrent = COMPONENT_BY_KIND[led.data.kind].maxCurrent ?? 0.02;
    if (current > maxCurrent) {
      const minimumResistance = Math.ceil((voltage - forwardVoltage) / maxCurrent / 10) * 10;
      return fail([
        {
          level: 'error',
          message: `Corriente excesiva: el LED recibiría ${formatCurrent(current)} y su máximo es ${formatCurrent(maxCurrent)}. Podría dañarse; usa al menos ${formatResistance(minimumResistance)} en serie.`,
        },
      ]);
    }

    const isBuzzer = candidate.isBuzzer ?? false;
    let buzzerOn = false;

    if (isBuzzer) {
      const buzzerDefinition = COMPONENT_BY_KIND.BUZZER;
      const maxBuzzerCurrent = buzzerDefinition.maxCurrent ?? 0.03;
      const minBuzzerCurrent = buzzerDefinition.minCurrent ?? 0.001;

      if (current > maxBuzzerCurrent) {
        return fail([
          {
            level: 'error',
            message: `Corriente excesiva: el zumbador recibiría ${formatCurrent(current)} y admite como máximo ${formatCurrent(maxBuzzerCurrent)}. Añade una resistencia en serie.`,
          },
        ]);
      }
      buzzerOn = current >= minBuzzerCurrent;
    } else {
      const resistorPower = current * current * elementResistance;
      const maxPower = COMPONENT_BY_KIND.RESISTOR.maxPower ?? DEFAULT_RESISTOR_POWER;
      if (resistorPower > maxPower) {
        return fail([
          {
            level: 'error',
            message: `Sobrecarga en el componente resistivo: con ${formatCurrent(current)} disiparía ${formatPower(resistorPower)} y su máximo es ${formatPower(maxPower)}. Podría sobrecalentarse; reduce la corriente o usa un componente de mayor potencia.`,
          },
        ]);
      }
    }

    const flow = buildFlow(
      false,
      candidate.internalLink ? [candidate.internalLink] : [],
    );

    const diagnostics: SimulationDiagnostic[] = candidate.extra ? [candidate.extra] : [];

    if (isBuzzer) {
      const minBuzzerCurrent = COMPONENT_BY_KIND.BUZZER.minCurrent ?? 0.001;
      diagnostics.push(
        buzzerOn
          ? { level: 'success', message: `Zumbador activo: ${formatCurrent(current)}.` }
          : {
              level: 'warning',
              message: `El zumbador no suena: ${formatCurrent(current)} es inferior a ${formatCurrent(minBuzzerCurrent)}.`,
            },
      );
    }

    if (currentLimited) {
      diagnostics.push({
        level: 'warning',
        message: `La fuente alcanzó su límite de ${formatCurrentLimit(supplyLimit)}: el circuito demanda ${formatCurrent(demandedCurrent)} y el LED lucirá con menos intensidad.`,
      });
    }

    diagnostics.push(
      {
        level: 'success',
        message: `Circuito cerrado correctamente: ${sourceLabel} → ${resistanceLabel} → LED → negativo.`,
      },
      {
        level: 'success',
        message: currentLimited
          ? `Corriente entregada: ${formatCurrent(current)} (limitada por la fuente).`
          : `Corriente calculada: I = (${voltage} V − ${forwardVoltage} V) / ${elementResistance} Ω = ${formatCurrent(current)}.`,
      },
      { level: 'success', message: 'LED encendido.' },
    );

    return { ledOn: true, buzzerOn, active: true, current, flow, diagnostics };
  }
}

/** Construye el estado individual de LED y zumbadores a partir del resultado global. */
function buildActuatorStates(
  nodes: CircuitNode[],
  result: SimulationResult,
): Record<string, ActuatorState> {
  const actuators: Record<string, ActuatorState> = {};

  for (const node of nodes) {
    if (node.data.kind === 'LED') {
      const on = result.ledOn;
      actuators[node.id] = {
        kind: 'LED',
        nodeId: node.id,
        on,
        current: on ? result.current : 0,
        voltage: on ? findLedColor(node.data.ledColor).forwardVoltage : 0,
        diagnostics: on ? [{ level: 'success', message: 'LED encendido.' }] : [],
      };
    } else if (node.data.kind === 'BUZZER') {
      const on = result.buzzerOn;
      const definition = COMPONENT_BY_KIND.BUZZER;
      const resistance = node.data.resistance ?? definition.resistance ?? DEFAULT_BUZZER_RESISTANCE;
      actuators[node.id] = {
        kind: 'BUZZER',
        nodeId: node.id,
        on,
        current: on ? result.current : 0,
        voltage: on && result.current !== null ? result.current * resistance : 0,
        diagnostics: on ? [{ level: 'success', message: 'Zumbador activo.' }] : [],
      };
    }
  }

  return actuators;
}

/** Estado eléctrico resumido de un componente tras el análisis. */
export type ComponentElectricalState =
  | 'active'
  | 'idle'
  | 'on'
  | 'off'
  | 'reverse-polarity'
  | 'conducting'
  | 'saturated'
  | 'cutoff'
  | 'open'
  | 'closed'
  | 'blocked';

export interface ComponentElectricalAnalysis {
  nodeId: string;
  kind: ComponentKind;
  state: ComponentElectricalState;
  conducting: boolean;
  /** Polarización del LED cuando el resultado permite determinarla. */
  polarity?: 'forward' | 'reverse';
  voltage: number | null;
  current: number | null;
  power: number | null;
}

/**
 * Resultado del nivel 3: combina el comportamiento eléctrico (conducción,
 * polarización, tensiones, corrientes y estados por componente) con la
 * validación estructural de la topología.
 */
export interface ElectricalAnalysis extends SimulationResult {
  topology: TopologyValidationResult;
  components: Record<string, ComponentElectricalAnalysis>;
  /** Solución matemática nodal y comprobación de leyes eléctricas. */
  solution: CircuitSolution;
}

function componentPower(voltage: number | null, current: number | null) {
  if (voltage === null || current === null) return null;
  return voltage * current;
}

/** Construye el estado eléctrico por componente a partir del resultado global. */
function buildComponentAnalyses(
  nodes: CircuitNode[],
  edges: Edge[],
  result: SimulationResult,
): Record<string, ComponentElectricalAnalysis> {
  const analyses: Record<string, ComponentElectricalAnalysis> = {};
  const current = result.active ? (result.current ?? 0) : 0;
  const nodeIds = new Set(nodes.map((node) => node.id));
  const liveEdges = edges.filter(
    (edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target),
  );

  for (const node of nodes) {
    const kind = node.data.kind;
    const definition = COMPONENT_BY_KIND[kind];

    switch (kind) {
      case 'BATTERY':
      case 'POWER_SUPPLY': {
        const voltage = node.data.voltage ?? definition.voltage ?? 0;
        const conducting = result.active && current > 0;
        analyses[node.id] = {
          nodeId: node.id,
          kind,
          state: result.active ? 'active' : 'idle',
          conducting,
          voltage,
          current,
          power: componentPower(voltage, current),
        };
        break;
      }
      case 'LED': {
        const actuator = result.actuators?.[node.id];
        const on = actuator?.on ?? result.ledOn;
        const reversed = result.fix?.kind === 'invert-led' && result.fix.nodeId === node.id;
        const voltage = on ? (actuator?.voltage ?? findLedColor(node.data.ledColor).forwardVoltage) : 0;
        const ledCurrent = on ? (actuator?.current ?? current) : 0;
        analyses[node.id] = {
          nodeId: node.id,
          kind,
          state: reversed ? 'reverse-polarity' : on ? 'on' : 'off',
          conducting: on,
          ...(reversed ? { polarity: 'reverse' as const } : on ? { polarity: 'forward' as const } : {}),
          voltage,
          current: ledCurrent,
          power: componentPower(voltage, ledCurrent),
        };
        break;
      }
      case 'BUZZER': {
        const actuator = result.actuators?.[node.id];
        const on = actuator?.on ?? result.buzzerOn;
        const resistance =
          node.data.resistance ?? definition.resistance ?? DEFAULT_BUZZER_RESISTANCE;
        const voltage = on
          ? (actuator?.voltage ?? current * resistance)
          : 0;
        const buzzerCurrent = on ? (actuator?.current ?? current) : 0;
        analyses[node.id] = {
          nodeId: node.id,
          kind,
          state: on ? 'on' : 'off',
          conducting: on,
          voltage,
          current: buzzerCurrent,
          power: componentPower(voltage, buzzerCurrent),
        };
        break;
      }
      case 'SWITCH': {
        const closed = node.data.closed ?? false;
        const conducting = closed && result.active && current > 0;
        analyses[node.id] = {
          nodeId: node.id,
          kind,
          state: closed ? 'closed' : 'open',
          conducting,
          voltage: closed ? 0 : null,
          current: closed ? current : 0,
          power: closed ? 0 : null,
        };
        break;
      }
      case 'NPN_TRANSISTOR': {
        const conducting = result.active && current > 0;
        const voltage = conducting ? 0.2 : null;
        analyses[node.id] = {
          nodeId: node.id,
          kind,
          state: conducting ? 'saturated' : 'cutoff',
          conducting,
          voltage,
          current: conducting ? current : 0,
          power: componentPower(voltage, conducting ? current : 0),
        };
        break;
      }
      case 'CAPACITOR': {
        analyses[node.id] = {
          nodeId: node.id,
          kind,
          state: 'blocked',
          conducting: false,
          voltage: null,
          current: 0,
          power: null,
        };
        break;
      }
      case 'RESISTOR':
      case 'POTENTIOMETER':
      case 'WATER_GLASS': {
        const usedPins = usedPinsOf(node.id, liveEdges);
        let resistance = node.data.resistance ?? definition.resistance ?? 0;
        if (kind === 'POTENTIOMETER') {
          resistance =
            usedPins.length === 2
              ? potentiometerResistance(node, usedPins[0], usedPins[1])
              : (node.data.resistance ?? definition.resistance ?? DEFAULT_POTENTIOMETER_RESISTANCE);
        } else if (kind === 'WATER_GLASS') {
          const sensor = resolveWaterSensor(node, usedPins);
          resistance = sensor.conducting && sensor.resistance !== null ? sensor.resistance : 0;
        }
        const conducting = result.active && current > 0;
        const voltage = conducting ? current * resistance : 0;
        analyses[node.id] = {
          nodeId: node.id,
          kind,
          state: conducting ? 'conducting' : 'idle',
          conducting,
          voltage,
          current: conducting ? current : 0,
          power: componentPower(voltage, conducting ? current : 0),
        };
        break;
      }
    }
  }

  return analyses;
}

/** Ejecuta el comportamiento eléctrico y devuelve el resultado clásico. */
export function simulateElectricalCircuit(snapshot: CircuitSnapshot): SimulationResult {
  if (usesExtendedDC(snapshot)) return simulateExtendedDC(snapshot, solveCircuit(snapshot));
  const result = simulateCore(snapshot);
  return { ...result, actuators: buildActuatorStates(snapshot.nodes, result) };
}

/**
 * Nivel 3: análisis de comportamiento y condiciones eléctricas.
 * Añade la validación estructural y el estado individual de cada componente.
 */
export function analyzeElectricalCircuit(snapshot: CircuitSnapshot): ElectricalAnalysis {
  const solution = solveCircuit(snapshot);
  const extended = usesExtendedDC(snapshot);
  const result = extended ? simulateExtendedDC(snapshot, solution) : simulateCore(snapshot);
  const withActuators: SimulationResult = {
    ...result,
    actuators: result.actuators ?? buildActuatorStates(snapshot.nodes, result),
  };
  return {
    ...withActuators,
    topology: validateTopology({ nodes: snapshot.nodes, edges: snapshot.edges }),
    components: extended ? Object.fromEntries(Object.entries(solution.components).map(([id, item]) => [
      id, { ...item, state: item.conducting ? 'conducting' : 'idle' } as ComponentElectricalAnalysis,
    ])) : buildComponentAnalyses(snapshot.nodes, snapshot.edges, withActuators),
    solution,
  };
}
