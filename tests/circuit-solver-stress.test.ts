import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { solveCircuit } from '../src/simulation/analog/circuit-solver';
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

describe('estrés y precisión del solucionador', () => {
  it('resuelve una resistencia de 0,001 Ω con precisión', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY', { voltage: 1 }),
        component('r', 'RESISTOR', { resistance: 0.001 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r', 'terminal1'),
        wire('e2', 'r', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.status).toBe('unique');
    expect(solution.components.r.current).toBeCloseTo(1000, 6);
    expect(solution.components.r.voltage).toBeCloseTo(1, 9);
    expect(solution.components.r.power).toBeCloseTo(1000, 6);
    expect(solution.checks.ohm.passed).toBe(true);
    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.consistency.passed).toBe(true);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('resuelve una resistencia de 1 GΩ con precisión', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY', { voltage: 1 }),
        component('r', 'RESISTOR', { resistance: 1e9 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r', 'terminal1'),
        wire('e2', 'r', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.status).toBe('unique');
    expect(solution.components.r.current).toBeCloseTo(1e-9, 15);
    expect(solution.components.r.voltage).toBeCloseTo(1, 9);
    expect(solution.components.r.power).toBeCloseTo(1e-9, 15);
    expect(solution.checks.ohm.passed).toBe(true);
    expect(solution.checks.consistency.passed).toBe(true);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('resuelve ramas con resistencias de magnitudes muy diferentes', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY', { voltage: 1 }),
        component('r1', 'RESISTOR', { resistance: 0.001 }),
        component('r2', 'RESISTOR', { resistance: 1e9 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'battery', 'negative'),
        wire('e3', 'battery', 'positive', 'r2', 'terminal1'),
        wire('e4', 'r2', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.status).toBe('unique');
    expect(solution.components.r1.current).toBeCloseTo(1000, 6);
    expect(solution.components.r2.current).toBeCloseTo(1e-9, 15);
    expect(solution.components.battery.current).toBeCloseTo(-1000.000000001, 6);
    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('resuelve una red en serie con cientos de nodos', () => {
    const resistorCount = 200;
    const nodes: CircuitNode[] = [
      component('battery', 'BATTERY'),
      ...Array.from({ length: resistorCount }, (_, index) =>
        component(`r${index + 1}`, 'RESISTOR', { resistance: 1000 }),
      ),
    ];
    const edges: Edge[] = [
      wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
      ...Array.from({ length: resistorCount - 1 }, (_, index) =>
        wire(
          `e${index + 2}`,
          `r${index + 1}`,
          'terminal2',
          `r${index + 2}`,
          'terminal1',
        ),
      ),
      wire(
        `e${resistorCount + 1}`,
        `r${resistorCount}`,
        'terminal2',
        'battery',
        'negative',
      ),
    ];

    const solution = solveCircuit({ nodes, edges });

    expect(solution.success).toBe(true);
    expect(solution.status).toBe('unique');
    expect(solution.nodes.length).toBeGreaterThan(200);
    expect(solution.components.battery.current).toBeCloseTo(-9 / 200000, 9);
    expect(solution.pinVoltages['r100:terminal2']).toBeCloseTo(4.5, 4);
    expect(solution.checks.ohm.passed).toBe(true);
    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.kvl.passed).toBe(true);
    expect(solution.checks.consistency.passed).toBe(true);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('coincide con los valores de referencia de un netlist SPICE (puente de Wheatstone)', () => {
    // Netlist equivalente:
    // V1 A 0 DC 10
    // R1 A B 1k
    // R2 B 0 2k
    // R3 A C 3k
    // R4 C 0 6k
    // R5 B C 1k
    // .op
    const solution = solveCircuit({
      nodes: [
        component('v1', 'BATTERY', { voltage: 10 }),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance: 2000 }),
        component('r3', 'RESISTOR', { resistance: 3000 }),
        component('r4', 'RESISTOR', { resistance: 6000 }),
        component('r5', 'RESISTOR', { resistance: 1000 }),
      ],
      edges: [
        wire('e1', 'v1', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'r2', 'terminal1'),
        wire('e3', 'r2', 'terminal2', 'v1', 'negative'),
        wire('e4', 'v1', 'positive', 'r3', 'terminal1'),
        wire('e5', 'r3', 'terminal2', 'r4', 'terminal1'),
        wire('e6', 'r4', 'terminal2', 'v1', 'negative'),
        wire('e7', 'r1', 'terminal2', 'r5', 'terminal1'),
        wire('e8', 'r5', 'terminal2', 'r3', 'terminal2'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.pinVoltages['r1:terminal2']).toBeCloseTo(10 / 1.5, 6);
    expect(solution.pinVoltages['r3:terminal2']).toBeCloseTo(10 / 1.5, 6);
    expect(solution.components.r1.current).toBeCloseTo(0.003333333333, 9);
    expect(solution.components.r2.current).toBeCloseTo(0.003333333333, 9);
    expect(solution.components.r3.current).toBeCloseTo(0.001111111111, 9);
    expect(solution.components.r4.current).toBeCloseTo(0.001111111111, 9);
    expect(solution.components.r5.current).toBeCloseTo(0, 9);
    expect(solution.components.v1.current).toBeCloseTo(-0.004444444444, 9);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('es estable ante pequeños cambios en la tensión de alimentación', () => {
    const circuit = (voltage: number) => ({
      nodes: [
        component('battery', 'BATTERY', { voltage }),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance: 2000 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'r2', 'terminal1'),
        wire('e3', 'r2', 'terminal2', 'battery', 'negative'),
      ],
    });

    const base = solveCircuit(circuit(9));
    const perturbed = solveCircuit(circuit(9.001));

    expect(base.success).toBe(true);
    expect(perturbed.success).toBe(true);
    expect(perturbed.components.r1.current! - base.components.r1.current!).toBeCloseTo(
      0.001 / 3000,
      9,
    );
    expect(perturbed.pinVoltages['r1:terminal2']).toBeGreaterThan(
      base.pinVoltages['r1:terminal2']!,
    );
    expect(perturbed.checks.kcl.passed).toBe(true);
    expect(perturbed.checks.powerBalance.passed).toBe(true);
  });

  it('es estable ante pequeños cambios en una resistencia', () => {
    const circuit = (resistance: number) => ({
      nodes: [
        component('battery', 'BATTERY'),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'r2', 'terminal1'),
        wire('e3', 'r2', 'terminal2', 'battery', 'negative'),
      ],
    });

    const base = solveCircuit(circuit(2000));
    const perturbed = solveCircuit(circuit(2000.001));

    expect(base.success).toBe(true);
    expect(perturbed.success).toBe(true);
    expect(perturbed.components.r2.current).toBeCloseTo(9 / 3000.001, 9);
    expect(base.components.r2.current! - perturbed.components.r2.current!).toBeGreaterThan(0);
    expect(perturbed.checks.kvl.passed).toBe(true);
    expect(perturbed.checks.powerBalance.passed).toBe(true);
  });

  it('resuelve dos fuentes en una red con una fuente que absorbe potencia', () => {
    const solution = solveCircuit({
      nodes: [
        component('b1', 'BATTERY', { voltage: 9 }),
        component('b2', 'POWER_SUPPLY', { voltage: 3 }),
        component('r', 'RESISTOR', { resistance: 1000 }),
      ],
      edges: [
        wire('e1', 'b1', 'negative', 'b2', 'negative'),
        wire('e2', 'b1', 'positive', 'r', 'terminal1'),
        wire('e3', 'r', 'terminal2', 'b2', 'positive'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.status).toBe('unique');
    expect(solution.components.r.current).toBeCloseTo(0.006, 6);
    expect(solution.components.b1.current).toBeCloseTo(-0.006, 6);
    expect(solution.components.b2.current).toBeCloseTo(0.006, 6);
    expect(solution.components.b1.power).toBeCloseTo(-0.054, 6);
    expect(solution.components.b2.power).toBeCloseTo(0.018, 6);
    expect(solution.components.r.power).toBeCloseTo(0.036, 6);
    expect(solution.checks.powerBalance.suppliedPower).toBeCloseTo(0.036, 6);
    expect(solution.checks.powerBalance.consumedPower).toBeCloseTo(0.036, 6);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('resuelve diodos en varias ramas y mantiene el determinismo', () => {
    const snapshot = {
      nodes: [
        component('battery', 'BATTERY'),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('led1', 'LED', { ledColor: 'red' }),
        component('r2', 'RESISTOR', { resistance: 2000 }),
        component('led2', 'LED', { ledColor: 'green' }),
        component('r3', 'RESISTOR', { resistance: 1000 }),
        component('led3', 'LED', { ledColor: 'blue' }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'led1', 'anode'),
        wire('e3', 'led1', 'cathode', 'battery', 'negative'),
        wire('e4', 'battery', 'positive', 'r2', 'terminal1'),
        wire('e5', 'r2', 'terminal2', 'led2', 'anode'),
        wire('e6', 'led2', 'cathode', 'battery', 'negative'),
        wire('e7', 'battery', 'positive', 'r3', 'terminal1'),
        wire('e8', 'r3', 'terminal2', 'led3', 'cathode'),
        wire('e9', 'led3', 'anode', 'battery', 'negative'),
      ],
    };

    const first = solveCircuit(snapshot);
    const second = solveCircuit(snapshot);
    const third = solveCircuit(snapshot);

    expect(first.success).toBe(true);
    expect(first.components.led1).toMatchObject({ conducting: true, polarity: 'forward' });
    expect(first.components.led1.current).toBeCloseTo(0.007, 6);
    expect(first.components.led2).toMatchObject({ conducting: true, polarity: 'forward' });
    expect(first.components.led2.current).toBeCloseTo((9 - 2.1) / 2000, 6);
    expect(first.components.led3).toMatchObject({ conducting: false, polarity: 'reverse' });
    expect(first.components.led3.current).toBe(0);
    expect(first.components.battery.current).toBeCloseTo(-0.007 - (9 - 2.1) / 2000, 6);
    expect(first.checks.kcl.passed).toBe(true);
    expect(first.checks.kvl.passed).toBe(true);
    expect(first.checks.powerBalance.passed).toBe(true);

    expect(second).toEqual(first);
    expect(third).toEqual(first);
  });
});
