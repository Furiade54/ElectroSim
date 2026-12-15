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

function buzzerCircuit(options: { resistance?: number } = {}) {
  return {
    nodes: [
      component('source', 'BATTERY'),
      component('buzzer', 'BUZZER', options.resistance ? { resistance: options.resistance } : {}),
    ],
    edges: [
      wire('e1', 'source', 'positive', 'buzzer', 'terminal1'),
      wire('e2', 'buzzer', 'terminal2', 'source', 'negative'),
    ],
  };
}

describe('zumbador', () => {
  it('suena conectado directamente a la pila', () => {
    const result = simulateCircuit(buzzerCircuit());

    expect(result.buzzerOn).toBe(true);
    expect(result.ledOn).toBe(false);
    expect(result.current).toBeCloseTo(9 / 1000, 6);
    expect(result.flow).toEqual({ e1: 'forward', e2: 'forward' });
  });

  it('suena en serie con un LED', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY'),
        component('buzzer', 'BUZZER'),
        component('led', 'LED'),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'buzzer', 'terminal1'),
        wire('e2', 'buzzer', 'terminal2', 'led', 'anode'),
        wire('e3', 'led', 'cathode', 'source', 'negative'),
      ],
    });

    expect(result.ledOn).toBe(true);
    expect(result.buzzerOn).toBe(true);
    expect(result.current).toBeCloseTo((9 - 2) / 1000, 6);
  });

  it('avisa si la corriente supera el máximo del zumbador', () => {
    const result = simulateCircuit(buzzerCircuit({ resistance: 100 }));

    expect(result.buzzerOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Corriente excesiva')),
    ).toBe(true);
  });

  it('avisa si la corriente es insuficiente para sonar', () => {
    const result = simulateCircuit(buzzerCircuit({ resistance: 100_000 }));

    expect(result.buzzerOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('insuficiente')),
    ).toBe(true);
  });

  it('exige conectarlo entre el positivo y el negativo', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY'),
        component('buzzer', 'BUZZER'),
      ],
      edges: [wire('e1', 'source', 'positive', 'buzzer', 'terminal1')],
    });

    expect(result.buzzerOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Conecta el zumbador')),
    ).toBe(true);
  });

  it('no admite varios zumbadores', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY'),
        component('buzzer1', 'BUZZER'),
        component('buzzer2', 'BUZZER'),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'buzzer1', 'terminal1'),
        wire('e2', 'buzzer1', 'terminal2', 'source', 'negative'),
        wire('e3', 'source', 'positive', 'buzzer2', 'terminal1'),
      ],
    });

    expect(result.buzzerOn).toBe(false);
    expect(result.diagnostics[0]?.message).toContain('solo admite');
  });

  it('suena controlado por un transistor NPN', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('buzzer', 'BUZZER'),
        component('rb', 'RESISTOR', { resistance: 10_000 }),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'buzzer', 'terminal1'),
        wire('e2', 'buzzer', 'terminal2', 'transistor', 'collector'),
        wire('e3', 'transistor', 'emitter', 'source', 'negative'),
        wire('e4', 'source', 'positive', 'rb', 'terminal1'),
        wire('e5', 'rb', 'terminal2', 'transistor', 'base'),
      ],
    });

    expect(result.buzzerOn).toBe(true);
    expect(result.ledOn).toBe(false);
    expect(result.active).toBe(true);
    expect(result.current).toBeCloseTo((9 - 0.2) / 1000, 6);
    expect(result.flow).toEqual({
      e1: 'forward',
      e2: 'forward',
      e3: 'forward',
    });
    expect(result.actuators?.buzzer).toMatchObject({
      kind: 'BUZZER',
      nodeId: 'buzzer',
      on: true,
    });
  });

  it('no suena con el transistor en corte si falta la polarización de base', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('buzzer', 'BUZZER'),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'buzzer', 'terminal1'),
        wire('e2', 'buzzer', 'terminal2', 'transistor', 'collector'),
        wire('e3', 'transistor', 'emitter', 'source', 'negative'),
      ],
    });

    expect(result.buzzerOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('corte')),
    ).toBe(true);
  });

  it('avisa si el zumbador controlado por transistor recibe corriente excesiva', () => {
    const result = simulateCircuit({
      nodes: [
        component('source', 'BATTERY'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('buzzer', 'BUZZER', { resistance: 100 }),
        component('rb', 'RESISTOR', { resistance: 1_000 }),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'buzzer', 'terminal1'),
        wire('e2', 'buzzer', 'terminal2', 'transistor', 'collector'),
        wire('e3', 'transistor', 'emitter', 'source', 'negative'),
        wire('e4', 'source', 'positive', 'rb', 'terminal1'),
        wire('e5', 'rb', 'terminal2', 'transistor', 'base'),
      ],
    });

    expect(result.buzzerOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Corriente excesiva')),
    ).toBe(true);
  });
});

describe('zumbador en el editor', () => {
  beforeEach(() => {
    useEditorStore.setState({
      status: 'idle',
      simulation: null,
      messages: [],
      nodes: [],
      edges: [],
    });
  });

  it('permite ajustar su resistencia interna', () => {
    const store = useEditorStore.getState();
    store.addComponent('BUZZER', { x: 0, y: 0 });
    const [buzzer] = useEditorStore.getState().nodes;

    useEditorStore.getState().setResistance(buzzer.id, 220);

    const state = useEditorStore.getState();
    expect(state.nodes[0]?.data.resistance).toBe(220);
    expect(state.messages.at(-1)?.message).toContain('zumbador');
  });

  it('marca la simulación en marcha cuando solo suena el zumbador', () => {
    const store = useEditorStore.getState();
    store.addComponent('BATTERY', { x: 0, y: 0 });
    store.addComponent('BUZZER', { x: 200, y: 0 });
    const [battery, buzzer] = useEditorStore.getState().nodes;

    useEditorStore.getState().onConnect({
      source: battery.id,
      sourceHandle: 'positive',
      target: buzzer.id,
      targetHandle: 'terminal1',
    });
    useEditorStore.getState().onConnect({
      source: buzzer.id,
      sourceHandle: 'terminal2',
      target: battery.id,
      targetHandle: 'negative',
    });

    useEditorStore.getState().startSimulation();

    const state = useEditorStore.getState();
    expect(state.status).toBe('running');
    expect(state.simulation?.buzzerOn).toBe(true);
    expect(state.simulation?.ledOn).toBe(false);
    expect(state.messages.at(-1)?.message).toBe('Zumbador activo.');
  });
});
