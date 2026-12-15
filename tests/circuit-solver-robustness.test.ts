import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import {
  DEFAULT_SOLVER_OPTIONS,
  solveCircuit,
} from '../src/simulation/analog/circuit-solver';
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

function twoResistors(series: { first: number; second: number }) {
  return {
    nodes: [
      component('battery', 'BATTERY'),
      component('r1', 'RESISTOR', { resistance: series.first }),
      component('r2', 'RESISTOR', { resistance: series.second }),
    ],
    edges: [
      wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
      wire('e2', 'r1', 'terminal2', 'r2', 'terminal1'),
      wire('e3', 'r2', 'terminal2', 'battery', 'negative'),
    ],
  };
}

describe('robustez del solucionador', () => {
  it('detecta fuentes ideales en paralelo con la misma tensión como solución redundante', () => {
    const solution = solveCircuit({
      nodes: [
        component('b1', 'BATTERY', { voltage: 9 }),
        component('b2', 'BATTERY', { voltage: 9 }),
        component('r', 'RESISTOR', { resistance: 1000 }),
      ],
      edges: [
        wire('e1', 'b1', 'positive', 'b2', 'positive'),
        wire('e2', 'b1', 'negative', 'b2', 'negative'),
        wire('e3', 'b1', 'positive', 'r', 'terminal1'),
        wire('e4', 'r', 'terminal2', 'b1', 'negative'),
      ],
    });

    expect(solution.success).toBe(false);
    expect(solution.status).toBe('indeterminate');
    expect(solution.error).toBeDefined();
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'singular-matrix', severity: 'error' }),
    );
    expect(solution.matrix?.rank).toBeLessThan(solution.matrix?.unknowns ?? 0);
    expect(solution.components).toEqual({});
    expect(solution.pinVoltages).toEqual({});
  });

  it('detecta fuentes ideales incompatibles en paralelo', () => {
    const solution = solveCircuit({
      nodes: [
        component('b1', 'BATTERY', { voltage: 9 }),
        component('b2', 'POWER_SUPPLY', { voltage: 3 }),
        component('r', 'RESISTOR', { resistance: 1000 }),
      ],
      edges: [
        wire('e1', 'b1', 'positive', 'b2', 'positive'),
        wire('e2', 'b1', 'negative', 'b2', 'negative'),
        wire('e3', 'b1', 'positive', 'r', 'terminal1'),
        wire('e4', 'r', 'terminal2', 'b1', 'negative'),
      ],
    });

    expect(solution.success).toBe(false);
    expect(solution.status).toBe('inconsistent');
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'incompatible-sources', severity: 'error' }),
    );
    expect(solution.matrix?.rank).toBeLessThan(solution.matrix?.unknowns ?? 0);
    expect(solution.components).toEqual({});
    expect(solution.pinVoltages).toEqual({});
  });

  it('informa de ausencia de referencia eléctrica cuando no hay fuente', () => {
    const solution = solveCircuit({
      nodes: [
        component('r', 'RESISTOR'),
        component('led', 'LED'),
      ],
      edges: [wire('e1', 'r', 'terminal2', 'led', 'anode')],
    });

    expect(solution.success).toBe(false);
    expect(solution.status).toBe('no-reference');
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'no-reference', severity: 'error' }),
    );
    expect(solution.components).toEqual({});
  });

  it('identifica nodos flotantes sin referencia en una isla desconectada', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('r1', 'RESISTOR', { resistance: 1000 }),
        component('r2', 'RESISTOR', { resistance: 1000 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r1', 'terminal1'),
        wire('e2', 'r1', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.status).toBe('unique');
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'floating-node',
        severity: 'warning',
        nodeIds: expect.arrayContaining(['r2']),
      }),
    );
    expect(solution.components.r1.current).toBeCloseTo(0.009, 6);
    expect(solution.components.r2).toMatchObject({
      voltage: null,
      current: null,
      power: null,
      conducting: false,
    });
    expect(solution.pinVoltages['r2:terminal1']).toBeNull();
    expect(solution.pinVoltages['r1:terminal1']).toBeCloseTo(9, 6);
    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('detecta un sistema mal condicionado y rechaza la solución', () => {
    const solution = solveCircuit(twoResistors({ first: 1, second: 1e-6 }), {
      maxConditionNumber: 1_000,
    });

    expect(solution.success).toBe(false);
    expect(solution.status).toBe('ill-conditioned');
    expect(solution.error).toContain('mal condicionado');
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'ill-conditioned-matrix', severity: 'error' }),
    );
    expect(solution.matrix?.conditionNumber).toBeGreaterThan(1_000);
    expect(solution.components).toEqual({});
    expect(solution.pinVoltages).toEqual({});
  });

  it('resuelve resistencias con valores extremos cuando el sistema es tratable', () => {
    const solution = solveCircuit(twoResistors({ first: 1, second: 1_000_000 }));
    const expectedCurrent = 9 / 1_000_001;

    expect(solution.success).toBe(true);
    expect(solution.status).toBe('unique');
    expect(solution.matrix?.rank).toBe(solution.matrix?.unknowns);
    expect(solution.matrix?.conditionNumber).not.toBeNull();
    expect(solution.components.r1.current).toBeCloseTo(expectedCurrent, 9);
    expect(solution.components.r2.current).toBeCloseTo(expectedCurrent, 9);
    expect(solution.components.r1.voltage).toBeCloseTo(expectedCurrent * 1, 9);
    expect(solution.components.r2.voltage).toBeCloseTo(expectedCurrent * 1_000_000, 6);
    expect(solution.checks.ohm.passed).toBe(true);
    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.kvl.passed).toBe(true);
    expect(solution.checks.consistency.passed).toBe(true);
    expect(solution.checks.powerBalance.passed).toBe(true);
  });

  it('rechaza valores de resistencia no válidos sin intentar resolver', () => {
    const solution = solveCircuit(twoResistors({ first: 0, second: 1000 }));

    expect(solution.success).toBe(false);
    expect(solution.status).toBe('invalid');
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'invalid-component-value', severity: 'error' }),
    );
  });

  it('rechaza componentes no modelados en lugar de aproximarlos silenciosamente', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('r', 'RESISTOR'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'transistor', 'collector'),
        wire('e2', 'transistor', 'emitter', 'r', 'terminal1'),
        wire('e3', 'r', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(false);
    expect(solution.status).toBe('unsupported');
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'unsupported-component',
        severity: 'error',
        componentIds: ['transistor'],
      }),
    );
    expect(solution.components).toEqual({});
  });

  it('documenta mediante diagnóstico que el capacitor es circuito abierto en DC', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('r', 'RESISTOR', { resistance: 1000 }),
        component('capacitor', 'CAPACITOR'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'r', 'terminal1'),
        wire('e2', 'r', 'terminal2', 'battery', 'negative'),
        wire('e3', 'battery', 'positive', 'capacitor', 'terminal1'),
        wire('e4', 'capacitor', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(true);
    expect(solution.status).toBe('unique');
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({
        code: 'model-limitation',
        severity: 'warning',
        componentIds: ['capacitor'],
      }),
    );
    expect(solution.components.r.current).toBeCloseTo(0.009, 6);
  });

  it('respeta el límite configurable de iteraciones en LEDs', () => {
    const solution = solveCircuit(
      {
        nodes: [
          component('battery', 'BATTERY'),
          component('resistor', 'RESISTOR', { resistance: 1000 }),
          component('led', 'LED'),
        ],
        edges: [
          wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
          wire('e2', 'resistor', 'terminal2', 'led', 'anode'),
          wire('e3', 'led', 'cathode', 'battery', 'negative'),
        ],
      },
      { maxIterations: 1 },
    );

    expect(solution.success).toBe(false);
    expect(solution.status).toBe('non-convergent');
    expect(solution.iterations).toBe(1);
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'led-max-iterations', severity: 'error' }),
    );
    expect(solution.components).toEqual({});
    expect(solution.pinVoltages).toEqual({});
  });

  it('no presenta como válido un LED directo incompatible con la fuente', () => {
    const solution = solveCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('led', 'LED'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'led', 'anode'),
        wire('e2', 'led', 'cathode', 'battery', 'negative'),
      ],
    });

    expect(solution.success).toBe(false);
    expect(solution.status).toBe('inconsistent');
    expect(solution.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'incompatible-sources', severity: 'error' }),
    );
    expect(solution.components).toEqual({});
  });

  it('expone tolerancias configurables con valores por defecto reproducibles', () => {
    expect(DEFAULT_SOLVER_OPTIONS).toMatchObject({
      lawTolerance: 1e-6,
      pivotTolerance: 1e-14,
      consistencyTolerance: 1e-8,
      maxConditionNumber: 1e12,
      maxIterations: 20,
      convergenceTolerance: 1e-9,
    });

    const snapshot = twoResistors({ first: 1000, second: 1000 });
    const first = solveCircuit(snapshot);
    const second = solveCircuit(snapshot);

    expect(first).toEqual(second);
    expect(first.status).toBe('unique');
    expect(first.success).toBe(true);
    expect(first.iterations).toBe(1);

    const tuned = solveCircuit(snapshot, {
      lawTolerance: 1e-4,
      maxIterations: 5,
    });
    expect(tuned.success).toBe(true);
    expect(tuned.checks.ohm.tolerance).toBe(1e-4);
    expect(tuned.checks.kcl.tolerance).toBe(1e-4);
    expect(tuned.checks.kvl.tolerance).toBe(1e-4);
    expect(tuned.checks.consistency.tolerance).toBe(1e-4);
    expect(tuned.checks.powerBalance.tolerance).toBe(1e-4);
  });

  it('verifica la consistencia entre nodos, componentes, ramas y balance de potencia', () => {
    const solution = solveCircuit(twoResistors({ first: 1000, second: 2000 }));

    expect(solution.success).toBe(true);
    expect(solution.checks.consistency.passed).toBe(true);
    expect(solution.checks.consistency.maxResidual).toBeLessThan(
      solution.checks.consistency.tolerance,
    );
    expect(solution.checks.kcl.passed).toBe(true);
    expect(solution.checks.kvl.passed).toBe(true);
    expect(solution.checks.ohm.passed).toBe(true);
    expect(solution.checks.powerBalance.passed).toBe(true);

    // Los signos son coherentes: la fuente suministra (potencia absorbida negativa)
    // y las resistencias consumen (potencia absorbida positiva).
    expect(solution.components.battery.power).toBeCloseTo(-0.027, 6);
    expect(solution.components.r1.power).toBeCloseTo(0.009, 6);
    expect(solution.components.r2.power).toBeCloseTo(0.018, 6);
    expect(solution.checks.powerBalance.suppliedPower).toBeCloseTo(
      solution.checks.powerBalance.consumedPower,
      6,
    );

    const r2Terminal1 = solution.pinVoltages['r2:terminal1'];
    const r2Terminal2 = solution.pinVoltages['r2:terminal2'];
    expect(r2Terminal1).not.toBeNull();
    expect(r2Terminal2).not.toBeNull();
    expect(solution.components.r2.voltage).toBeCloseTo(
      (r2Terminal1 ?? 0) - (r2Terminal2 ?? 0),
      6,
    );
    expect(solution.components.r2.current).toBeCloseTo(
      (solution.components.r2.voltage ?? 0) / 2000,
      6,
    );
  });
});
