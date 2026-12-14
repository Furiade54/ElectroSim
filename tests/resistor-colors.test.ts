import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TOLERANCE,
  findTolerance,
  getResistorBands,
  RESISTOR_TOLERANCES,
} from '../src/circuit/resistor-colors';

function bandNames(resistance: number, tolerance?: number) {
  return getResistorBands(resistance, tolerance).map((band) => band.name);
}

describe('bandas de color de la resistencia', () => {
  it('calcula las bandas de 1 kΩ con tolerancia ±5 %', () => {
    expect(bandNames(1000)).toEqual(['marrón', 'negro', 'rojo', 'dorado']);
  });

  it('calcula las bandas de 470 Ω', () => {
    expect(bandNames(470, 5)).toEqual(['amarillo', 'violeta', 'marrón', 'dorado']);
  });

  it('cambia la banda de tolerancia según el valor elegido', () => {
    expect(bandNames(2200, 1)).toEqual(['rojo', 'rojo', 'rojo', 'marrón']);
    expect(bandNames(2200, 10)).toEqual(['rojo', 'rojo', 'rojo', 'plateado']);
  });

  it('redondea a dos cifras significativas', () => {
    expect(bandNames(47, 10)).toEqual(['amarillo', 'violeta', 'negro', 'plateado']);
    expect(bandNames(150, 2)).toEqual(['marrón', 'verde', 'marrón', 'rojo']);
  });

  it('devuelve una lista vacía para valores no válidos', () => {
    expect(getResistorBands(0)).toEqual([]);
    expect(getResistorBands(-100)).toEqual([]);
    expect(getResistorBands(Number.NaN)).toEqual([]);
  });
});

describe('tolerancias de resistencia', () => {
  it('encuentra la tolerancia configurada', () => {
    expect(findTolerance(1).label).toBe('±1 %');
    expect(findTolerance(2).label).toBe('±2 %');
    expect(findTolerance(10).label).toBe('±10 %');
  });

  it('usa ±5 % por defecto cuando el valor no es válido', () => {
    expect(findTolerance(undefined).value).toBe(DEFAULT_TOLERANCE);
    expect(findTolerance(3).value).toBe(DEFAULT_TOLERANCE);
  });

  it('ofrece cuatro tolerancias con su color de banda', () => {
    expect(RESISTOR_TOLERANCES).toHaveLength(4);
    for (const option of RESISTOR_TOLERANCES) {
      expect(option.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(option.bandName.length).toBeGreaterThan(0);
    }
  });
});
