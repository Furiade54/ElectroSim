import { describe, expect, it } from 'vitest';
import { validateTopology } from '../src/circuit/validation/topology';
import type {
  TopologyEdge,
  TopologyNode,
  TopologySnapshot,
} from '../src/circuit/validation/topology';
import { buildElectricalNodes } from '../src/circuit/model/electrical-nodes';

function node(
  id: string,
  kind: TopologyNode['data']['kind'],
  data: Partial<TopologyNode['data']> = {},
): TopologyNode {
  return { id, data: { kind, ...data } };
}

function wire(
  id: string,
  source: string,
  sourceHandle: string,
  target: string,
  targetHandle: string,
): TopologyEdge {
  return { id, source, sourceHandle, target, targetHandle };
}

function seriesCircuit(overrides: Partial<TopologySnapshot> = {}): TopologySnapshot {
  const nodes = [
    node('battery', 'BATTERY'),
    node('resistor', 'RESISTOR'),
    node('led', 'LED'),
  ];
  const edges = [
    wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
    wire('e2', 'resistor', 'terminal2', 'led', 'anode'),
    wire('e3', 'led', 'cathode', 'battery', 'negative'),
  ];
  return { nodes, edges, ...overrides };
}

function issueCodes(snapshot: TopologySnapshot) {
  return validateTopology(snapshot).issues.map((issue) => issue.code);
}

describe('validación de topología eléctrica', () => {
  it('valida un circuito serie completo sin conocer datos visuales', () => {
    const snapshot: TopologySnapshot = {
      nodes: [
        { id: 'battery', data: { kind: 'BATTERY' } },
        { id: 'resistor', data: { kind: 'RESISTOR' } },
        { id: 'led', data: { kind: 'LED' } },
      ],
      // Los cables ni siquiera necesitan identificador para la conectividad.
      edges: [
        { source: 'battery', sourceHandle: 'positive', target: 'resistor', targetHandle: 'terminal1' },
        { source: 'resistor', sourceHandle: 'terminal2', target: 'led', targetHandle: 'anode' },
        { source: 'led', sourceHandle: 'cathode', target: 'battery', targetHandle: 'negative' },
      ],
    };

    const result = validateTopology(snapshot);

    expect(result.valid).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('detecta conexiones incorrectas: componente o terminal inexistente', () => {
    const missingNode = seriesCircuit({
      edges: [
        wire('e1', 'battery', 'positive', 'fantasma', 'terminal1'),
        ...seriesCircuit().edges.slice(1),
      ],
    });
    expect(validateTopology(missingNode).issues).toContainEqual(
      expect.objectContaining({
        code: 'invalid-edge',
        severity: 'error',
        edgeIds: ['e1'],
      }),
    );

    const missingHandle = seriesCircuit({
      edges: [
        { source: 'battery', target: 'resistor' },
        ...seriesCircuit().edges.slice(1),
      ],
    });
    expect(issueCodes(missingHandle)).toContain('invalid-edge');

    const wrongTerminal = seriesCircuit({
      edges: [
        wire('e1', 'battery', 'positive', 'resistor', 'anode'),
        ...seriesCircuit().edges.slice(1),
      ],
    });
    const wrongResult = validateTopology(wrongTerminal);
    expect(wrongResult.valid).toBe(false);
    expect(wrongResult.issues).toContainEqual(
      expect.objectContaining({
        code: 'invalid-edge',
        message: expect.stringContaining('«anode»'),
      }),
    );
  });

  it('detecta conexiones duplicadas sin duplicar la conectividad', () => {
    const base = seriesCircuit();
    const result = validateTopology({
      ...base,
      edges: [
        ...base.edges,
        wire('e1-bis', 'battery', 'positive', 'resistor', 'terminal1'),
        wire('e1-rev', 'resistor', 'terminal1', 'battery', 'positive'),
      ],
    });

    expect(result.valid).toBe(true);
    expect(result.issues.filter((issue) => issue.code === 'duplicate-edge')).toHaveLength(2);
  });

  it('detecta terminales flotantes', () => {
    const result = validateTopology({
      nodes: [node('battery', 'BATTERY'), node('resistor', 'RESISTOR')],
      edges: [wire('e1', 'battery', 'positive', 'resistor', 'terminal1')],
    });

    const floating = result.issues.filter((issue) => issue.code === 'floating-terminal');
    expect(floating).toHaveLength(2);
    expect(floating).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ nodeIds: ['battery'], pinIds: ['negative'] }),
        expect.objectContaining({ nodeIds: ['resistor'], pinIds: ['terminal2'] }),
      ]),
    );
    expect(result.valid).toBe(false);
  });

  it('detecta la ausencia de fuente de alimentación', () => {
    const result = validateTopology({
      nodes: [node('resistor', 'RESISTOR'), node('led', 'LED')],
      edges: [wire('e1', 'resistor', 'terminal2', 'led', 'anode')],
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: 'missing-source', severity: 'error' }),
    );
  });

  it('detecta cortocircuitos directos entre los terminales de la fuente', () => {
    const result = validateTopology({
      nodes: [node('battery', 'BATTERY')],
      edges: [wire('e1', 'battery', 'positive', 'battery', 'negative')],
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: 'short-circuit', severity: 'error' }),
    );
    expect(result.issues.some((issue) => issue.code === 'open-circuit')).toBe(false);
  });

  it('detecta circuitos abiertos por falta de conexión', () => {
    const result = validateTopology({
      nodes: [node('battery', 'BATTERY'), node('resistor', 'RESISTOR')],
      edges: [wire('e1', 'battery', 'positive', 'resistor', 'terminal1')],
    });

    expect(result.issues).toContainEqual(
      expect.objectContaining({ code: 'open-circuit', severity: 'error' }),
    );
  });

  it('detecta un circuito abierto por interruptor abierto y lo considera cerrado al cerrarlo', () => {
    const open = validateTopology({
      nodes: [
        node('battery', 'BATTERY'),
        node('switch', 'SWITCH', { closed: false }),
        node('resistor', 'RESISTOR'),
        node('led', 'LED'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'switch', 'terminal1'),
        wire('e2', 'switch', 'terminal2', 'resistor', 'terminal1'),
        wire('e3', 'resistor', 'terminal2', 'led', 'anode'),
        wire('e4', 'led', 'cathode', 'battery', 'negative'),
      ],
    });
    expect(open.valid).toBe(false);
    expect(open.issues).toContainEqual(
      expect.objectContaining({
        code: 'open-circuit',
        message: expect.stringContaining('interruptor'),
      }),
    );

    const closed = validateTopology({
      nodes: [
        node('battery', 'BATTERY'),
        node('switch', 'SWITCH', { closed: true }),
        node('resistor', 'RESISTOR'),
        node('led', 'LED'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'switch', 'terminal1'),
        wire('e2', 'switch', 'terminal2', 'resistor', 'terminal1'),
        wire('e3', 'resistor', 'terminal2', 'led', 'anode'),
        wire('e4', 'led', 'cathode', 'battery', 'negative'),
      ],
    });
    expect(closed.valid).toBe(true);
    expect(closed.issues).toEqual([]);
  });

  it('considera conductores transistor, potenciómetro, zumbador y capacitor en la topología', () => {
    const withTransistor = validateTopology({
      nodes: [
        node('battery', 'BATTERY'),
        node('resistor', 'RESISTOR'),
        node('transistor', 'NPN_TRANSISTOR'),
        node('led', 'LED'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
        wire('e2', 'resistor', 'terminal2', 'led', 'anode'),
        wire('e3', 'led', 'cathode', 'transistor', 'collector'),
        wire('e4', 'transistor', 'emitter', 'battery', 'negative'),
      ],
    });
    expect(withTransistor.valid).toBe(true);

    const withPotentiometer = validateTopology({
      nodes: [node('battery', 'BATTERY'), node('pot', 'POTENTIOMETER')],
      edges: [
        wire('e1', 'battery', 'positive', 'pot', 'terminal1'),
        wire('e2', 'pot', 'wiper', 'battery', 'negative'),
      ],
    });
    // El terminal 2 queda flotante (aviso), pero el camino es conductor.
    expect(withPotentiometer.valid).toBe(true);
    expect(issueCodes({
      nodes: [node('battery', 'BATTERY'), node('pot', 'POTENTIOMETER')],
      edges: [
        wire('e1', 'battery', 'positive', 'pot', 'terminal1'),
        wire('e2', 'pot', 'wiper', 'battery', 'negative'),
      ],
    })).toEqual(['floating-terminal']);

    const withBuzzer = validateTopology({
      nodes: [node('battery', 'BATTERY'), node('buzzer', 'BUZZER')],
      edges: [
        wire('e1', 'battery', 'positive', 'buzzer', 'terminal1'),
        wire('e2', 'buzzer', 'terminal2', 'battery', 'negative'),
      ],
    });
    expect(withBuzzer.valid).toBe(true);

    const withCapacitor = validateTopology({
      nodes: [node('battery', 'BATTERY'), node('capacitor', 'CAPACITOR')],
      edges: [
        wire('e1', 'battery', 'positive', 'capacitor', 'terminal1'),
        wire('e2', 'capacitor', 'terminal2', 'battery', 'negative'),
      ],
    });
    expect(withCapacitor.valid).toBe(true);
  });

  it('devuelve un resultado válido para un lienzo vacío', () => {
    expect(validateTopology({ nodes: [], edges: [] })).toEqual({ valid: true, issues: [] });
  });
});

