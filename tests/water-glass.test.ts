import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { resolveWaterSensor } from '../src/circuit/water-sensor';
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

function waterCircuit(
  options: {
    resistance?: number;
    left?: string;
    right?: string;
    level?: number;
    threshold?: number;
  } = {},
) {
  return {
    nodes: [
      component('source', 'BATTERY'),
      component('water', 'WATER_GLASS', {
        ...(options.resistance ? { resistance: options.resistance } : {}),
        ...(options.level !== undefined ? { nivelAgua: options.level } : {}),
        ...(options.threshold !== undefined ? { umbralAlarma: options.threshold } : {}),
      }),
      component('led', 'LED'),
    ],
    edges: [
      wire('e1', 'source', 'positive', 'water', options.left ?? 'surfaceLeft'),
      wire('e2', 'water', options.right ?? 'surfaceRight', 'led', 'anode'),
      wire('e3', 'led', 'cathode', 'source', 'negative'),
    ],
  };
}

function waterNode(data: Partial<CircuitNodeData> = {}): CircuitNode {
  return component('water', 'WATER_GLASS', { resistance: 10_000, ...data });
}

describe('vaso de agua', () => {
  it('conduce la corriente como una resistencia en serie', () => {
    const { nodes, edges } = waterCircuit();
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(7 / 10_000, 6);
    expect(result.flow).toEqual({
      e1: 'forward',
      e2: 'forward',
      e3: 'forward',
    });
  });

  it('reduce la resistencia cuando los electrodos están más profundos', () => {
    const shallow = simulateCircuit(waterCircuit());
    const deep = simulateCircuit(
      waterCircuit({ left: 'deepLeft', right: 'deepRight' }),
    );

    expect(deep.current).toBeGreaterThan(shallow.current ?? 0);
    expect(deep.current).toBeCloseTo(7 / 6_410, 5);
  });

  it('permite ajustar la resistencia base del agua', () => {
    const { nodes, edges } = waterCircuit({
      resistance: 1000,
      left: 'deepLeft',
      right: 'deepRight',
    });
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(7 / 641, 5);
  });

  it('describe el vaso de agua y la profundidad de los electrodos', () => {
    const { nodes, edges } = waterCircuit();
    const result = simulateCircuit({ nodes, edges });

    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.message.toLowerCase().includes('vaso de agua'),
      ),
    ).toBe(true);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('profundidad')),
    ).toBe(true);
  });

  it('varía la resistencia con el nivel de agua', () => {
    const full = simulateCircuit({
      ...waterCircuit({ left: 'surfaceLeft', right: 'surfaceRight', level: 100 }),
    });
    const partial = simulateCircuit({
      ...waterCircuit({ left: 'surfaceLeft', right: 'surfaceRight', level: 75 }),
    });

    expect(partial.ledOn).toBe(true);
    expect(partial.current).toBeCloseTo(7 / 13_333, 6);
    expect(partial.current).toBeLessThan(full.current ?? 0);
  });

  it('no conduce si los electrodos usados no están sumergidos', () => {
    const result = simulateCircuit({
      ...waterCircuit({
        left: 'surfaceLeft',
        right: 'surfaceRight',
        level: 40,
        threshold: 0,
      }),
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.message.includes('electrodos sumergidos'),
      ),
    ).toBe(true);
  });

  it('no conduce por debajo del umbral configurado', () => {
    const result = simulateCircuit({
      ...waterCircuit({
        left: 'deepLeft',
        right: 'deepRight',
        level: 49,
        threshold: 50,
      }),
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('umbral')),
    ).toBe(true);
  });

  it('conduce en el nivel exactamente igual al umbral si los electrodos están sumergidos', () => {
    const result = simulateCircuit({
      ...waterCircuit({
        left: 'deepLeft',
        right: 'deepRight',
        level: 50,
        threshold: 50,
      }),
    });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(7 / 12_821, 6);
  });

  it('permite ajustar el umbral de detección', () => {
    const below = simulateCircuit({
      ...waterCircuit({ left: 'deepLeft', right: 'deepRight', level: 25, threshold: 30 }),
    });
    const above = simulateCircuit({
      ...waterCircuit({ left: 'deepLeft', right: 'deepRight', level: 25, threshold: 20 }),
    });

    expect(below.ledOn).toBe(false);
    expect(above.ledOn).toBe(true);
  });
});

describe('resolución del sensor de agua', () => {
  it('detecta electrodos sumergidos según el nivel', () => {
    const dry = resolveWaterSensor(waterNode({ nivelAgua: 0 }), ['deepLeft', 'deepRight']);
    expect(dry.conducting).toBe(false);
    expect(dry.pins.every((pin) => !pin.submerged)).toBe(true);

    const quarter = resolveWaterSensor(
      waterNode({ nivelAgua: 25, umbralAlarma: 0 }),
      ['deepLeft', 'deepRight'],
    );
    expect(quarter.conducting).toBe(true);
    expect(quarter.pins.find((pin) => pin.id === 'deepLeft')?.submerged).toBe(true);
    expect(quarter.pins.find((pin) => pin.id === 'surfaceLeft')?.submerged).toBe(false);

    const half = resolveWaterSensor(
      waterNode({ nivelAgua: 45, umbralAlarma: 0 }),
      ['surfaceLeft', 'surfaceRight'],
    );
    expect(half.reason).toBe('dry');
    expect(half.conducting).toBe(false);
  });

  it('exige dos electrodos sumergidos y conectados', () => {
    const onePin = resolveWaterSensor(waterNode({ nivelAgua: 100 }), ['deepLeft']);
    expect(onePin.reason).toBe('no-pins');
    expect(onePin.conducting).toBe(false);

    const tooMany = resolveWaterSensor(waterNode({ nivelAgua: 100 }), [
      'surfaceLeft',
      'deepLeft',
      'surfaceRight',
    ]);
    expect(tooMany.reason).toBe('too-many-pins');
    expect(tooMany.conducting).toBe(false);

    const two = resolveWaterSensor(waterNode({ nivelAgua: 75 }), ['deepLeft', 'deepRight']);
    expect(two.conducting).toBe(true);
    expect(two.resistance).toBe(8547);
  });

  it('evalúa el umbral con nivel inferior, igual y superior', () => {
    const below = resolveWaterSensor(
      waterNode({ nivelAgua: 49, umbralAlarma: 50 }),
      ['deepLeft', 'deepRight'],
    );
    const equal = resolveWaterSensor(
      waterNode({ nivelAgua: 50, umbralAlarma: 50 }),
      ['deepLeft', 'deepRight'],
    );
    const above = resolveWaterSensor(
      waterNode({ nivelAgua: 75, umbralAlarma: 50 }),
      ['deepLeft', 'deepRight'],
    );

    expect(below.lowLevel).toBe(true);
    expect(below.conducting).toBe(false);
    expect(equal.lowLevel).toBe(false);
    expect(equal.conducting).toBe(true);
    expect(above.lowLevel).toBe(false);
    expect(above.conducting).toBe(true);
  });
});
