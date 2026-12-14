import { beforeEach, describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { formatCapacitance, parseCapacitance } from '../src/circuit/catalog';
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

function capacitorCircuit() {
  return {
    nodes: [
      component('source', 'BATTERY_9V'),
      component('resistor', 'RESISTOR_1K'),
      component('capacitor', 'CAPACITOR'),
      component('led', 'LED'),
    ],
    edges: [
      wire('e1', 'source', 'positive', 'resistor', 'terminal1'),
      wire('e2', 'resistor', 'terminal2', 'capacitor', 'terminal1'),
      wire('e3', 'capacitor', 'terminal2', 'led', 'anode'),
      wire('e4', 'led', 'cathode', 'source', 'negative'),
    ],
  };
}

describe('capacitor', () => {
  it('bloquea la corriente continua cuando está en serie', () => {
    const result = simulateCircuit(capacitorCircuit());

    expect(result.ledOn).toBe(false);
    expect(result.current).toBeNull();
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.message.includes('bloquea la corriente continua'),
      ),
    ).toBe(true);
  });

  it('no impide un circuito válido si está en paralelo con la fuente', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY_9V'),
        component('resistor', 'RESISTOR_1K'),
        component('capacitor', 'CAPACITOR'),
        component('led', 'LED'),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'resistor', 'terminal1'),
        wire('e2', 'resistor', 'terminal2', 'led', 'anode'),
        wire('e3', 'led', 'cathode', 'source', 'negative'),
        wire('e4', 'source', 'positive', 'capacitor', 'terminal1'),
        wire('e5', 'capacitor', 'terminal2', 'source', 'negative'),
      ],
    });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(0.007, 5);
  });

  it('se ignora si no está conectado', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY_9V'),
        component('resistor', 'RESISTOR_1K'),
        component('led', 'LED'),
        component('spare', 'CAPACITOR'),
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

  it('advierte de que el capacitor bloquea el transistor', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY_9V'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED'),
        component('rb', 'RESISTOR_1K', { resistance: 10_000 }),
        component('rc', 'RESISTOR_1K', { resistance: 470 }),
        component('capacitor', 'CAPACITOR'),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'capacitor', 'terminal1'),
        wire('e2', 'capacitor', 'terminal2', 'rc', 'terminal1'),
        wire('e3', 'rc', 'terminal2', 'led', 'anode'),
        wire('e4', 'led', 'cathode', 'transistor', 'collector'),
        wire('e5', 'transistor', 'emitter', 'source', 'negative'),
        wire('e6', 'source', 'positive', 'rb', 'terminal1'),
        wire('e7', 'rb', 'terminal2', 'transistor', 'base'),
      ],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('capacitor')),
    ).toBe(true);
  });

  it('no bloquea el transistor si sus dos terminales están en el mismo nodo', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY_9V'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED'),
        component('capacitor', 'CAPACITOR'),
      ],
      edges: [
        wire('e1', 'led', 'anode', 'source', 'positive'),
        wire('e2', 'led', 'cathode', 'transistor', 'collector'),
        wire('e3', 'transistor', 'emitter', 'source', 'negative'),
        wire('e4', 'source', 'positive', 'capacitor', 'terminal1'),
        wire('e5', 'capacitor', 'terminal2', 'source', 'positive'),
      ],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('corte')),
    ).toBe(true);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('capacitor')),
    ).toBe(false);
  });

  it('no bloquea un transistor si está en paralelo con la fuente', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY_9V'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED'),
        component('rb', 'RESISTOR_1K', { resistance: 10_000 }),
        component('rc', 'RESISTOR_1K', { resistance: 470 }),
        component('capacitor', 'CAPACITOR'),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'rc', 'terminal1'),
        wire('e2', 'rc', 'terminal2', 'led', 'anode'),
        wire('e3', 'led', 'cathode', 'transistor', 'collector'),
        wire('e4', 'transistor', 'emitter', 'source', 'negative'),
        wire('e5', 'source', 'positive', 'rb', 'terminal1'),
        wire('e6', 'rb', 'terminal2', 'transistor', 'base'),
        wire('e7', 'source', 'positive', 'capacitor', 'terminal1'),
        wire('e8', 'capacitor', 'terminal2', 'source', 'negative'),
      ],
    });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo((9 - 2 - 0.2) / 470, 6);
  });
});

describe('capacitancia', () => {
  it('formatea faradios con la unidad adecuada', () => {
    expect(formatCapacitance(100e-6)).toBe('100 µF');
    expect(formatCapacitance(1e-3)).toBe('1 mF');
    expect(formatCapacitance(2e-9)).toBe('2 nF');
    expect(formatCapacitance(1.5)).toBe('1,5 F');
  });

  it('interpreta valores con sufijos', () => {
    expect(parseCapacitance('100')).toBeCloseTo(100e-6, 12);
    expect(parseCapacitance('0,1mF')).toBeCloseTo(100e-6, 12);
    expect(parseCapacitance('10nF')).toBeCloseTo(10e-9, 15);
    expect(parseCapacitance('1F')).toBe(1);
    expect(parseCapacitance('abc')).toBeNull();
  });
});

describe('capacitor en el editor', () => {
  beforeEach(() => {
    useEditorStore.setState({
      status: 'idle',
      simulation: null,
      messages: [],
      nodes: [],
      edges: [],
    });
  });

  it('actualiza la capacitancia del componente', () => {
    const store = useEditorStore.getState();
    store.addComponent('CAPACITOR', { x: 0, y: 0 });
    const [node] = useEditorStore.getState().nodes;

    useEditorStore.getState().setCapacitance(node.id, 470e-6);

    const state = useEditorStore.getState();
    expect(state.nodes[0]?.data.capacitance).toBeCloseTo(470e-6, 12);
    expect(state.messages.at(-1)?.message).toContain('470 µF');
  });
});