describe('conectividad independiente del ID de cable', () => {
  it('produce los mismos nodos eléctricos aunque cambien los IDs o falten', () => {
    const nodes = [node('battery', 'BATTERY'), node('resistor', 'RESISTOR'), node('led', 'LED')];
    const pins = [
      ['battery', 'positive'],
      ['resistor', 'terminal1'],
      ['resistor', 'terminal2'],
      ['led', 'anode'],
      ['led', 'cathode'],
      ['battery', 'negative'],
    ] as const;

    const withIds = buildElectricalNodes(
      [
        wire('id-a', 'battery', 'positive', 'resistor', 'terminal1'),
        wire('id-b', 'resistor', 'terminal2', 'led', 'anode'),
        wire('id-c', 'led', 'cathode', 'battery', 'negative'),
      ],
      nodes,
    );
    const withoutIds = buildElectricalNodes(
      [
        { source: 'battery', sourceHandle: 'positive', target: 'resistor', targetHandle: 'terminal1' },
        { source: 'resistor', sourceHandle: 'terminal2', target: 'led', targetHandle: 'anode' },
        { source: 'led', sourceHandle: 'cathode', target: 'battery', targetHandle: 'negative' },
      ],
      nodes,
    );
    const renamed = buildElectricalNodes(
      [
        wire('otro-1', 'battery', 'positive', 'resistor', 'terminal1'),
        wire('otro-2', 'resistor', 'terminal2', 'led', 'anode'),
        wire('otro-3', 'led', 'cathode', 'battery', 'negative'),
      ],
      nodes,
    );

    const rootsOf = (rootOfPin: (nodeId: string, pinId: string) => string) =>
      pins.map(([nodeId, pinId]) => rootOfPin(nodeId, pinId));

    expect(rootsOf(withoutIds)).toEqual(rootsOf(withIds));
    expect(rootsOf(renamed)).toEqual(rootsOf(withIds));
  });
});
