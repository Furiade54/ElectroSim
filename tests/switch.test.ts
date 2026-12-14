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

function switchCircuit(closed: boolean) {
  return {
    nodes: [
      component('source', 'BATTERY_9V'),
      component('sw', 'SWITCH', { closed }),
      component('resistor', 'RESISTOR_1K'),
      component('led', 'LED'),
    ],
    edges: [
      wire('e1', 'source', 'positive', 'sw', 'terminal1'),
      wire('e2', 'sw', 'terminal2', 'resistor', 'terminal1'),
      wire('e3', 'resistor', 'terminal2', 'led', 'anode'),
      wire('e4', 'led', 'cathode', 'source', 'negative'),
    ],
  };
}

describe('interruptor', () => {
  it('cierra el circuito cuando está cerrado', () => {
    const { nodes, edges } = switchCircuit(true);
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(0.007, 5);
    expect(result.flow).toEqual({
      e1: 'forward',
      e2: 'forward',
      e3: 'forward',
      e4: 'forward',
    });
  });

  it('avisa de que el interruptor está abierto sin detener la simulación', () => {
    const { nodes, edges } = switchCircuit(false);
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(false);
    expect(result.active).toBe(true);
    expect(result.current).toBe(0);
    expect(
      result.diagnostics.some(
        (diagnostic) =>
          diagnostic.message.includes('interruptor') && diagnostic.message.includes('abierto'),
      ),
    ).toBe(true);
  });
});
