import {
  COMPONENT_BY_KIND,
  DEFAULT_WATER_LEVEL,
  DEFAULT_WATER_RESISTANCE,
  DEFAULT_WATER_THRESHOLD,
} from './catalog';
import type { CircuitNode } from '../types';

export interface WaterPinState {
  id: string;
  /** Profundidad relativa del electrodo: 0 = borde superior, 1 = fondo. */
  offset: number;
  submerged: boolean;
}

export type WaterSensorReason = 'ok' | 'no-pins' | 'too-many-pins' | 'low-level' | 'dry';

export interface WaterSensorState {
  level: number;
  threshold: number;
  lowLevel: boolean;
  pins: WaterPinState[];
  usedPins: string[];
  conducting: boolean;
  resistance: number | null;
  pinA: WaterPinState | null;
  pinB: WaterPinState | null;
  reason: WaterSensorReason;
}

export function clampWaterPercent(value: number): number {
  return Math.min(100, Math.max(0, value));
}

/** Un electrodo está sumergido si el agua lo cubre según su profundidad. */
export function isElectrodeSubmerged(offset: number, level: number): boolean {
  const clamped = clampWaterPercent(level);
  return clamped > 0 && offset >= 1 - clamped / 100;
}

/** Resuelve el estado eléctrico del vaso de agua según nivel, umbral y electrodos usados. */
export function resolveWaterSensor(node: CircuitNode, usedPins: string[]): WaterSensorState {
  const definition = COMPONENT_BY_KIND.WATER_GLASS;
  const level = clampWaterPercent(node.data.nivelAgua ?? DEFAULT_WATER_LEVEL);
  const threshold = clampWaterPercent(node.data.umbralAlarma ?? DEFAULT_WATER_THRESHOLD);
  const pins: WaterPinState[] = definition.pins.map((pin) => {
    const offset = pin.offset ?? 0.5;
    return { id: pin.id, offset, submerged: isElectrodeSubmerged(offset, level) };
  });
  const lowLevel = level < threshold;
  const pinA =
    usedPins.length === 2 ? (pins.find((pin) => pin.id === usedPins[0]) ?? null) : null;
  const pinB =
    usedPins.length === 2 ? (pins.find((pin) => pin.id === usedPins[1]) ?? null) : null;

  let reason: WaterSensorReason = 'ok';
  let conducting = false;
  let resistance: number | null = null;

  if (usedPins.length > 2) {
    reason = 'too-many-pins';
  } else if (usedPins.length !== 2 || !pinA || !pinB) {
    reason = 'no-pins';
  } else if (lowLevel) {
    reason = 'low-level';
  } else if (!pinA.submerged || !pinB.submerged) {
    reason = 'dry';
  } else {
    const base = node.data.resistance ?? definition.resistance ?? DEFAULT_WATER_RESISTANCE;
    const averageDepth = Math.max(0.15, (pinA.offset + pinB.offset) / 2);
    const effectiveDepth = Math.max(0.15, averageDepth * (level / 100));
    resistance = Math.round(base * (0.5 / effectiveDepth));
    conducting = true;
  }

  return {
    level,
    threshold,
    lowLevel,
    pins,
    usedPins,
    conducting,
    resistance,
    pinA,
    pinB,
    reason,
  };
}
