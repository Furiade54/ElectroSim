import { useId } from 'react';
import type { ComponentType } from 'react';
import { COMPONENT_BY_KIND } from '../../circuit/catalog';
import type { ComponentKind } from '../../types';

const symbolProps = {
  width: 28,
  height: 28,
  viewBox: '0 0 32 32',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function BatterySymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <line x1="8" y1="9" x2="8" y2="23" />
      <line x1="13" y1="13" x2="13" y2="19" />
      <line x1="19" y1="9" x2="19" y2="23" />
      <line x1="24" y1="13" x2="24" y2="19" />
    </svg>
  );
}

function PowerSupplySymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <circle cx="16" cy="16" r="10" />
      <line x1="10" y1="13" x2="22" y2="13" />
      <line x1="10" y1="19" x2="22" y2="19" strokeDasharray="2 3" />
    </svg>
  );
}

function ResistorSymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <path d="M4 16h4l2.5-6 4 12 4-12 2.5 6H28" />
    </svg>
  );
}

function LedSymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <path d="M9 8l13 8-13 8z" />
      <line x1="23" y1="8" x2="23" y2="24" />
    </svg>
  );
}

function NpnTransistorSymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <line x1="7" y1="16" x2="15" y2="16" />
      <line x1="15" y1="8" x2="15" y2="24" />
      <line x1="15" y1="12" x2="24" y2="7" />
      <line x1="15" y1="20" x2="24" y2="25" />
      <polygon points="24,25 20.2,23.4 20.6,26.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

function SwitchSymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <line x1="4" y1="16" x2="12" y2="16" />
      <circle cx="12" cy="16" r="1.5" />
      <line x1="13" y1="15" x2="23" y2="10" />
      <circle cx="24" cy="16" r="1.5" />
      <line x1="24" y1="16" x2="28" y2="16" />
    </svg>
  );
}

function WaterGlassSymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <path d="M8 5h16l-2 21H10z" />
      <path d="M9.6 14c1.8 1 3.6-1 5.4 0s3.6 1 5.4 0" />
      <line x1="13" y1="7" x2="13" y2="18" />
      <line x1="19" y1="7" x2="19" y2="18" />
    </svg>
  );
}

/** Vaso con nivel de agua, umbral y electrodos sumergidos. */
export function WaterGlassLevelSymbol({
  level,
  threshold,
  submergedPins,
}: {
  level: number;
  threshold: number;
  submergedPins?: Set<string>;
}) {
  const clipId = `water-glass-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const clampedLevel = Math.min(100, Math.max(0, level));
  const clampedThreshold = Math.min(100, Math.max(0, threshold));
  const waterTop = 26 - (clampedLevel / 100) * 21;
  const thresholdY = 26 - (clampedThreshold / 100) * 21;
  const waterPins = COMPONENT_BY_KIND.WATER_GLASS.pins;
  const pinOffset = (id: string) =>
    waterPins.find((pin) => pin.id === id)?.offset ?? 0.5;
  const depthY = (offset: number) => 5 + offset * 21;
  const surfaceY = depthY(pinOffset('surfaceLeft'));
  const deepY = depthY(pinOffset('deepLeft'));
  const isSubmerged = (pinId: string) =>
    submergedPins ? submergedPins.has(pinId) : clampedLevel > 0;

  return (
    <svg {...symbolProps} aria-hidden="true">
      <defs>
        <clipPath id={clipId}>
          <path d="M8 5h16l-2 21H10z" />
        </clipPath>
      </defs>
      {clampedLevel > 0 && (
        <g clipPath={`url(#${clipId})`}>
          <rect
            x="6"
            y={waterTop}
            width="20"
            height={27 - waterTop}
            fill="rgba(56, 189, 248, 0.28)"
            stroke="none"
          />
          <line
            x1="6"
            y1={waterTop}
            x2="26"
            y2={waterTop}
            stroke="#38bdf8"
            strokeWidth="1.2"
          />
        </g>
      )}
      <line
        x1="6"
        y1={thresholdY}
        x2="26"
        y2={thresholdY}
        stroke="#f59e0b"
        strokeWidth="0.8"
        strokeDasharray="2 2"
        opacity="0.75"
      />
      <path d="M8 5h16l-2 21H10z" />
      <line
        x1="13"
        y1="6"
        x2="13"
        y2={deepY}
        stroke={isSubmerged('deepLeft') ? '#38bdf8' : 'currentColor'}
        strokeWidth="1.4"
      />
      <line
        x1="19"
        y1="6"
        x2="19"
        y2={deepY}
        stroke={isSubmerged('deepRight') ? '#38bdf8' : 'currentColor'}
        strokeWidth="1.4"
      />
      {[
        { id: 'surfaceLeft', cx: 13, cy: surfaceY },
        { id: 'surfaceRight', cx: 19, cy: surfaceY },
        { id: 'deepLeft', cx: 13, cy: deepY },
        { id: 'deepRight', cx: 19, cy: deepY },
      ].map((electrode) => (
        <circle
          key={electrode.id}
          cx={electrode.cx}
          cy={electrode.cy}
          r="1.1"
          fill={isSubmerged(electrode.id) ? '#38bdf8' : 'currentColor'}
          stroke="none"
        />
      ))}
    </svg>
  );
}

function PotentiometerSymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <path d="M4 14h4l2.5-5 4 10 4-10 2.5 5H28" />
      <line x1="16" y1="29" x2="16" y2="21" />
      <polygon points="16,18 13,22 19,22" fill="currentColor" stroke="none" />
    </svg>
  );
}

function CapacitorSymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <line x1="4" y1="16" x2="12" y2="16" />
      <line x1="12" y1="7" x2="12" y2="25" />
      <line x1="20" y1="7" x2="20" y2="25" />
      <line x1="20" y1="16" x2="28" y2="16" />
    </svg>
  );
}

function BuzzerSymbol() {
  return (
    <svg {...symbolProps} aria-hidden="true">
      <path d="M7 23v-8a9 9 0 0 1 18 0v8" />
      <path d="M5 23h22" />
      <path d="M25 13c1.8 2.2 1.8 6.8 0 9" />
      <path d="M28 10c3 3.6 3 12.4 0 16" />
    </svg>
  );
}

export const COMPONENT_SYMBOLS: Record<ComponentKind, ComponentType> = {
  BATTERY: BatterySymbol,
  POWER_SUPPLY: PowerSupplySymbol,
  RESISTOR: ResistorSymbol,
  LED: LedSymbol,
  NPN_TRANSISTOR: NpnTransistorSymbol,
  SWITCH: SwitchSymbol,
  WATER_GLASS: WaterGlassSymbol,
  POTENTIOMETER: PotentiometerSymbol,
  CAPACITOR: CapacitorSymbol,
  BUZZER: BuzzerSymbol,
};
