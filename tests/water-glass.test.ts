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

function waterCircuit(options: { resistance?: number; left?: string; right?: string } = {}) {
  return {
    nodes: [
      component('source', 'BATTERY_9V'),
      component('water', 'WATER_GLASS', options.resistance ? { resistance: options.resistance } : {}),
      component('led', 'LED'),
    ],
    edges: [
      wire('e1', 'source', 'positive', 'water', options.left ?? 'surfaceLeft'),
      wire('e2', 'water', options.right ?? 'surfaceRight', 'led', 'anode'),
      wire('e3', 'led', 'cathode', 'source', 'negative'),
    ],
  };
}

describe('vaso de agua', () => {
  it('conduce la corriente como una resistencia en serie', () => {
    const { nodes, edges } = waterCircuit();
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(7 / 16_667, 6);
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
});
