import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { buildElectricalNodes } from '../src/circuit/model/electrical-nodes';
import {
  buildWireGeometries,
  buildWirePath,
  computeWireDecorations,
  segmentsFromPoints,
  smoothStepPoints,
} from '../src/circuit/wire-routing';
import type { WireGeometry } from '../src/circuit/wire-routing';
import type { CircuitNode } from '../src/types';

function wire(
  edgeId: string,
  points: { x: number; y: number }[],
  electricalRoot: string | null = null,
): WireGeometry {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    edgeId,
    points,
    segments: segmentsFromPoints(points),
    electricalRoot,
    bounds: {
      minX: Math.min(...xs),
      minY: Math.min(...ys),
      maxX: Math.max(...xs),
      maxY: Math.max(...ys),
    },
  };
}

describe('routing de cables (Wire Jump)', () => {
  it('reproduce un trazado ortogonal smoothstep básico', () => {
    const points = smoothStepPoints({
      source: { x: 0, y: 0 },
      sourcePosition: 'right',
      target: { x: 200, y: 100 },
      targetPosition: 'left',
    });
    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
      { x: 200, y: 100 },
    ]);
    expect(segmentsFromPoints(points)).toHaveLength(3);
  });

  it('genera un arco semicircular en un cruce sin conexión eléctrica', () => {
    const horizontal = wire('a', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
    ]);
    const vertical = wire('b', [
      { x: 100, y: 0 },
      { x: 100, y: 200 },
    ]);

    const decorations = computeWireDecorations([horizontal, vertical]);

    // Solo el cable con identificador mayor recibe el arco.
    expect(decorations.hops.get('a')).toBeUndefined();
    expect(decorations.hops.get('b')).toEqual([
      { segmentIndex: 0, point: { x: 100, y: 100 } },
    ]);
    expect(decorations.junctions.size).toBe(0);

    const path = buildWirePath(vertical.points, decorations.hops.get('b'));
    expect(path).toContain('A8 8 0 0 1 100 108');
    expect(path).toContain('L100 92');
    expect(path).not.toContain('L100 100');
  });

  it('dibuja un punto de unión cuando los cables comparten nodo eléctrico', () => {
    const horizontal = wire(
      'a',
      [
        { x: 0, y: 100 },
        { x: 200, y: 100 },
      ],
      'nodo-positivo',
    );
    const vertical = wire(
      'b',
      [
        { x: 100, y: 0 },
        { x: 100, y: 200 },
      ],
      'nodo-positivo',
    );

    const decorations = computeWireDecorations([horizontal, vertical]);

    expect(decorations.hops.size).toBe(0);
    expect(decorations.junctions.get('a')).toEqual([{ x: 100, y: 100 }]);
    expect(decorations.junctions.get('b')).toBeUndefined();
    expect(buildWirePath(vertical.points)).not.toContain('A');
  });

  it('ignora cables paralelos, cercanos o colineales', () => {
    const horizontal = wire('a', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
    ]);
    const parallel = wire('b', [
      { x: 0, y: 104 },
      { x: 200, y: 104 },
    ]);
    const collinear = wire('c', [
      { x: 100, y: 100 },
      { x: 300, y: 100 },
    ]);
    const closeVertical = wire('d', [
      { x: 104, y: 0 },
      { x: 104, y: 90 },
    ]);

    const decorations = computeWireDecorations([
      horizontal,
      parallel,
      collinear,
      closeVertical,
    ]);

    expect(decorations.hops.size).toBe(0);
    expect(decorations.junctions.size).toBe(0);
  });

  it('no genera arcos en extremos compartidos ni uniones en T', () => {
    const horizontal = wire('a', [
      { x: 0, y: 100 },
      { x: 200, y: 100 },
    ]);
    const sharedStart = wire('b', [
      { x: 0, y: 100 },
      { x: 0, y: 200 },
    ]);
    const tJunction = wire('c', [
      { x: 100, y: 100 },
      { x: 100, y: 200 },
    ]);

    // Distintas raíces para asegurar que no es la conectividad lo que lo evita.
    const decorations = computeWireDecorations([horizontal, sharedStart, tJunction]);

    expect(decorations.hops.size).toBe(0);
    expect(decorations.junctions.size).toBe(0);
  });

  it('mantiene las esquinas redondeadas y los arcos en el mismo path', () => {
    const points = smoothStepPoints({
      source: { x: 0, y: 0 },
      sourcePosition: 'right',
      target: { x: 200, y: 100 },
      targetPosition: 'left',
    });
    const hops = [{ segmentIndex: 1, point: { x: 100, y: 50 } }];
    const path = buildWirePath(points, hops);

    expect(path).toContain('Q100 0');
    expect(path).toContain('L100 42');
    expect(path).toContain('A8 8 0 0 1 100 58');
    expect(path).toContain('Q100 100');
  });

  it('traduce la conectividad eléctrica real a raíces por cable', () => {
    const battery = {
      id: 'battery',
      type: 'circuit',
      position: { x: 0, y: 0 },
      data: { kind: 'BATTERY' },
    } as CircuitNode;
    const resistor = {
      id: 'resistor',
      type: 'circuit',
      position: { x: 200, y: 0 },
      data: { kind: 'RESISTOR' },
    } as CircuitNode;
    const led = {
      id: 'led',
      type: 'circuit',
      position: { x: 400, y: 0 },
      data: { kind: 'LED' },
    } as CircuitNode;
    const switchOpen = {
      id: 'switch',
      type: 'circuit',
      position: { x: 0, y: 200 },
      data: { kind: 'SWITCH', closed: false },
    } as CircuitNode;

    const edges: Edge[] = [
      {
        id: 'e1',
        source: 'battery',
        sourceHandle: 'positive',
        target: 'resistor',
        targetHandle: 'terminal1',
      },
      {
        id: 'e2',
        source: 'battery',
        sourceHandle: 'positive',
        target: 'led',
        targetHandle: 'anode',
      },
      {
        id: 'e3',
        source: 'resistor',
        sourceHandle: 'terminal2',
        target: 'led',
        targetHandle: 'cathode',
      },
      {
        id: 'e4',
        source: 'switch',
        sourceHandle: 'terminal1',
        target: 'battery',
        targetHandle: 'negative',
      },
    ];

    const rootOfPin = buildElectricalNodes(edges, [battery, resistor, led, switchOpen]);
    // e1 y e2 comparten el positivo de la batería y e3 une resistor con el LED.
    expect(rootOfPin('battery', 'positive')).toBe(rootOfPin('resistor', 'terminal1'));
    expect(rootOfPin('battery', 'positive')).toBe(rootOfPin('led', 'anode'));
    expect(rootOfPin('resistor', 'terminal2')).toBe(rootOfPin('led', 'cathode'));
    expect(rootOfPin('battery', 'positive')).not.toBe(rootOfPin('led', 'cathode'));
    // El interruptor abierto no une sus terminales.
    expect(rootOfPin('switch', 'terminal1')).toBe(rootOfPin('battery', 'negative'));
    expect(rootOfPin('switch', 'terminal1')).not.toBe(rootOfPin('switch', 'terminal2'));

    const geometry = buildWireGeometries(
      edges,
      {
        get: () => undefined,
      },
      rootOfPin,
    );
    // Sin nodos medidos no hay geometría, pero no debe fallar.
    expect(geometry).toEqual([]);
  });

  it('calcula los extremos de los cables desde los handles medidos', () => {
    const nodes = {
      left: {
        internals: {
          positionAbsolute: { x: 0, y: 0 },
          handleBounds: {
            source: [
              { id: 'positive', x: 0, y: 40, position: 'left', width: 10, height: 10 },
            ],
            target: null,
          },
        },
      },
      right: {
        internals: {
          positionAbsolute: { x: 300, y: 0 },
          handleBounds: {
            source: [
              { id: 'terminal1', x: 0, y: 40, position: 'left', width: 10, height: 10 },
            ],
            target: null,
          },
        },
      },
      bottom: {
        internals: {
          positionAbsolute: { x: 150, y: 200 },
          handleBounds: {
            source: [
              { id: 'collector', x: 50, y: 0, position: 'top', width: 10, height: 10 },
            ],
            target: null,
          },
        },
      },
    };

    const edges: Edge[] = [
      {
        id: 'top-wire',
        source: 'left',
        sourceHandle: 'positive',
        target: 'right',
        targetHandle: 'terminal1',
      },
      {
        id: 'bottom-wire',
        source: 'bottom',
        sourceHandle: 'collector',
        target: 'right',
        targetHandle: 'terminal1',
      },
    ];

    const geometries = buildWireGeometries(
      edges,
      { get: (id) => nodes[id as keyof typeof nodes] },
      (nodeId, pinId) => `${nodeId}:${pinId}`,
    );

    expect(geometries).toHaveLength(2);
    const top = geometries.find((item) => item.edgeId === 'top-wire')!;
    // El pin positivo del nodo izquierdo está en su lateral izquierdo: (0, 45).
    expect(top.points[0]).toEqual({ x: 0, y: 45 });
    expect(top.points[top.points.length - 1]).toEqual({ x: 300, y: 45 });
    expect(top.electricalRoot).toBe('left:positive');

    const bottom = geometries.find((item) => item.edgeId === 'bottom-wire')!;
    // El pin superior del nodo inferior está en (150 + 55, 200).
    expect(bottom.points[0]).toEqual({ x: 205, y: 200 });
  });
});
