import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import {
  createEdgeId,
  normalizeEdgeIds,
} from '../src/circuit/connections/edge-id';

function edge(id: string, source: string, sourceHandle: string, target: string, targetHandle: string): Edge {
  return { id, source, sourceHandle, target, targetHandle };
}

describe('identificadores de cables', () => {
  it('genera un ID descriptivo a partir de los terminales reales', () => {
    expect(
      createEdgeId({
        source: 'battery',
        sourceHandle: 'positive',
        target: 'led',
        targetHandle: 'anode',
      }),
    ).toBe('xy-edge__battery:positive-led:anode');
  });

  it('normaliza sin mutar el arreglo ni cambiar el orden de los cables', () => {
    const input = [
      edge('viejo-1', 'led', 'cathode', 'battery', 'negative'),
      edge('viejo-2', 'battery', 'positive', 'resistor', 'terminal1'),
      edge('viejo-3', 'resistor', 'terminal2', 'led', 'anode'),
    ];
    const snapshot = structuredClone(input);

    const normalized = normalizeEdgeIds(input);

    expect(input).toEqual(snapshot);
    expect(normalized.map((item) => item.id)).toEqual([
      'xy-edge__led:cathode-battery:negative',
      'xy-edge__battery:positive-resistor:terminal1',
      'xy-edge__resistor:terminal2-led:anode',
    ]);
    expect(normalized.map((item) => item.source)).toEqual(input.map((item) => item.source));
  });

  it('es determinista e idempotente al repetir la importación', () => {
    const input = [
      edge('x', 'a', 'terminal1', 'b', 'terminal1'),
      edge('y', 'a', 'terminal1', 'b', 'terminal1'),
      edge('z', 'b', 'terminal2', 'a', 'terminal2'),
    ];

    const first = normalizeEdgeIds(input).map((item) => item.id);
    const second = normalizeEdgeIds(input).map((item) => item.id);

    expect(second).toEqual(first);
    expect(first).toEqual([
      'xy-edge__a:terminal1-b:terminal1',
      'xy-edge__a:terminal1-b:terminal1~2',
      'xy-edge__b:terminal2-a:terminal2',
    ]);

    const normalizedEdges = normalizeEdgeIds(input);
    const twice = normalizeEdgeIds(normalizedEdges);
    expect(twice.map((item) => item.id)).toEqual(first);
  });
});
