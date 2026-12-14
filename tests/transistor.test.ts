import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { simulateCircuit } from '../src/simulation/analog/dc-simulator';
import type { CircuitNode, CircuitNodeData, ComponentKind } from '../src/types';

function component(
  id: string,
  kind: ComponentKind,
  data: Partial<CircuitNodeData> = {},
): CircuitNode {
  return { id, type: 'circuit', position: { x: 0, y: 0 }, data: { kind, ...data } };
}

function wire(
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
): Edge {
  return { id, source, sourceHandle, target, targetHandle };
}

function transistorCircuit(
  options: { baseResistance?: number; collectorResistance?: number; withoutBase?: boolean } = {},
) {
  const nodes = [
    component('source', 'BATTERY'),
    component('transistor', 'NPN_TRANSISTOR'),
    component('led', 'LED'),
    component('rb', 'RESISTOR', { resistance: options.baseResistance ?? 10_000 }),
    component('rc', 'RESISTOR', { resistance: options.collectorResistance ?? 470 }),
  ];

  const edges: Edge[] = [
    wire('e1', 'source', 'positive', 'rc', 'terminal1'),
    wire('e2', 'rc', 'terminal2', 'led', 'anode'),
    wire('e3', 'led', 'cathode', 'transistor', 'collector'),
    wire('e4', 'transistor', 'emitter', 'source', 'negative'),
  ];

  if (!options.withoutBase) {
    edges.push(
      wire('e5', 'source', 'positive', 'rb', 'terminal1'),
      wire('e6', 'rb', 'terminal2', 'transistor', 'base'),
    );
  }

  return { nodes, edges };
}

