import type { ElectricalAnalysis } from './analog/electrical-analysis';
import type { SimulationDiagnostic } from './types';

/**
 * Integración de diagnósticos de los tres motores:
 * - `topology.ts`: integridad estructural de las conexiones.
 * - `circuit-solver.ts`: autoridad sobre valores matemáticos y leyes físicas.
 * - motor de comportamiento (`electrical-analysis.ts`): mensajes de simulación.
 *
 * Las capas se etiquetan para que no se confundan sus responsabilidades y se
 * evitan duplicados o contradicciones de gravedad. Los diagnósticos
 * suplementarios se colocan antes de los mensajes clásicos de simulación.
 */

export type DiagnosticOrigin = 'simulation' | 'topology' | 'solver';

export interface UnifiedDiagnostic extends SimulationDiagnostic {
  origin: DiagnosticOrigin;
  code: string;
}

function normalizeMessage(message: string) {
  return message
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function collectUnifiedDiagnostics(
  analysis: ElectricalAnalysis,
): UnifiedDiagnostic[] {
  const legacy = analysis.diagnostics;
  const legacyNormalized = legacy.map((diagnostic) => normalizeMessage(diagnostic.message));
  const hasLegacy = (pattern: RegExp) =>
    legacyNormalized.some((message) => pattern.test(message));
  const hasNoSourceLegacy = hasLegacy(/no hay (ninguna )?fuente de alimentacion/);
  const hasShortLegacy = hasLegacy(/cortocircuito/);
  const hasOpenLegacy = hasLegacy(
    /circuito abierto|interruptor abierto|no forma parte de un camino cerrado/,
  );

  const seen = new Set<string>(legacyNormalized);
  const supplementary: UnifiedDiagnostic[] = [];

  const push = (
    origin: Exclude<DiagnosticOrigin, 'simulation'>,
    level: SimulationDiagnostic['level'],
    code: string,
    rawMessage: string,
  ) => {
    const normalized = normalizeMessage(rawMessage);
    if (seen.has(normalized)) return;
    seen.add(normalized);
    supplementary.push({
      origin,
      code,
      level,
      message: `${origin === 'topology' ? 'Topología' : 'Solucionador'}: ${rawMessage}`,
    });
  };

  let topologyReportedShort = false;
  for (const issue of analysis.topology.issues) {
    if (issue.code === 'missing-source' && hasNoSourceLegacy) continue;
    if (issue.code === 'short-circuit' && hasShortLegacy) continue;
    if (issue.code === 'open-circuit' && hasOpenLegacy) continue;

    let level: SimulationDiagnostic['level'] = issue.severity;
    // Un interruptor abierto puede dejar la simulación activa con corriente 0;
    // en ese caso la apertura estructural es una advertencia, no invalida el estado.
    if (issue.code === 'open-circuit' && analysis.active) level = 'warning';
    if (issue.code === 'short-circuit') topologyReportedShort = true;

    push('topology', level, `topology:${issue.code}`, issue.message);
  }

  for (const diagnostic of analysis.solution.diagnostics) {
    if (diagnostic.code === 'no-reference' && hasNoSourceLegacy) continue;
    if (
      diagnostic.code === 'short-circuited-source' &&
      (hasShortLegacy || topologyReportedShort)
    ) {
      continue;
    }

    let level: SimulationDiagnostic['level'] =
      diagnostic.severity === 'error' ? 'error' : 'warning';

    // Si el motor clásico sigue proporcionando un resultado activo (p. ej.
    // transistor) o el componente no está soportado por el modelo nodal, el
    // diagnóstico se presenta como advertencia para no contradecir la interfaz.
    if (analysis.solution.status === 'unsupported') level = 'warning';
    if (analysis.active && level === 'error') level = 'warning';

    push('solver', level, `solver:${diagnostic.code}`, diagnostic.message);
  }

  return [
    ...supplementary,
    ...legacy.map((diagnostic, index) => ({
      ...diagnostic,
      origin: 'simulation' as const,
      code: `simulation:${index}`,
    })),
  ];
}

export function buildSimulationDiagnostics(
  analysis: ElectricalAnalysis,
): SimulationDiagnostic[] {
  return collectUnifiedDiagnostics(analysis).map(({ level, message }) => ({
    level,
    message,
  }));
}
