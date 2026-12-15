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

describe('solucionador de circuitos (análisis nodal)', () => {
  it('resuelve dos resistencias en serie', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance: 2000 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'r2', 'terminal1'),
        wire('e3', 'r2', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.pinVoltages['battery:positive']).toBeCloseTo(9, 6);
    expect(solution.pinVoltages['battery:negative']).toBeCloseTo(0, 6);
    expect(solution.pinVoltages['r1:terminal2']).toBeCloseTo(6, 6);
    expect(solution.pinVoltages['r2:terminal1']).toBeCloseTo(6, 6);

    expect(solution.components.r1.voltage).toBeCloseTo(3, 6);
    expect(solution.components.r1.current).toBeCloseTo(0.003, 6);
    expect(solution.components.r2.voltage).toBeCloseTo(6, 6);
    expect(solution.components.r2.current).toBeCloseTo(0.003, 6);
    expect(solution.components.battery.current).toBeCloseTo(-0.003, 6);
    expect(solution.components.battery.power).toBeCloseTo(-0.027, 6);

    expect(solution.checks.ohm.passed).toBe(true);
    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.kvl.passed).toBe(true);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('resuelve dos resistencias en paralelo', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance: 2000 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'battery', 'negative'),
        wire('e3', 'battery', 'positive', 'r2', 'terminal1'),
        wire('e4', 'r2', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.pinVoltages['r1:terminal1']).toBeCloseTo(9, 6);
    expect(solution.pinVoltages['r2:terminal1']).toBeCloseTo(9, 6);
    expect(solution.components.r1.current).toBeCloseTo(0.009, 6);
    expect(solution.components.r2.current).toBeCloseTo(0.0045, 6);
    expect(solution.components.battery.current).toBeCloseTo(-0.0135, 6);
    expect(solution.components.battery.power).toBeCloseTo(-0.1215, 6);

    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.kvl.passed).toBe(true);
  });

  it('resuelve un divisor de tensión', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY', { voltage: 12 }),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance: 1000 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'r2', 'terminal1'),
        wire('e3', 'r2', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.pinVoltages['r1:terminal2']).toBeCloseTo(6, 6);
    expect(solution.pinVoltages['r2:terminal1']).toBeCloseTo(6, 6);
    expect(solution.components.r1.voltage).toBeCloseTo(6, 6);
    expect(solution.components.r2.voltage).toBeCloseTo(6, 6);
    expect(solution.components.r1.current).toBeCloseTo(0.006, 6);
    expect(solution.components.r2.current).toBeCloseTo(0.006, 6);
    expect(solution.components.battery.current).toBeCloseTo(-0.006, 6);
  });

  it('resuelve dos LED con polaridades diferentes', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('led1', 'LED'),
        component('r2', 'RESISTOR', { resistance: 1000 }),
        component('led2', 'LED'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'led1', 'anode'),
        wire('e3', 'led1', 'cathode', 'battery', 'negative'),
        wire('e4', 'battery', 'positive', 'r2', 'terminal1'),
        wire('e5', 'r2', 'terminal2', 'led2', 'cathode'),
        wire('e6', 'led2', 'anode', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.components.led1).toMatchObject({
      conducting: true,
      polarity: 'forward',
      voltage: 2,
    });
    expect(solution.components.led1.current).toBeCloseTo(0.007, 6);
    expect(solution.components.led2).toMatchObject({
      conducting: false,
      polarity: 'reverse',
      current: 0,
    });
    expect(solution.components.led2.voltage).toBeLessThan(0);
    expect(solution.components.led2.power).toBe(0);
    expect(solution.components.r2.current).toBeCloseTo(0, 6);
    expect(solution.components.battery.current).toBeCloseTo(-0.007, 6);

    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.kvl.passed).toBe(true);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('resuelve dos fuentes de alimentación en serie', () => {
    const solution = solveCircuit({
      nodes: [
        component('b1', 'BATTERY', { voltage: 9 }),
        component('b2', 'POWER_SUPPLY', { voltage: 3 }),
        component('r', 'RESISTOR', { resistance: 1000 }),
      ],
      edges: [
        wire('e1', 'b1', 'negative', 'b2', 'positive'),
        wire('e2', 'b2', 'negative', 'r', 'terminal2'),
        wire('e3', 'r', 'terminal1', 'b1', 'positive'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.components.r.voltage).toBeCloseTo(12, 6);
    expect(solution.components.r.current).toBeCloseTo(0.012, 6);
    expect(solution.components.b1.current).toBeCloseTo(-0.012, 6);
    expect(solution.components.b2.current).toBeCloseTo(-0.012, 6);
    expect(solution.checks.powerBalance.suppliedPower).toBeCloseTo(0.144, 6);
    expect(solution.checks.powerBalance.consumedPower).toBeCloseTo(0.144, 6);
    expect(solution.checks.powerBalance.passed).toBe(true);
    expect(solution.checks.kvl.passed).toBe(true);
  });

  it('resuelve un circuito con varias ramas', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY', { voltage: 12 }),
        component('rs', 'RESISTOR', { resistance: 1000 }),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance: 2000 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'rs', 'terminal1'),
        wire('e2', 'rs', 'terminal2', 'r1', 'terminal1'),
        wire('e3', 'rs', 'terminal2', 'r2', 'terminal1'),
        wire('e4', 'r1', 'terminal2', 'battery', 'negative'),
        wire('e5', 'r2', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.pinVoltages['rs:terminal2']).toBeCloseTo(4.8, 6);
    expect(solution.pinVoltages['r1:terminal1']).toBeCloseTo(4.8, 6);
    expect(solution.pinVoltages['r2:terminal1']).toBeCloseTo(4.8, 6);
    expect(solution.components.rs.current).toBeCloseTo(0.0072, 6);
    expect(solution.components.r1.current).toBeCloseTo(0.0048, 6);
    expect(solution.components.r2.current).toBeCloseTo(0.0024, 6);
    expect(solution.components.battery.current).toBeCloseTo(-0.0072, 6);
  });

  it('cumple el balance de potencia', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance: 2000 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'r2', 'terminal1'),
        wire('e3', 'r2', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.checks.powerBalance.passed).toBe(true);
    expect(solution.checks.powerBalance.suppliedPower).toBeCloseTo(0.027, 6);
    expect(solution.checks.powerBalance.consumedPower).toBeCloseTo(0.027, 6);
    expect(solution.checks.powerBalance.residual).toBeLessThan(
      solution.checks.powerBalance.tolerance,
    );
    expect(solution.components.r1.power).toBeCloseTo(0.009, 6);
    expect(solution.components.r2.power).toBeCloseTo(0.018, 6);
  });

  it('verifica las leyes de Kirchhoff en una red con ramas', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY', { voltage: 12 }),
        component('rs', 'RESISTOR', { resistance: 1000 }),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance: 2000 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'rs', 'terminal1'),
        wire('e2', 'rs', 'terminal2', 'r1', 'terminal1'),
        wire('e3', 'rs', 'terminal2', 'r2', 'terminal1'),
        wire('e4', 'r1', 'terminal2', 'battery', 'negative'),
        wire('e5', 'r2', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.kcl.maxResidual).toBeLessThan(solution.checks.kcl.tolerance);
    expect(solution.checks.kvl.passed).toBe(true);
    expect(solution.checks.kvl.maxResidual).toBeLessThan(solution.checks.kvl.tolerance);
    expect(solution.checks.ohm.passed).toBe(true);
    expect(solution.checks.ohm.maxResidual).toBeLessThan(solution.checks.ohm.tolerance);
  });

  it('informa de un error si la fuente está cortocircuitada', () => {
    const solution = solveCircuit({
      nodes: [component('battery', 'BATTERY')],
      edges: [wire('e1', 'battery', 'positive', 'battery', 'negative')],
    });

    expect(solution.success).toBe(false);
    expect(solution.error).toContain('Cortocircuito');
  });
});
