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

function GroundSymbol() {
  return <svg {...symbolProps} aria-hidden="true"><path d="M16 3v12M5 15h22M9 20h14M13 25h6" /></svg>;
}
function DiodeSymbol() {
  return <svg {...symbolProps} aria-hidden="true"><path d="M3 16h6M9 7l13 9-13 9zM22 7v18M22 16h7" /></svg>;
}
function SchottkySymbol() {
  return <svg {...symbolProps} aria-hidden="true"><path d="M3 16h6M9 7l13 9-13 9zM22 16h7M26 7h-4v18h-4" /></svg>;
}
function ZenerSymbol() {
  return <svg {...symbolProps} aria-hidden="true"><path d="M3 16h6M9 7l13 9-13 9zM22 16h7M18 4l4 3v18l4 3" /></svg>;
}
function LdrSymbol() {
  return <svg {...symbolProps} aria-hidden="true"><circle cx="16" cy="17" r="11" strokeWidth="1.2"/><path d="M2 17h5l3-4 4 8 4-8 4 8 3-4h5M6 2l5 5M8 7h3V4M14 1l5 5M16 6h3V3" strokeWidth="1.5"/></svg>;
}
function ThermistorSymbol({ positive = false }: { positive?: boolean }) {
  return <svg {...symbolProps} aria-hidden="true"><path d="M2 16h5l3-5 4 10 4-10 4 10 3-5h5M7 27h5L23 5" /><path d="M23 24h6" />{positive && <path d="M26 21v6"/>}</svg>;
}
function NtcSymbol() { return <ThermistorSymbol/>; }
function PtcSymbol() { return <ThermistorSymbol positive/>; }
function InductorSymbol() {
  return <svg {...symbolProps} aria-hidden="true"><path d="M2 19h4c0-11 6-11 6 0 0-11 6-11 6 0 0-11 6-11 6 0h6" /></svg>;
}
function ElectrolyticSymbol() {
  return <svg {...symbolProps} aria-hidden="true"><path d="M3 16h10M13 6v20M20 6q-5 10 0 20M18 16h11M4 5v6M1 8h6" /></svg>;
}

function TimerSymbol() {
  return <svg {...symbolProps} aria-hidden="true"><rect x="7" y="4" width="18" height="24" rx="2"/><path d="M2 7h5M2 13h5M2 19h5M2 25h5M25 7h5M25 13h5M25 19h5M25 25h5M13 4a3 3 0 0 0 6 0M10 20h3v-8h6v8h3" strokeWidth="1.4"/></svg>;
}
function AcSymbol(){return <svg {...symbolProps} aria-hidden="true"><circle cx="16" cy="16" r="11"/><path d="M7 16q4.5-12 9 0t9 0M1 16h4M27 16h4"/></svg>;}
function PulseSymbol(){return <svg {...symbolProps} aria-hidden="true"><rect x="3" y="6" width="26" height="20" rx="3"/><path d="M6 21h5V11h9v10h6"/></svg>;}
function DiacSymbol(){return <svg {...symbolProps} aria-hidden="true"><path d="M3 16h5M8 7l15 9-15 9zM24 7L9 16l15 9zM24 16h5" strokeWidth="1.6"/></svg>;}
function TriacSymbol(){return <svg {...symbolProps} aria-hidden="true"><path d="M16 2v5M7 7h18M7 7l18 17H7l18-17M7 24h18M16 24v6M3 22l8-5" strokeWidth="1.5"/></svg>;}
function ScrSymbol(){return <svg {...symbolProps} aria-hidden="true"><path d="M16 2v5M7 7h18l-9 16zM7 23h18M16 23v7M3 27l9-6"/></svg>;}
function NpnSymbol(){return <svg {...symbolProps} aria-hidden="true"><circle cx="16" cy="16" r="12" strokeWidth="1.3"/><path d="M2 16h11M13 7v18M13 12l10-7M13 20l10 7M18 26l5 1-1-5"/></svg>;}
function PnpSymbol(){return <svg {...symbolProps} aria-hidden="true"><circle cx="16" cy="16" r="12" strokeWidth="1.3"/><path d="M2 16h11M13 7v18M13 12l10-7M13 20l10 7M14 25l-1-5 5 1"/></svg>;}
function MosSymbol(){return <svg {...symbolProps} aria-hidden="true"><path d="M3 16h8M11 6v20M16 6v5M16 14v4M16 21v5M16 8h8V2M16 24h8v6M17 16h7v8M20 13l4 3-4 3" strokeWidth="1.5"/></svg>;}
function PmosSymbol(){return <svg {...symbolProps} aria-hidden="true"><path d="M3 16h8M11 6v20M16 6v5M16 14v4M16 21v5M16 8h8V2M16 24h8v6M17 16h7v8M21 13l-4 3 4 3" strokeWidth="1.5"/></svg>;}
function LampSymbol(){return <svg {...symbolProps} aria-hidden="true"><circle cx="16" cy="13" r="9"/><path d="M10 7l12 12M22 7L10 19M13 22v4h6v-4M13 29h6"/></svg>;}
function StripSymbol(){return <svg {...symbolProps} aria-hidden="true"><rect x="2" y="8" width="28" height="16" rx="3"/><circle cx="8" cy="16" r="3"/><circle cx="16" cy="16" r="3"/><circle cx="24" cy="16" r="3"/></svg>;}
function BridgeSymbol(){return <svg {...symbolProps} aria-hidden="true"><path d="M16 2l14 14-14 14L2 16zM8 10l6 2-4 4zM18 6l2 6 4-4zM8 22l6-2-4-4zM18 26l2-6 4 4z" strokeWidth="1.5"/></svg>;}
function OpampSymbol(){return <svg {...symbolProps} aria-hidden="true"><path d="M7 4v24l20-12zM2 10h5M2 22h5M27 16h4M10 10h4M12 8v4M10 22h4" strokeWidth="1.5"/></svg>;}
function RelaySymbol(){return <svg {...symbolProps} aria-hidden="true"><path d="M2 25h4v-3c0-4 4-4 4 0 0-4 4-4 4 0 0-4 4-4 4 0v3h4M5 11h6l12-6M23 11h5M14 13v4" strokeWidth="1.7"/></svg>;}

export const COMPONENT_SYMBOLS: Record<ComponentKind, ComponentType> = {
  TIMER_555: TimerSymbol, AC_SOURCE: AcSymbol, PULSE_SOURCE: PulseSymbol,
  DIAC: DiacSymbol, TRIAC: TriacSymbol, SCR: ScrSymbol,
  BC547: NpnSymbol, TIP41C: NpnSymbol, BC557: PnpSymbol, TIP42C: PnpSymbol,
  NMOS: MosSymbol, PMOS: PmosSymbol, LAMP: LampSymbol, LED_STRIP: StripSymbol,
  BRIDGE_RECTIFIER: BridgeSymbol, LM358: OpampSymbol, RELAY: RelaySymbol,
  GROUND: GroundSymbol,
  DIODE: DiodeSymbol,
  SCHOTTKY: SchottkySymbol,
  ZENER: ZenerSymbol,
  LDR: LdrSymbol,
  NTC: NtcSymbol,
  PTC: PtcSymbol,
  INDUCTOR: InductorSymbol,
  ELECTROLYTIC_CAPACITOR: ElectrolyticSymbol,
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
