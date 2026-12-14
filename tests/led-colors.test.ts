import { describe, expect, it } from 'vitest';
import { findLedColor, LED_COLORS } from '../src/circuit/catalog';

describe('colores de LED', () => {
  it('ofrece cinco colores disponibles', () => {
    expect(LED_COLORS).toHaveLength(5);
    expect(LED_COLORS.map((option) => option.id)).toEqual([
      'red',
      'green',
      'amber',
      'blue',
      'white',
    ]);
  });

  it('usa el rojo como color por defecto', () => {
    const color = findLedColor(undefined);

    expect(color.id).toBe('red');
    expect(color.forwardVoltage).toBe(2);
  });

  it('devuelve la tensión directa del color elegido', () => {
    expect(findLedColor('blue').forwardVoltage).toBe(3);
    expect(findLedColor('white').forwardVoltage).toBe(3.2);
  });
});
