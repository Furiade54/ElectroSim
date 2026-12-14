import { describe, expect, it } from 'vitest';
import { formatResistance, parseResistance } from '../src/circuit/catalog';

describe('valores de resistencia', () => {
  it('formatea ohmios de forma legible', () => {
    expect(formatResistance(1000)).toBe('1 kΩ');
    expect(formatResistance(2200)).toBe('2,2 kΩ');
    expect(formatResistance(470)).toBe('470 Ω');
    expect(formatResistance(1_000_000)).toBe('1 MΩ');
  });

  it('interpreta valores con unidades', () => {
    expect(parseResistance('1000')).toBe(1000);
    expect(parseResistance('1k')).toBe(1000);
    expect(parseResistance('1 kΩ')).toBe(1000);
    expect(parseResistance('4,7k')).toBe(4700);
    expect(parseResistance('220Ω')).toBe(220);
    expect(parseResistance('1M')).toBe(1_000_000);
  });

  it('rechaza valores no válidos', () => {
    expect(parseResistance('')).toBeNull();
    expect(parseResistance('abc')).toBeNull();
    expect(parseResistance('0')).toBeNull();
    expect(parseResistance('-5')).toBeNull();
  });
});
