import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import {
  analyzeElectricalCircuit,
  simulateCircuit,
} from '../src/simulation/analog/dc-simulator';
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

function seriesCircuit(options: { reverseLed?: boolean } = {}) {
  return {
    nodes: [
      component('battery', 'BATTERY'),
      component('resistor', 'RESISTOR'),
      component('led', 'LED'),
    ],
    edges: [
      wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
      wire(
        'e2',
        'resistor',
        'terminal2',
        'led',
        options.reverseLed ? 'cathode' : 'anode',
      ),
      wire(
        'e3',
        'led',
        options.reverseLed ? 'anode' : 'cathode',
        'battery',
        'negative',
      ),
    ],
  };
}

describe('análisis eléctrico (nivel 3)', () => {
  it('obtiene polarización, conducción, tensiones, corrientes y estados por componente', () => {
    const analysis = analyzeElectricalCircuit(seriesCircuit());

    expect(analysis.topology.valid).toBe(true);
    expect(analysis.ledOn).toBe(true);
    expect(analysis.current).toBeCloseTo(0.007, 5);

    expect(analysis.components.battery).toMatchObject({
      nodeId: 'battery',
      kind: 'BATTERY',
      state: 'active',
      conducting: true,
      voltage: 9,
    });
    expect(analysis.components.battery.current).toBeCloseTo(0.007, 5);

    expect(analysis.components.resistor).toMatchObject({
      state: 'conducting',
      conducting: true,
    });
    expect(analysis.components.resistor.voltage).toBeCloseTo(7, 5);
    expect(analysis.components.resistor.current).toBeCloseTo(0.007, 5);
    expect(analysis.components.resistor.power).toBeCloseTo(0.049, 5);

    expect(analysis.components.led).toMatchObject({
      state: 'on',
      conducting: true,
      polarity: 'forward',
      voltage: 2,
    });
    expect(analysis.components.led.current).toBeCloseTo(0.007, 5);

    expect(analysis.solution.success).toBe(true);
    expect(analysis.solution.checks.ohm.passed).toBe(true);
    expect(analysis.solution.checks.kcl.passed).toBe(true);
    expect(analysis.solution.checks.kvl.passed).toBe(true);
    expect(analysis.solution.checks.powerBalance.passed).toBe(true);
    expect(analysis.solution.pinVoltages['resistor:terminal2']).toBeCloseTo(2, 5);
    expect(analysis.solution.components.resistor.voltage).toBeCloseTo(7, 5);
  });

  it('detecta polaridad inversa en el LED', () => {
    const analysis = analyzeElectricalCircuit(seriesCircuit({ reverseLed: true }));

    expect(analysis.ledOn).toBe(false);
    expect(analysis.components.led).toMatchObject({
      state: 'reverse-polarity',
      conducting: false,
      polarity: 'reverse',
      current: 0,
    });
    // El LED sigue siendo un elemento conductor topológicamente.
    expect(analysis.topology.valid).toBe(true);
  });

  it('informa interruptor abierto y circuito abierto en capas distintas', () => {
    const analysis = analyzeElectricalCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('switch', 'SWITCH', { closed: false }),
        component('resistor', 'RESISTOR'),
        component('led', 'LED'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'switch', 'terminal1'),
        wire('e2', 'switch', 'terminal2', 'resistor', 'terminal1'),
        wire('e3', 'resistor', 'terminal2', 'led', 'anode'),
        wire('e4', 'led', 'cathode', 'battery', 'negative'),
      ],
    });

    expect(analysis.active).toBe(true);
    expect(analysis.current).toBe(0);
    expect(analysis.components.switch).toMatchObject({
      state: 'open',
      conducting: false,
      current: 0,
    });
    expect(analysis.topology.valid).toBe(false);
    expect(
      analysis.topology.issues.some((issue) => issue.code === 'open-circuit'),
    ).toBe(true);
  });

  it('marca el capacitor como bloqueado en corriente continua', () => {
    const analysis = analyzeElectricalCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('resistor', 'RESISTOR'),
        component('capacitor', 'CAPACITOR'),
        component('led', 'LED'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
        wire('e2', 'resistor', 'terminal2', 'capacitor', 'terminal1'),
        wire('e3', 'capacitor', 'terminal2', 'led', 'anode'),
        wire('e4', 'led', 'cathode', 'battery', 'negative'),
      ],
    });

    expect(analysis.ledOn).toBe(false);
    expect(analysis.components.capacitor).toMatchObject({
      state: 'blocked',
      conducting: false,
      current: 0,
    });
  });

  it('analiza el estado de conducción del transistor', () => {
    const analysis = analyzeElectricalCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED'),
        component('rb', 'RESISTOR', { resistance: 10_000 }),
        component('rc', 'RESISTOR', { resistance: 470 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'rc', 'terminal1'),
        wire('e2', 'rc', 'terminal2', 'led', 'anode'),
        wire('e3', 'led', 'cathode', 'transistor', 'collector'),
        wire('e4', 'transistor', 'emitter', 'battery', 'negative'),
        wire('e5', 'battery', 'positive', 'rb', 'terminal1'),
        wire('e6', 'rb', 'terminal2', 'transistor', 'base'),
      ],
    });

    expect(analysis.ledOn).toBe(true);
    expect(analysis.components.transistor).toMatchObject({
      state: 'saturated',
      conducting: true,
      voltage: 0.2,
    });
    expect(analysis.components.transistor.current).toBeGreaterThan(0);
  });

  it('mantiene el resultado clásico de simulateCircuit usando el nivel 3', () => {
    const snapshot = seriesCircuit();
    const classic = simulateCircuit(snapshot);
    const analysis = analyzeElectricalCircuit(snapshot);

    expect(classic.ledOn).toBe(analysis.ledOn);
    expect(classic.buzzerOn).toBe(analysis.buzzerOn);
    expect(classic.current).toBe(analysis.current);
    expect(classic.flow).toEqual(analysis.flow);
    expect(classic.actuators).toEqual(analysis.actuators);
  });
});
