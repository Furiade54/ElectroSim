import { describe, expect, it } from 'vitest';
import type { Edge } from '@xyflow/react';
import { simulateCircuit } from '../src/simulation/analog/dc-simulator';
import type { CircuitNode, CircuitNodeData, ComponentKind, LedColor } from '../src/types';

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

function seriesCircuit(
  options: {
    reverseLed?: boolean;
    withoutResistor?: boolean;
    ledColor?: LedColor;
    batteryVoltage?: number;
  } = {},
) {
  const battery = component(
    'battery',
    'BATTERY',
    options.batteryVoltage ? { voltage: options.batteryVoltage } : {},
  );
  const led = component(
    'led',
    'LED',
    options.ledColor ? { ledColor: options.ledColor } : {},
  );
  const nodes = [battery, led];

  const edges = options.withoutResistor
    ? [
        wire('e1', 'battery', 'positive', 'led', options.reverseLed ? 'cathode' : 'anode'),
        wire('e2', 'led', options.reverseLed ? 'anode' : 'cathode', 'battery', 'negative'),
      ]
    : [];

  if (!options.withoutResistor) {
    nodes.push(component('resistor', 'RESISTOR'));
    edges.push(
      wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
      wire('e2', 'resistor', 'terminal2', 'led', options.reverseLed ? 'cathode' : 'anode'),
      wire('e3', 'led', options.reverseLed ? 'anode' : 'cathode', 'battery', 'negative'),
    );
  }

  return { nodes, edges };
}

