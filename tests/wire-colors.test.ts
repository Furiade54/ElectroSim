import { describe, expect, it } from 'vitest';
import { findWireColor, WIRE_COLORS } from '../src/circuit/wires';

describe('colores de cable', () => {
  it('ofrece seis colores disponibles', () => {
    expect(WIRE_COLORS.map((option) => option.id)).toEqual([
      'slate',
      'red',
      'amber',
      'green',
      'blue',
      'violet',
    ]);
  });

  it('usa el gris como color por defecto', () => {
    expect(findWireColor(undefined).id).toBe('slate');
  });

  it('resuelve el color seleccionado', () => {
    expect(findWireColor('blue').color).toBe('#3b82f6');
    expect(findWireColor('desconocido').id).toBe('slate');
  });
});
