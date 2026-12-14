import { describe, expect, it } from 'vitest';
import { formatVoltage, parseVoltage } from '../src/circuit/catalog';

describe('valores de voltaje', () => {
  it('formatea voltios de forma legible', () => {
    expect(formatVoltage(9)).toBe('9 V');
    expect(formatVoltage(4.5)).toBe('4,5 V');
    expect(formatVoltage(12)).toBe('12 V');
  });

  it('interpreta valores con unidades', () => {
    expect(parseVoltage('9')).toBe(9);
    expect(parseVoltage('9V')).toBe(9);
    expect(parseVoltage('4,5')).toBe(4.5);
    expect(parseVoltage('12 V')).toBe(12);
  });

  it('rechaza valores no válidos', () => {
    expect(parseVoltage('')).toBeNull();
    expect(parseVoltage('abc')).toBeNull();
    expect(parseVoltage('0')).toBeNull();
    expect(parseVoltage('-9')).toBeNull();
  });
});