describe('dc-simulator', () => {
  it('calcula la corriente del circuito de referencia', () => {
    const result = simulateCircuit(seriesCircuit());

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(0.007, 5);
    expect(result.diagnostics.at(-1)?.message).toBe('LED encendido.');
    expect(result.actuators?.led).toMatchObject({
      kind: 'LED',
      nodeId: 'led',
      on: true,
      voltage: 2,
    });
    expect(result.actuators?.led?.current).toBeCloseTo(0.007, 5);
  });

  it('indica el sentido de la corriente en cada cable', () => {
    const result = simulateCircuit(seriesCircuit());

    expect(result.flow).toEqual({ e1: 'forward', e2: 'forward', e3: 'forward' });
  });

  it('marca como inverso un cable dibujado en sentido contrario a la corriente', () => {
    const circuit = seriesCircuit();
    const edges = circuit.edges.map((edge) =>
      edge.id === 'e2'
        ? {
            ...edge,
            source: 'led',
            sourceHandle: 'anode',
            target: 'resistor',
            targetHandle: 'terminal2',
          }
        : edge,
    );

    const result = simulateCircuit({ nodes: circuit.nodes, edges });

    expect(result.ledOn).toBe(true);
    expect(result.flow.e2).toBe('reverse');
  });

  it('detecta la polaridad invertida del LED', () => {
    const result = simulateCircuit(seriesCircuit({ reverseLed: true }));

    expect(result.ledOn).toBe(false);
    expect(result.current).toBeNull();
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Polaridad invertida')),
    ).toBe(true);
  });

  it('sugiere cómo corregir la polaridad invertida del LED', () => {
    const result = simulateCircuit(seriesCircuit({ reverseLed: true }));
    const diagnostic = result.diagnostics.find((item) =>
      item.message.includes('Polaridad invertida'),
    );

    expect(diagnostic?.message).toContain('intercambia los cables');
    expect(result.fix).toEqual({
      kind: 'invert-led',
      nodeId: 'led',
      label: 'Corregir polaridad',
    });
  });

  it('no marca polaridad invertida con un interruptor entre el positivo y el ánodo', () => {
    // Topología del caso reportado: positivo → interruptor → ánodo → cátodo → R → negativo.
    const nodes = [
      component('battery', 'BATTERY', { voltage: 9 }),
      component('switch', 'SWITCH', { closed: true }),
      component('led', 'LED'),
      component('resistor', 'RESISTOR', { resistance: 470 }),
    ];
    const edges = [
      wire('e1', 'battery', 'positive', 'switch', 'terminal2'),
      wire('e2', 'switch', 'terminal1', 'led', 'anode'),
      wire('e3', 'led', 'cathode', 'resistor', 'terminal1'),
      wire('e4', 'resistor', 'terminal2', 'battery', 'negative'),
    ];

    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo((9 - 2) / 470, 5);
    expect(result.fix).toBeUndefined();
  });

  it('usa el valor de resistencia de cada componente', () => {
    const circuit = seriesCircuit();
    const nodes = circuit.nodes.map((node) =>
      node.id === 'resistor'
        ? { ...node, data: { ...node.data, resistance: 470 } }
        : node,
    );

    const result = simulateCircuit({ nodes, edges: circuit.edges });

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(7 / 470, 5);
  });

  it('advierte cuando la corriente supera el máximo del LED', () => {
    const circuit = seriesCircuit();
    const nodes = circuit.nodes.map((node) =>
      node.id === 'resistor'
        ? { ...node, data: { ...node.data, resistance: 220 } }
        : node,
    );

    const result = simulateCircuit({ nodes, edges: circuit.edges });

    expect(result.ledOn).toBe(false);
    expect(result.current).toBeNull();
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Corriente excesiva')),
    ).toBe(true);
    expect(result.diagnostics.some((diagnostic) => diagnostic.message.includes('350 Ω'))).toBe(
      true,
    );
  });

  it('usa la tensión directa según el color del LED', () => {
    const result = simulateCircuit(seriesCircuit({ ledColor: 'blue' }));

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(0.006, 5);
  });

  it('usa el voltaje configurado en la pila', () => {
    const result = simulateCircuit(seriesCircuit({ batteryVoltage: 12 }));

    expect(result.ledOn).toBe(true);
    expect(result.current).toBeCloseTo(0.01, 5);
  });

  it('avisa cuando el voltaje de la pila no supera la tensión del LED', () => {
    const result = simulateCircuit(seriesCircuit({ batteryVoltage: 1.5 }));

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('no supera')),
    ).toBe(true);
  });

  it('detecta la ausencia de resistencia limitadora', () => {
    const result = simulateCircuit(seriesCircuit({ withoutResistor: true }));

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('resistencia limitadora')),
    ).toBe(true);
  });

  it('detecta un cortocircuito entre los terminales de la pila', () => {
    const nodes = [
      component('battery', 'BATTERY'),
      component('resistor', 'RESISTOR'),
      component('led', 'LED'),
    ];
    const result = simulateCircuit({
      nodes,
      edges: [wire('short', 'battery', 'positive', 'battery', 'negative')],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Cortocircuito')),
    ).toBe(true);
  });

  it('avisa de cortocircuito aunque solo haya una pila', () => {
    const result = simulateCircuit({
      nodes: [component('battery', 'BATTERY')],
      edges: [wire('short', 'battery', 'positive', 'battery', 'negative')],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Cortocircuito')),
    ).toBe(true);
  });

  it('avisa de cortocircuito con un zumbador conectado', () => {
    const result = simulateCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('buzzer', 'BUZZER'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'buzzer', 'terminal1'),
        wire('e2', 'buzzer', 'terminal2', 'battery', 'negative'),
        wire('short', 'battery', 'positive', 'battery', 'negative'),
      ],
    });

    expect(result.buzzerOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Cortocircuito')),
    ).toBe(true);
  });

  it('simula un circuito sin LED con una resistencia como carga', () => {
    const result = simulateCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('resistor', 'RESISTOR', { resistance: 1000 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
        wire('e2', 'resistor', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(result.ledOn).toBe(false);
    expect(result.active).toBe(true);
    expect(result.current).toBeCloseTo(9 / 1000, 6);
    expect(result.flow).toEqual({ e1: 'forward', e2: 'forward' });
    expect(result.actuators).toEqual({});
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Corriente calculada')),
    ).toBe(true);
  });

  it('advierte de sobrecarga en una resistencia sin LED', () => {
    const result = simulateCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('resistor', 'RESISTOR', { resistance: 10 }),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
        wire('e2', 'resistor', 'terminal2', 'battery', 'negative'),
      ],
    });

    expect(result.active).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.message.includes('Sobrecarga en el componente resistivo'),
      ),
    ).toBe(true);
  });

  it('avisa si no hay ninguna carga en el circuito', () => {
    const result = simulateCircuit({
      nodes: [component('battery', 'BATTERY')],
      edges: [],
    });

    expect(result.active).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('ninguna carga')),
    ).toBe(true);
  });

  it('detecta el LED puenteado por un cable', () => {
    const nodes = [
      component('battery', 'BATTERY'),
      component('resistor', 'RESISTOR'),
      component('led', 'LED'),
    ];
    const edges = [
      wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
      wire('e2', 'resistor', 'terminal2', 'battery', 'negative'),
      wire('bridge', 'led', 'anode', 'led', 'cathode'),
    ];

    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('puenteado')),
    ).toBe(true);
  });

  it('detecta el LED sin resistencia al puentear la resistencia', () => {
    const nodes = [
      component('battery', 'BATTERY'),
      component('resistor', 'RESISTOR'),
      component('led', 'LED'),
    ];
    const edges = [
      wire('e1', 'battery', 'positive', 'led', 'anode'),
      wire('e2', 'led', 'cathode', 'battery', 'negative'),
      wire('bridge', 'resistor', 'terminal1', 'resistor', 'terminal2'),
    ];

    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.message.includes('sin resistencia limitadora efectiva'),
      ),
    ).toBe(true);
  });

  it('detecta un circuito abierto', () => {
    const battery = component('battery', 'BATTERY');
    const resistor = component('resistor', 'RESISTOR');
    const led = component('led', 'LED');
    const result = simulateCircuit({
      nodes: [battery, resistor, led],
      edges: [wire('e1', 'battery', 'positive', 'resistor', 'terminal1')],
    });

    expect(result.ledOn).toBe(false);
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('Circuito abierto')),
    ).toBe(true);
  });

  it('exige la presencia de una fuente de alimentación', () => {
    const resistor = component('resistor', 'RESISTOR');
    const led = component('led', 'LED');
    const result = simulateCircuit({ nodes: [resistor, led], edges: [] });

    expect(result.ledOn).toBe(false);
    expect(result.diagnostics[0]?.message).toContain('fuente');
  });

  it('no advierte de daño en un LED directo si la pila no supera su tensión directa', () => {
    const battery = component('battery', 'BATTERY', { voltage: 1.5 });
    const led = component('led', 'LED');
    const result = simulateCircuit({
      nodes: [battery, led],
      edges: [
        wire('e1', 'battery', 'positive', 'led', 'anode'),
        wire('e2', 'led', 'cathode', 'battery', 'negative'),
      ],
    });

    expect(result.ledOn).toBe(false);
    expect(result.diagnostics.some((diagnostic) => diagnostic.message.includes('no supera'))).toBe(
      true,
    );
    expect(
      result.diagnostics.some((diagnostic) => diagnostic.message.includes('dañarse')),
    ).toBe(false);
  });

  it('rechaza circuitos con varios LED', () => {
    const nodes = [
      component('battery', 'BATTERY'),
      component('resistor', 'RESISTOR'),
      component('led1', 'LED'),
      component('led2', 'LED'),
    ];
    const edges = [
      wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
      wire('e2', 'resistor', 'terminal2', 'led1', 'anode'),
      wire('e3', 'led1', 'cathode', 'battery', 'negative'),
      wire('e4', 'battery', 'positive', 'led2', 'anode'),
    ];
    const result = simulateCircuit({ nodes, edges });

    expect(result.ledOn).toBe(false);
    expect(result.diagnostics[0]?.message).toContain('solo admite');
  });

  it('ignora los cables que apuntan a un componente eliminado', () => {
    // Los dos cables compartían el mismo pin de un componente ya eliminado.
    // Si se tienen en cuenta, unirían la resistencia con el LED y cerrarían el circuito.
    const result = simulateCircuit({
      nodes: [
        component('battery', 'BATTERY'),
        component('resistor', 'RESISTOR'),
        component('led', 'LED'),
      ],
      edges: [
        wire('e1', 'battery', 'positive', 'resistor', 'terminal1'),
        wire('e2', 'resistor', 'terminal2', 'ghost', 'terminal1'),
        wire('e3', 'ghost', 'terminal1', 'led', 'anode'),
        wire('e4', 'led', 'cathode', 'battery', 'negative'),
      ],
    });

    expect(result.ledOn).toBe(false);
    expect(result.current).toBeNull();
  });
});
