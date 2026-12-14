import { describe, expect, it } from 'vitest';
import { describePin } from '../src/circuit/catalog';
import type { CircuitNode, ComponentKind } from '../src/types';

function component(id: string, kind: ComponentKind): CircuitNode {
  return { id, type: 'circuit', position: { x: 0, y: 0 }, data: { kind } };
}

describe('descripción de conexiones', () => {
  it('describe los terminales de cada componente', () => {
    expect(describePin(component('battery', 'BATTERY'), 'positive')).toBe('Batería · Positivo');
    expect(describePin(component('battery', 'BATTERY'), 'negative')).toBe('Batería · Negativo');
    expect(describePin(component('resistor', 'RESISTOR'), 'terminal1')).toBe(
      'Resistencia · Terminal 1',
    );
    expect(describePin(component('led', 'LED'), 'cathode')).toBe('LED · Cátodo');
  });

  it('tolera pines desconocidos o ausentes', () => {
    expect(describePin(component('led', 'LED'), 'otro')).toBe('LED · otro');
    expect(describePin(component('led', 'LED'), null)).toBe('LED');
  });
});
