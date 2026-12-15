import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { analyzeElectricalCircuit } from '../src/simulation/analog/electrical-analysis';
import {
  buildSimulationDiagnostics,
  collectUnifiedDiagnostics,
} from '../src/simulation/diagnostics';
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

function seriesCircuit(extraNodes: CircuitNode[] = []) {
  return {
    nodes: [
      component('battery', 'BATTERY'),
      component('resistor', 'RESISTOR'),
      component('led', 'LED'),
      ...extraNodes,
    ],
    edges: [
      wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
      wire('e2', 'resistor', 'terminal2', 'led', 'anode'),
      wire('e3', 'led', 'cathode', 'battery', 'negative'),
    ],
  };
}

describe('coherencia de diagnósticos entre motores', () => {
  it('un circuito válido solo tiene diagnósticos del motor de simulación', () => {
    const analysis = analyzeElectricalCircuit(seriesCircuit());
    const unified = collectUnifiedDiagnostics(analysis);

    expect(analysis.topology.valid).toBe(true);
    expect(analysis.topology.issues).toEqual([]);
    expect(analysis.solution.success).toBe(true);
    expect(analysis.solution.status).toBe('unique');
    expect(unified.every((diagnostic) => diagnostic.origin === 'simulation')).toBe(true);
    expect(buildSimulationDiagnostics(analysis)).toEqual(analysis.diagnostics);
    expect(unified.at(-1)?.message).toBe('LED encendido.');
  });

  it('un componente desconectado produce advertencias coherentes, no errores', () => {
    const analysis = analyzeElectricalCircuit(
      seriesCircuit([component('spare', 'RESISTOR')]),
    );
    const unified = collectUnifiedDiagnostics(analysis);

    expect(analysis.active).toBe(true);
    expect(analysis.ledOn).toBe(true);
    expect(analysis.topology.valid).toBe(true);
    expect(analysis.topology.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'floating-terminal', severity: 'warning' }),
      ]),
    );
    expect(analysis.solution.success).toBe(true);
    expect(analysis.solution.status).toBe('unique');
    expect(analysis.solution.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'floating-node', severity: 'warning' }),
    );

    const supplementary = unified.filter((diagnostic) => diagnostic.origin !== 'simulation');
    expect(supplementary.length).toBeGreaterThan(0);
    expect(supplementary.every((diagnostic) => diagnostic.level === 'warning')).toBe(true);
    expect(supplementary.some((diagnostic) => diagnostic.origin === 'topology')).toBe(true);
    expect(supplementary.some((diagnostic) => diagnostic.origin === 'solver')).toBe(true);
    expect(unified.some((diagnostic) => diagnostic.level === 'error')).toBe(false);
    expect(unified.at(-1)?.message).toBe('LED encendido.');
  });

  it('una fuente incompatible invalida la solución matemática y se muestra como error', () => {
    const analysis = analyzeElectricalCircuit({
      nodes: [
        component('b1', 'BATTERY', { voltage: 9 }),
        component('b2', 'POWER_SUPPLY', { voltage: 3 }),
        component('r', 'RESISTOR'),
      ],
      edges: [
        wire('e1', 'b1', 'positive', 'b2', 'positive'),
        wire('e2', 'b1', 'negative', 'b2', 'negative'),
        wire('e3', 'b1', 'positive', 'r', 'terminal1'),
        wire('e4', 'r', 'terminal2', 'b1', 'negative'),
      ],
    });
    const unified = collectUnifiedDiagnostics(analysis);

    expect(analysis.active).toBe(false);
    expect(analysis.solution.success).toBe(false);
    expect(analysis.solution.status).toBe('inconsistent');
    expect(unified).toContainEqual(
      expect.objectContaining({
        origin: 'solver',
        level: 'error',
        message: expect.stringContaining('incompatible'),
      }),
    );
  });

  it('un componente no soportado se identifica sin contradecir una simulación activa', () => {
    const analysis = analyzeElectricalCircuit({
      nodes: [
        component('source', 'BATTERY'),
        component('transistor', 'NPN_TRANSISTOR'),
        component('led', 'LED'),
        component('rb', 'RESISTOR', { resistance: 10_000 }),
        component('rc', 'RESISTOR', { resistance: 470 }),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'rc', 'terminal1'),
        wire('e2', 'rc', 'terminal2', 'led', 'anode'),
        wire('e3', 'led', 'cathode', 'transistor', 'collector'),
        wire('e4', 'transistor', 'emitter', 'source', 'negative'),
        wire('e5', 'source', 'positive', 'rb', 'terminal1'),
        wire('e6', 'rb', 'terminal2', 'transistor', 'base'),
      ],
    });
    const unified = collectUnifiedDiagnostics(analysis);

    expect(analysis.active).toBe(true);
    expect(analysis.ledOn).toBe(true);
    expect(analysis.solution.status).toBe('unsupported');
    const solverDiagnostics = unified.filter((diagnostic) => diagnostic.origin === 'solver');
    expect(solverDiagnostics.length).toBeGreaterThan(0);
    expect(solverDiagnostics.every((diagnostic) => diagnostic.level === 'warning')).toBe(true);
    expect(
      solverDiagnostics.some((diagnostic) => diagnostic.message.includes('transistor')),
    ).toBe(true);
  });

  it('degrada a advertencia un conflicto del modelo nodal si el motor clásico sigue activo', () => {
    const analysis = analyzeElectricalCircuit({
      nodes: [
        component('source', 'POWER_SUPPLY', {
          voltage: 5,
          maxCurrent: 0.01,
        }),
        component('led', 'LED'),
      ],
      edges: [
        wire('e1', 'source', 'positive', 'led', 'anode'),
        wire('e2', 'led', 'cathode', 'source', 'negative'),
      ],
    });
    const unified = collectUnifiedDiagnostics(analysis);

    expect(analysis.active).toBe(true);
    expect(analysis.solution.success).toBe(false);
    expect(analysis.solution.status).toBe('inconsistent');
    const solverDiagnostics = unified.filter((diagnostic) => diagnostic.origin === 'solver');
    expect(solverDiagnostics.length).toBeGreaterThan(0);
    expect(solverDiagnostics.every((diagnostic) => diagnostic.level === 'warning')).toBe(true);
    expect(unified.some((diagnostic) => diagnostic.origin === 'solver' && diagnostic.level === 'error')).toBe(
      false,
    );
  });

  it('un interruptor abierto no duplica un error estructural contradictorio', () => {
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
    const unified = collectUnifiedDiagnostics(analysis);

    expect(analysis.active).toBe(true);
    expect(unified.some((diagnostic) => diagnostic.level === 'error')).toBe(false);
    expect(unified.some((diagnostic) => diagnostic.message.includes('interruptor abierto'))).toBe(
      true,
    );
    expect(
      unified.some(
        (diagnostic) => diagnostic.origin === 'topology' && diagnostic.code === 'topology:open-circuit',
      ),
    ).toBe(false);
  });

  it('evita duplicar el diagnóstico de ausencia de fuente en un lienzo vacío', () => {
    const analysis = analyzeElectricalCircuit({ nodes: [], edges: [] });
    const unified = collectUnifiedDiagnostics(analysis);

    expect(unified).toHaveLength(1);
    expect(unified[0]).toMatchObject({
      origin: 'simulation',
      level: 'error',
      message: expect.stringContaining('fuente'),
    });
  });

  it('evita duplicar el diagnóstico de cortocircuito directo', () => {
    const analysis = analyzeElectricalCircuit({
      nodes: [component('battery', 'BATTERY')],
      edges: [wire('e1', 'battery', 'positive', 'battery', 'negative')],
    });
    const unified = collectUnifiedDiagnostics(analysis);

    expect(unified.filter((diagnostic) => /cortocircuito/i.test(diagnostic.message))).toHaveLength(1);
    expect(unified.every((diagnostic) => diagnostic.origin === 'simulation')).toBe(true);
  });
});
