import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { formatCurrentLimit, formatPower, parseCurrent } from '../src/circuit/catalog';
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

function supplyCircuit(voltage = 12, maxCurrent = 1) {
  return {
    nodes: [
      component('source', 'POWER_SUPPLY', { voltage, maxCurrent }),
      component('resistor', 'RESISTOR'),
      component('led', 'LED'),
    ],
    edges: [
      wire('e1', 'source', 'positive', 'resistor', 'terminal1'),
      wire('e2', 'resistor', 'terminal2', 'led', 'anode'),
      wire('e3', 'led', 'cathode', 'source', 'negative'),
    ],
  };
}

function directSupplyCircuit(voltage: number, maxCurrent: number) {
  return {
    nodes: [
      component('source', 'POWER_SUPPLY', { voltage, maxCurrent }),
      component('led', 'LED'),
    ],
    edges: [
      wire('e1', 'source', 'positive', 'led', 'anode'),
      wire('e2', 'led', 'cathode', 'source', 'negative'),
    ],
  };
}

describe('fuente de poder', () => {
  it('alimenta el circuito con el voltaje configurado', () => {
    const result = simulateCircuit(supplyCircuit(12, 1));

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(0.01, 5);
    expect(result.flow).toEqual({ e1: 'forward', e2: 'forward', e3: 'forward' });
  });

  it('limita la corriente al máximo configurado', () => {
    const result = simulateCircuit(supplyCircuit(12, 0.005));

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(0.005, 6);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('límite')),
    ).toBe(true);
    expect(result.diagnostics.at(-1)?.message).toBe('LED encendido.');
  });

  it('no limita la corriente cuando la demanda está por debajo', () => {
    const result = simulateCircuit(supplyCircuit(12, 1));

    expect(result.current).toBeCloseTo(0.01, 5);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('limitada')),
    ).toBe(false);
  });

  it('rechaza circuitos con más de una fuente', () => {
    const circuit = supplyCircuit();
    const nodes = [...circuit.nodes, component('battery', 'BATTERY')];
    const edges = [
      ...circuit.edges,
      wire('e4', 'battery', 'positive', 'source', 'positive'),
    ];
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(false);
    expect(result.diagnostics[0]?.message).toContain('solo admite');
  });

  it('advierte de la potencia excesiva en la resistencia', () => {
    const result = simulateCircuit(supplyCircuit(21.5, 1));

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Sobrecarga')),
    ).toBe(true);
    expect(result.diagnostics.some((diagnostic) => diagnostic.message.includes('mW'))).toBe(true);
  });

  it('no advierte de potencia en un circuito con corriente segura', () => {
    const result = simulateCircuit(supplyCircuit(12, 1));

    expect(result.ledOn).toBe(true);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Sobrecarga')),
    ).toBe(false);
  });

  it('permite el LED directo si la fuente limita la corriente por debajo del máximo', () => {
    const result = simulateCircuit(directSupplyCircuit(5, 0.01));

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(0.01, 6);
    expect(result.flow).toEqual({ e1: 'forward', e2: 'forward' });
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('limita la corriente')),
    ).toBe(true);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Corriente excesiva')),
    ).toBe(false);
  });

  it('advierte del LED directo si el límite de la fuente supera el máximo del LED', () => {
    const result = simulateCircuit(directSupplyCircuit(5, 0.1));

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Corriente excesiva')),
    ).toBe(true);
  });

  it('no advierte de daño si el LED directo no recibe tensión suficiente', () => {
    const result = simulateCircuit(directSupplyCircuit(1.5, 0.01));

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('no supera')),
    ).toBe(true);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('dañarse')),
    ).toBe(false);
  });
});

describe('valores de corriente', () => {
  it('formatea amperios de forma legible', () => {
    expect(formatCurrentLimit(1)).toBe('1 A');
    expect(formatCurrentLimit(0.5)).toBe('500 mA');
    expect(formatCurrentLimit(0.02)).toBe('20 mA');
  });

  it('formatea vatios de forma legible', () => {
    expect(formatPower(0.25)).toBe('250 mW');
    expect(formatPower(0.4)).toBe('400 mW');
    expect(formatPower(1.5)).toBe('1,5 W');
  });

  it('interpreta corrientes con unidades', () => {
    expect(parseCurrent('500mA')).toBeCloseTo(0.5, 6);
    expect(parseCurrent('1,5A')).toBeCloseTo(1.5, 6);
    expect(parseCurrent('2')).toBe(2);
  });

  it('rechaza corrientes no válidas', () => {
    expect(parseCurrent('')).toBeNull();
    expect(parseCurrent('abc')).toBeNull();
    expect(parseCurrent('0')).toBeNull();
    expect(parseCurrent('-1')).toBeNull();
  });
});