describe('transistor NPN', () => {
  it('enciende el LED cuando la base está polarizada', () => {
    const { nodes, edges } = transistorCircuit();
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo((9 - 2 - 0.2) / 470, 5);
    expect(result.flow).toEqual({
      e1: 'forward',
      e2: 'forward',
      e3: 'forward',
      e4: 'forward',
    });
  });

  it('mantiene el LED apagado si la base no está conectada', () => {
    const { nodes, edges } = transistorCircuit({ withoutBase: true });
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(false);
    expect(result.current).toBeNull();
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('corte')),
    ).toBe(true);
  });

  it('advierte si la base se conecta directamente al positivo', () => {
    const { nodes, edges } = transistorCircuit({ withoutBase: true });
    const result = simulateCircuit({
      nodes,
      edges: [...edges, wire('e5', 'source', 'positive', 'transistor', 'base')],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.message.includes('resistencia de base'),
      ),
    ).toBe(true);
  });

  it('detecta el LED invertido en el lazo de colector', () => {
    const { nodes } = transistorCircuit();
    const result = simulateCircuit({
      nodes,
      edges: [
        wire('e1', 'source', 'positive', 'rc', 'terminal1'),
        wire('e2', 'rc', 'terminal2', 'led', 'cathode'),
        wire('e3', 'led', 'anode', 'transistor', 'collector'),
        wire('e4', 'transistor', 'emitter', 'source', 'negative'),
        wire('e5', 'source', 'positive', 'rb', 'terminal1'),
        wire('e6', 'rb', 'terminal2', 'transistor', 'base'),
      ],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Polaridad invertida')),
    ).toBe(true);
  });

  it('advierte si la corriente de colector supera el máximo del LED', () => {
    const { nodes, edges } = transistorCircuit({ collectorResistance: 100 });
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Corriente excesiva')),
    ).toBe(true);
  });

  it('advierte si la resistencia de base disipa demasiado', () => {
    const { nodes, edges } = transistorCircuit({ baseResistance: 10 });
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.message.includes('resistencia de base'),
      ),
    ).toBe(true);
  });

  it('no conduce si la base está unida al negativo aunque haya una resistencia entre los rieles', () => {
    const { nodes } = transistorCircuit({ withoutBase: true });
    const result = simulateCircuit({
      nodes,
      edges: [
        wire('e1', 'source', 'positive', 'rc', 'terminal1'),
        wire('e2', 'rc', 'terminal2', 'led', 'anode'),
        wire('e3', 'led', 'cathode', 'transistor', 'collector'),
        wire('e4', 'transistor', 'emitter', 'source', 'negative'),
        wire('e5', 'source', 'positive', 'rb', 'terminal1'),
        wire('e6', 'rb', 'terminal2', 'source', 'negative'),
        wire('e7', 'source', 'negative', 'transistor', 'base'),
      ],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('VBE = 0')),
    ).toBe(true);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('lazo de colector')),
    ).toBe(false);
  });

  it('advierte de corriente excesiva sin resistencia de colector', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED'),
        component('rb', 'RESISTOR', { resistance: 10_000 }),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'led', 'anode'),
        wire('e2', 'led', 'cathode', 'transistor', 'collector'),
        wire('e3', 'transistor', 'emitter', 'source', 'negative'),
        wire('e4', 'source', 'positive', 'rb', 'terminal1'),
        wire('e5', 'rb', 'terminal2', 'transistor', 'base'),
      ],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Corriente excesiva')),
    ).toBe(true);
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.message.includes('resistencia de colector'),
      ),
    ).toBe(true);
  });

  it('enciende el LED sin resistencia de colector si la base limita la corriente', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED'),
        component('rb', 'RESISTOR', { resistance: 100_000 }),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'led', 'anode'),
        wire('e2', 'led', 'cathode', 'transistor', 'collector'),
        wire('e3', 'transistor', 'emitter', 'source', 'negative'),
        wire('e4', 'source', 'positive', 'rb', 'terminal1'),
        wire('e5', 'rb', 'terminal2', 'transistor', 'base'),
      ],
    });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(100 * ((9 - 0.7) / 100_000), 6);
  });

  function alarmCircuit(options: { cutWire?: boolean } = {}) {
    return {
      nodes: [
        component('source', 'BATTERY', { voltage: 3 }),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED'),
        component('rup', 'RESISTOR', { resistance: 100_000 }),
        component('rdown', 'RESISTOR', { resistance: 10_000 }),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'led', 'anode'),
        wire('e2', 'led', 'cathode', 'transistor', 'collector'),
        wire('e3', 'transistor', 'emitter', 'source', 'negative'),
        wire('e4', 'source', 'positive', 'rup', 'terminal1'),
        wire('e5', 'rup', 'terminal2', 'transistor', 'base'),
        wire('e6', 'transistor', 'base', 'rdown', 'terminal1'),
        ...(options.cutWire
          ? []
          : [wire('e7', 'rdown', 'terminal2', 'source', 'negative')]),
      ],
    };
  }

  it('queda en corte si el divisor de base no alcanza VBE', () => {
    const result = simulateCircuit(alarmCircuit());

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.message.includes('divisor de base'),
      ),
    ).toBe(true);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('0,27 V')),
    ).toBe(true);
  });

  it('enciende el LED al cortar la resistencia del divisor', () => {
    const result = simulateCircuit(alarmCircuit({ cutWire: true }));

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(100 * ((3 - 0.7) / 100_000), 6);
  });

  function switchAlarmCircuit(options: { cut?: boolean } = {}) {
    return {
      nodes: [
        component('source', 'BATTERY', { voltage: 3.7 }),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED', { ledColor: 'blue' }),
        component('rup', 'RESISTOR', { resistance: 100_000 }),
        component('rdown', 'RESISTOR', { resistance: 10_000 }),
        component('switch', 'SWITCH', { closed: !options.cut }),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'led', 'anode'),
        wire('e2', 'led', 'cathode', 'transistor', 'collector'),
        wire('e3', 'transistor', 'emitter', 'source', 'negative'),
        wire('e4', 'source', 'positive', 'rup', 'terminal1'),
        wire('e5', 'rup', 'terminal2', 'transistor', 'base'),
        wire('e6', 'transistor', 'base', 'rdown', 'terminal1'),
        wire('e7', 'rdown', 'terminal2', 'switch', 'terminal2'),
        wire('e8', 'switch', 'terminal1', 'transistor', 'emitter'),
      ],
    };
  }

  it('alarma con el interruptor abierto aunque haya un interruptor en el divisor', () => {
    const result = simulateCircuit(switchAlarmCircuit({ cut: true }));

    expect(result.ledOn).toBe(true);
    expect(result.active).toBe(true);
    expect(result.current).toBeCloseTo(100 * ((3.7 - 0.7) / 100_000), 6);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('interruptor abierto')),
    ).toBe(false);
  });

  it('mantiene el LED apagado con el interruptor cerrado en el divisor', () => {
    const result = simulateCircuit(switchAlarmCircuit());

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('divisor de base')),
    ).toBe(true);
  });

  function waterAlarmCircuit(options: {
    level: number;
    threshold?: number;
    load: 'LED' | 'BUZZER';
  }) {
    const loadNode =
      options.load === 'LED'
        ? component('led', 'LED', { ledColor: 'blue' })
        : component('buzzer', 'BUZZER');
    return {
      nodes: [
        component('source', 'BATTERY', { voltage: 3.7 }),
        component('transistor', 'NPN_TRANSISTOR'),
        loadNode,
        component('rup', 'RESISTOR', { resistance: 100_000 }),
        component('water', 'WATER_GLASS', {
          resistance: 10_000,
          nivelAgua: options.level,
          umbralAlarma: options.threshold ?? 50,
        }),
      ],
      edges: [
        wire('e1', 'source', 'positive', options.load === 'LED' ? 'led' : 'buzzer', options.load === 'LED' ? 'anode' : 'terminal1'),
        wire('e2', options.load === 'LED' ? 'led' : 'buzzer', options.load === 'LED' ? 'cathode' : 'terminal2', 'transistor', 'collector'),
        wire('e3', 'transistor', 'emitter', 'source', 'negative'),
        wire('e4', 'source', 'positive', 'rup', 'terminal1'),
        wire('e5', 'rup', 'terminal2', 'transistor', 'base'),
        wire('e6', 'transistor', 'base', 'water', 'deepLeft'),
        wire('e7', 'water', 'deepRight', 'transistor', 'emitter'),
      ],
    };
  }

  it('controla un LED con el vaso de agua como sensor de nivel', () => {
    const full = simulateCircuit(waterAlarmCircuit({ level: 100, load: 'LED' }));
    expect(full.ledOn).toBe(false);
    expect(
      full.diagnostics.some((diagnostic) => diagnostic.message.includes('divisor de base')),
    ).toBe(true);

    const empty = simulateCircuit(waterAlarmCircuit({ level: 49, load: 'LED' }));
    expect(empty.ledOn).toBe(true);
    expect(empty.current).toBeCloseTo(100 * ((3.7 - 0.7) / 100_000), 6);
  });

  it('controla un zumbador con el vaso de agua como sensor de nivel y umbral', () => {
    const atThreshold = simulateCircuit(waterAlarmCircuit({ level: 50, load: 'BUZZER' }));
    expect(atThreshold.buzzerOn).toBe(false);

    const belowThreshold = simulateCircuit(waterAlarmCircuit({ level: 49, load: 'BUZZER' }));
    expect(belowThreshold.buzzerOn).toBe(true);
    expect(belowThreshold.active).toBe(true);
    expect(belowThreshold.current).toBeCloseTo(100 * ((3.7 - 0.7) / 100_000), 6);
    expect(belowThreshold.actuators?.buzzer).toMatchObject({
      kind: 'BUZZER',
      on: true,
    });

    const lowerThreshold = simulateCircuit(
      waterAlarmCircuit({ level: 25, threshold: 20, load: 'BUZZER' }),
    );
    expect(lowerThreshold.buzzerOn).toBe(false);
  });
});
