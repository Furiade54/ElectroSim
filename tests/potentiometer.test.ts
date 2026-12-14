import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { simulateCircuit } from '../src/simulation/analog/dc-simulator';
import { useEditorStore } from '../src/store/editor-store';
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

function potentiometerCircuit(
  options: { resistance?: number; position?: number; first?: string; second?: string } = {},
) {
  return {
    nodes: [
      component('source', 'BATTERY_9V'),
      component('pot', 'POTENTIOMETER', {
        resistance: options.resistance ?? 10_000,
        position: options.position ?? 0.4,
      }),
      component('led', 'LED'),
    ],
    edges: [
      wire('e1', 'source', 'positive', 'pot', options.first ?? 'terminal1'),
      wire('e2', 'pot', options.second ?? 'wiper', 'led', 'anode'),
      wire('e3', 'led', 'cathode', 'source', 'negative'),
    ],
  };
}

describe('potenciómetro', () => {
  it('funciona como resistencia variable entre un extremo y el cursor', () => {
    const { nodes, edges } = potentiometerCircuit();
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(7 / 4000, 6);
    expect(result.flow).toEqual({ e1: 'forward', e2: 'forward', e3: 'forward' });
  });

  it('reduce la resistencia al acercar el cursor al extremo conectado', () => {
    const near = simulateCircuit(potentiometerCircuit({ position: 0.2 }));
    const far = simulateCircuit(potentiometerCircuit({ position: 0.9 }));

    expect(near.current).toBeGreaterThan(far.current ?? 0);
  });

  it('usa el complemento cuando se conecta el cursor con el extremo 2', () => {
    const { nodes, edges } = potentiometerCircuit({
      position: 0.25,
      first: 'wiper',
      second: 'terminal2',
    });
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(7 / 7500, 6);
  });

  it('usa la resistencia total si se conectan los dos extremos', () => {
    const { nodes, edges } = potentiometerCircuit({ second: 'terminal2' });
    const result = simulateCircuit({ nodes, edges });

    expect(result.current).toBeCloseTo(7 / 10_000, 6);
  });

  it('describe la posición del cursor y el tramo usado', () => {
    const { nodes, edges } = potentiometerCircuit();
    const result = simulateCircuit({ nodes, edges });

    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Potenciómetro')),
    ).toBe(true);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('40 %')),
    ).toBe(true);
  });

  it('rechaza el potenciómetro con los tres terminales conectados', () => {
    const { nodes, edges } = potentiometerCircuit();
    const result = simulateCircuit({
      nodes,
      edges: [...edges, wire('e4', 'pot', 'terminal2', 'led', 'cathode')],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('tres terminales')),
    ).toBe(true);
  });

  it('advierte si el cursor deja el tramo en 0 Ω', () => {
    const { nodes, edges } = potentiometerCircuit({ position: 0 });
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('0 Ω')),
    ).toBe(true);
  });

  it('ignora los potenciómetros sin conectar en un circuito con resistencia', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY_9V'),
        component('resistor', 'RESISTOR_1K'),
        component('led', 'LED'),
        component('spare', 'POTENTIOMETER'),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'resistor', 'terminal1'),
        wire('e2', 'resistor', 'terminal2', 'led', 'anode'),
        wire('e3', 'led', 'cathode', 'source', 'negative'),
      ],
    });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(0.007, 5);
  });

  it('puede usarse como resistencia de colector de un transistor', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY_9V'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED'),
        component('rb', 'RESISTOR_1K', { resistance: 10_000 }),
        component('pot', 'POTENTIOMETER', { position: 0.5 }),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'pot', 'terminal1'),
        wire('e2', 'pot', 'wiper', 'led', 'anode'),
        wire('e3', 'led', 'cathode', 'transistor', 'collector'),
        wire('e4', 'transistor', 'emitter', 'source', 'negative'),
        wire('e5', 'source', 'positive', 'rb', 'terminal1'),
        wire('e6', 'rb', 'terminal2', 'transistor', 'base'),
      ],
    });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo((9 - 2 - 0.2) / 5000, 6);
  });
});

describe('potenciómetro en el editor', () => {
  beforeEach(() => {
    useEditorStore.setState({
      status: 'idle',
      simulation: null,
      messages: [],
      nodes: [],
      edges: [],
    });
  });

  it('ajusta y limita la posición del cursor entre 0 y 1', () => {
    const store = useEditorStore.getState();
    store.addComponent('POTENTIOMETER', { x: 0, y: 0 });
    const [node] = useEditorStore.getState().nodes;

    useEditorStore.getState().setPotentiometerPosition(node.id, 1.5);

    const state = useEditorStore.getState();
    expect(state.nodes[0]?.data.position).toBe(1);
    expect(state.messages.at(-1)?.message).toContain('100 %');
  });

  it('acepta un valor de resistencia para el potenciómetro', () => {
    const store = useEditorStore.getState();
    store.addComponent('POTENTIOMETER', { x: 0, y: 0 });
    const [node] = useEditorStore.getState().nodes;

    useEditorStore.getState().setResistance(node.id, 5000);

    const state = useEditorStore.getState();
    expect(state.nodes[0]?.data.resistance).toBe(5000);
    expect(state.messages.at(-1)?.message).toContain('potenciómetro');
  });
});
