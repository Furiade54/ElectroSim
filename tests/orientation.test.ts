import { describe, expect, it } from 'vitest';
import { COMPONENT_BY_KIND, resolvePinSide } from '../src/circuit/catalog';

const battery = COMPONENT_BY_KIND.BATTERY_9V;
const negative = battery.pins.find((pin) => pin.id === 'negative')!;
const positive = battery.pins.find((pin) => pin.id === 'positive')!;

describe('orientación de pines', () => {
  it('intercambia los lados con el espejo horizontal', () => {
    expect(resolvePinSide(positive, false, 0)).toBe('left');
    expect(resolvePinSide(negative, false, 0)).toBe('right');

    expect(resolvePinSide(positive, true, 0)).toBe('right');
    expect(resolvePinSide(negative, true, 0)).toBe('left');
  });

  it('rota los pines en pasos de 90 grados', () => {
    expect(resolvePinSide(negative, false, 90)).toBe('bottom');
    expect(resolvePinSide(negative, false, 180)).toBe('left');
    expect(resolvePinSide(negative, false, 270)).toBe('top');
    expect(resolvePinSide(negative, false, 360)).toBe('right');
  });

  it('combina espejo y rotación', () => {
    expect(resolvePinSide(negative, true, 90)).toBe('top');
    expect(resolvePinSide(positive, true, 90)).toBe('bottom');
  });

  it('coloca y rota los pines del transistor NPN', () => {
    const transistor = COMPONENT_BY_KIND.NPN_TRANSISTOR;
    const base = transistor.pins.find((pin) => pin.id === 'base')!;
    const collector = transistor.pins.find((pin) => pin.id === 'collector')!;
    const emitter = transistor.pins.find((pin) => pin.id === 'emitter')!;

    expect(resolvePinSide(base, false, 0)).toBe('left');
    expect(resolvePinSide(collector, false, 0)).toBe('top');
    expect(resolvePinSide(emitter, false, 0)).toBe('bottom');

    expect(resolvePinSide(base, false, 180)).toBe('right');
    expect(resolvePinSide(collector, false, 180)).toBe('bottom');
    expect(resolvePinSide(emitter, false, 180)).toBe('top');

    expect(resolvePinSide(base, true, 0)).toBe('right');
  });
});
