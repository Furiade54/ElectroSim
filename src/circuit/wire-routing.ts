import type { Edge } from '@xyflow/react';

/**
 * Geometría y detección de cruces de cables (Wire Jump / Line Hops).
 *
 * Este módulo es puramente visual: reproduce el trazado ortogonal que usa
 * React Flow para los cables `smoothstep`, detecta sus intersecciones y decide
 * si en cada cruce corresponde un puente (arco) o un punto de unión. No crea
 * nodos eléctricos ni modifica las conexiones del circuito.
 */

export type WireSide = 'left' | 'right' | 'top' | 'bottom';

export interface Point {
  x: number;
  y: number;
}

export interface WireSegment {
  /** Índice del segmento dentro de la lista de puntos del cable. */
  index: number;
  a: Point;
  b: Point;
  orientation: 'horizontal' | 'vertical';
}

export interface WireBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface WireGeometry {
  edgeId: string;
  points: Point[];
  segments: WireSegment[];
  /** Raíz del nodo eléctrico al que pertenece el cable, o null si no se conoce. */
  electricalRoot: string | null;
  bounds: WireBounds;
}

export interface WireHop {
  segmentIndex: number;
  point: Point;
}

export interface WireDecorations {
  /** Arcos por cable (solo en cruces sin conexión eléctrica). */
  hops: Map<string, WireHop[]>;
  /** Puntos de unión por cable (solo en cruces con conexión eléctrica). */
  junctions: Map<string, Point[]>;
}

/** Radio del arco semicircular, en unidades de flujo (escala con el zoom). */
export const HOP_RADIUS = 8;
/** Radio del punto de unión, en unidades de flujo. */
export const JUNCTION_RADIUS = 3.5;
/** Separación por defecto del trazado `smoothstep` de React Flow. */
export const SMOOTH_STEP_OFFSET = 20;
/** Radio de las esquinas por defecto del trazado `smoothstep` de React Flow. */
export const SMOOTH_STEP_BORDER_RADIUS = 5;

const SIDE_DIRECTIONS: Record<WireSide, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

/** Margen mínimo desde los extremos de un segmento para considerar un cruce real. */
const INTERSECTION_MARGIN = 0.5;

export const EMPTY_WIRE_DECORATIONS: WireDecorations = {
  hops: new Map(),
  junctions: new Map(),
};

function distance(a: Point, b: Point) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function isBetween(a: Point, b: Point, c: Point) {
  return (
    (a.x === b.x && b.x === c.x && (b.y - a.y) * (c.y - b.y) >= 0) ||
    (a.y === b.y && b.y === c.y && (b.x - a.x) * (c.x - b.x) >= 0)
  );
}

export interface SmoothStepPointsOptions {
  source: Point;
  sourcePosition: WireSide;
  target: Point;
  targetPosition: WireSide;
  offset?: number;
  stepPosition?: number;
}

/**
 * Reproduce el trazado ortogonal de `getPoints` de `@xyflow/system`
 * (el mismo que usa la arista `smoothstep` de React Flow).
 */
export function smoothStepPoints({
  source,
  sourcePosition,
  target,
  targetPosition,
  offset = SMOOTH_STEP_OFFSET,
  stepPosition = 0.5,
}: SmoothStepPointsOptions): Point[] {
  const sourceDir = SIDE_DIRECTIONS[sourcePosition];
  const targetDir = SIDE_DIRECTIONS[targetPosition];
  const sourceGapped = {
    x: source.x + sourceDir.x * offset,
    y: source.y + sourceDir.y * offset,
  };
  const targetGapped = {
    x: target.x + targetDir.x * offset,
    y: target.y + targetDir.y * offset,
  };

  const horizontalStart = sourcePosition === 'left' || sourcePosition === 'right';
  const dir: Point = horizontalStart
    ? sourceGapped.x < targetGapped.x
      ? { x: 1, y: 0 }
      : { x: -1, y: 0 }
    : sourceGapped.y < targetGapped.y
      ? { x: 0, y: 1 }
      : { x: 0, y: -1 };
  const dirAccessor = dir.x !== 0 ? 'x' : 'y';
  const currDir = dir[dirAccessor];

  let points: Point[];
  const sourceGapOffset = { x: 0, y: 0 };
  const targetGapOffset = { x: 0, y: 0 };

  if (sourceDir[dirAccessor] * targetDir[dirAccessor] === -1) {
    const centerX =
      dirAccessor === 'x'
        ? sourceGapped.x + (targetGapped.x - sourceGapped.x) * stepPosition
        : (sourceGapped.x + targetGapped.x) / 2;
    const centerY =
      dirAccessor === 'x'
        ? (sourceGapped.y + targetGapped.y) / 2
        : sourceGapped.y + (targetGapped.y - sourceGapped.y) * stepPosition;
    const verticalSplit = [
      { x: centerX, y: sourceGapped.y },
      { x: centerX, y: targetGapped.y },
    ];
    const horizontalSplit = [
      { x: sourceGapped.x, y: centerY },
      { x: targetGapped.x, y: centerY },
    ];
    if (sourceDir[dirAccessor] === currDir) {
      points = dirAccessor === 'x' ? verticalSplit : horizontalSplit;
    } else {
      points = dirAccessor === 'x' ? horizontalSplit : verticalSplit;
    }
  } else {
    const sourceTarget = [{ x: sourceGapped.x, y: targetGapped.y }];
    const targetSource = [{ x: targetGapped.x, y: sourceGapped.y }];
    if (dirAccessor === 'x') {
      points = sourceDir.x === currDir ? targetSource : sourceTarget;
    } else {
      points = sourceDir.y === currDir ? sourceTarget : targetSource;
    }

    if (sourcePosition === targetPosition) {
      const diff = Math.abs(source[dirAccessor] - target[dirAccessor]);
      if (diff <= offset) {
        const gapOffset = Math.min(offset - 1, offset - diff);
        if (sourceDir[dirAccessor] === currDir) {
          sourceGapOffset[dirAccessor] =
            (sourceGapped[dirAccessor] > source[dirAccessor] ? -1 : 1) * gapOffset;
        } else {
          targetGapOffset[dirAccessor] =
            (targetGapped[dirAccessor] > target[dirAccessor] ? -1 : 1) * gapOffset;
        }
      }
    }

    if (sourcePosition !== targetPosition) {
      const dirAccessorOpposite = dirAccessor === 'x' ? 'y' : 'x';
      const isSameDir = sourceDir[dirAccessor] === targetDir[dirAccessorOpposite];
      const sourceGtTargetOppo =
        sourceGapped[dirAccessorOpposite] > targetGapped[dirAccessorOpposite];
      const sourceLtTargetOppo =
        sourceGapped[dirAccessorOpposite] < targetGapped[dirAccessorOpposite];
      if (
        (sourceDir[dirAccessor] === 1 &&
          ((!isSameDir && sourceGtTargetOppo) || (isSameDir && sourceLtTargetOppo))) ||
        (sourceDir[dirAccessor] !== 1 &&
          ((!isSameDir && sourceLtTargetOppo) || (isSameDir && sourceGtTargetOppo)))
      ) {
        points = dirAccessor === 'x' ? sourceTarget : targetSource;
      }
    }
  }

  const gappedSource = {
    x: sourceGapped.x + sourceGapOffset.x,
    y: sourceGapped.y + sourceGapOffset.y,
  };
  const gappedTarget = {
    x: targetGapped.x + targetGapOffset.x,
    y: targetGapped.y + targetGapOffset.y,
  };

  const pathPoints: Point[] = [];
  for (const point of [source, gappedSource, ...points, gappedTarget, target]) {
    const [a, b] = pathPoints.slice(-2);
    if (b && isBetween(a, b, point)) pathPoints.pop();
    pathPoints.push(point);
  }
  return pathPoints;
}

export function segmentsFromPoints(points: Point[]): WireSegment[] {
  const segments: WireSegment[] = [];
  for (let index = 0; index < points.length - 1; index += 1) {
    const a = points[index];
    const b = points[index + 1];
    if (a.x === b.x && a.y === b.y) continue;
    if (a.y === b.y) {
      segments.push({ index, a, b, orientation: 'horizontal' });
    } else if (a.x === b.x) {
      segments.push({ index, a, b, orientation: 'vertical' });
    }
  }
  return segments;
}

function boundsOfPoints(points: Point[]): WireBounds {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of points) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  return { minX, minY, maxX, maxY };
}

function boundsOverlap(a: WireBounds, b: WireBounds) {
  return a.minX < b.maxX && b.minX < a.maxX && a.minY < b.maxY && b.minY < a.maxY;
}

/**
 * Intersección perpendicular estrictamente interior entre dos segmentos.
 * Los extremos compartidos, los segmentos paralelos y los solapamientos
 * colineales no se consideran cruces.
 */
function orthogonalIntersection(a: WireSegment, b: WireSegment): Point | null {
  if (a.orientation === b.orientation) return null;
  const horizontal = a.orientation === 'horizontal' ? a : b;
  const vertical = a.orientation === 'vertical' ? a : b;

  const x = vertical.a.x;
  const y = horizontal.a.y;
  const hMin = Math.min(horizontal.a.x, horizontal.b.x);
  const hMax = Math.max(horizontal.a.x, horizontal.b.x);
  const vMin = Math.min(vertical.a.y, vertical.b.y);
  const vMax = Math.max(vertical.a.y, vertical.b.y);

  if (x <= hMin + INTERSECTION_MARGIN || x >= hMax - INTERSECTION_MARGIN) return null;
  if (y <= vMin + INTERSECTION_MARGIN || y >= vMax - INTERSECTION_MARGIN) return null;
  return { x, y };
}

/**
 * Detecta los cruces entre todos los cables y decide qué representación
 * corresponde a cada uno:
 * - Si ambos cables comparten nodo eléctrico → punto de unión.
 * - Si no están conectados eléctricamente → arco en uno de los cables.
 */
export function computeWireDecorations(wires: WireGeometry[]): WireDecorations {
  const hops = new Map<string, WireHop[]>();
  const junctions = new Map<string, Point[]>();
  const junctionKeys = new Set<string>();
  const hopKeys = new Set<string>();

  for (let i = 0; i < wires.length; i += 1) {
    const first = wires[i];
    for (let j = i + 1; j < wires.length; j += 1) {
      const second = wires[j];
      if (!boundsOverlap(first.bounds, second.bounds)) continue;

      for (const firstSegment of first.segments) {
        for (const secondSegment of second.segments) {
          if (firstSegment.orientation === secondSegment.orientation) continue;
          const point = orthogonalIntersection(firstSegment, secondSegment);
          if (!point) continue;

          const sameElectricalNode =
            first.electricalRoot !== null && first.electricalRoot === second.electricalRoot;

          if (sameElectricalNode) {
            const key = `${Math.round(point.x * 10)}:${Math.round(point.y * 10)}`;
            if (junctionKeys.has(key)) continue;
            junctionKeys.add(key);

            const owner = first.edgeId < second.edgeId ? first : second;
            const list = junctions.get(owner.edgeId);
            if (list) list.push(point);
            else junctions.set(owner.edgeId, [point]);
          } else {
            // Un solo cable dibuja el arco: el de identificador mayor (estable).
            const owner = first.edgeId > second.edgeId ? first : second;
            const segment = owner === first ? firstSegment : secondSegment;
            const key = `${owner.edgeId}:${segment.index}:${Math.round(point.x * 10)}:${Math.round(point.y * 10)}`;
            if (hopKeys.has(key)) continue;
            hopKeys.add(key);

            const hop: WireHop = { segmentIndex: segment.index, point };
            const list = hops.get(owner.edgeId);
            if (list) list.push(hop);
            else hops.set(owner.edgeId, [hop]);
          }
        }
      }
    }
  }

  if (hops.size === 0 && junctions.size === 0) return EMPTY_WIRE_DECORATIONS;
  return { hops, junctions };
}

function pointOnSegment(start: Point, toward: Point, distanceFromStart: number): Point {
  const length = distance(start, toward);
  if (length === 0) return { ...start };
  const t = Math.min(1, distanceFromStart / length);
  return {
    x: start.x + (toward.x - start.x) * t,
    y: start.y + (toward.y - start.y) * t,
  };
}

export interface BuildWirePathOptions {
  borderRadius?: number;
  hopRadius?: number;
}

/**
 * Convierte los puntos del trazado en un `path` SVG, sustituyendo en los
 * cruces indicados el tramo recto por un arco semicircular.
 */
export function buildWirePath(
  points: Point[],
  hops: WireHop[] = [],
  options: BuildWirePathOptions = {},
): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M${points[0].x} ${points[0].y}`;

  const borderRadius = options.borderRadius ?? SMOOTH_STEP_BORDER_RADIUS;
  const hopRadius = options.hopRadius ?? HOP_RADIUS;

  // Tamaño de cada curva de esquina (mismo criterio que getBend de React Flow).
  const bends = new Array<number>(points.length).fill(0);
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const collinear =
      (prev.x === corner.x && corner.x === next.x) ||
      (prev.y === corner.y && corner.y === next.y);
    if (collinear) continue;
    bends[i] = Math.min(distance(prev, corner) / 2, distance(corner, next) / 2, borderRadius);
  }

  const hopsBySegment = new Map<number, WireHop[]>();
  for (const hop of hops) {
    const list = hopsBySegment.get(hop.segmentIndex);
    if (list) list.push(hop);
    else hopsBySegment.set(hop.segmentIndex, [hop]);
  }

  let path = `M${points[0].x} ${points[0].y}`;

  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    const dx = Math.sign(b.x - a.x);
    const dy = Math.sign(b.y - a.y);
    const length = distance(a, b);
    const startTrim = i > 0 ? bends[i] : 0;
    const endTrim = i < points.length - 2 ? bends[i + 1] : 0;
    const usableEnd = length - endTrim;
    const pointAt = (offset: number): Point => ({ x: a.x + dx * offset, y: a.y + dy * offset });

    const segmentHops = [...(hopsBySegment.get(i) ?? [])]
      .map((hop) => ({
        offset: Math.abs(dx) > 0 ? (hop.point.x - a.x) * dx : (hop.point.y - a.y) * dy,
      }))
      .sort((first, second) => first.offset - second.offset);

    const viableHops: number[] = [];
    let lastEnd = startTrim;
    for (const { offset } of segmentHops) {
      const start = offset - hopRadius;
      const end = offset + hopRadius;
      if (start < startTrim - 0.001 || end > usableEnd + 0.001) continue;
      if (start < lastEnd - 0.001) continue;
      viableHops.push(offset);
      lastEnd = end;
    }

    let cursor = startTrim;
    for (const offset of viableHops) {
      const arcStart = pointAt(offset - hopRadius);
      path += `L${arcStart.x} ${arcStart.y}`;
      const arcEnd = pointAt(offset + hopRadius);
      const sweep = dx !== 0 ? (dx > 0 ? 1 : 0) : dy > 0 ? 1 : 0;
      path += `A${hopRadius} ${hopRadius} 0 0 ${sweep} ${arcEnd.x} ${arcEnd.y}`;
      cursor = offset + hopRadius;
    }

    const segmentEnd = pointAt(usableEnd);
    if (cursor < usableEnd - 0.001 || i === points.length - 2) {
      path += `L${segmentEnd.x} ${segmentEnd.y}`;
    }

    if (i < points.length - 2) {
      const corner = points[i + 1];
      const nextBend = bends[i + 1];
      if (nextBend > 0) {
        const nextStart = pointOnSegment(corner, points[i + 2], nextBend);
        path += `Q${corner.x} ${corner.y} ${nextStart.x} ${nextStart.y}`;
      }
    }
  }

  return path;
}

export interface WireHandleLike {
  id?: string | null;
  x: number;
  y: number;
  position: string;
  width: number;
  height: number;
}

export interface WireNodeLike {
  internals: {
    positionAbsolute: Point;
    handleBounds?: {
      source?: WireHandleLike[] | null;
      target?: WireHandleLike[] | null;
    } | null;
  };
}

export interface WireNodeLookup {
  get(nodeId: string): WireNodeLike | undefined;
}

function normalizeSide(position: string | undefined): WireSide | null {
  return position === 'left' || position === 'right' || position === 'top' || position === 'bottom'
    ? position
    : null;
}

function findHandle(
  node: WireNodeLike,
  handleId: string | null | undefined,
  type: 'source' | 'target',
): WireHandleLike | null {
  const bounds = node.internals.handleBounds;
  if (!bounds) return null;
  const handles =
    type === 'source'
      ? (bounds.source ?? [])
      : [...(bounds.target ?? []), ...(bounds.source ?? [])];
  if (!handleId) return handles[0] ?? null;
  return handles.find((handle) => handle.id === handleId) ?? null;
}

interface ResolvedHandle {
  x: number;
  y: number;
  side: WireSide;
}

function resolveHandlePoint(
  node: WireNodeLike,
  handle: WireHandleLike,
  fallbackSide: WireSide,
): ResolvedHandle {
  const side = normalizeSide(handle.position) ?? fallbackSide;
  const x = handle.x + node.internals.positionAbsolute.x;
  const y = handle.y + node.internals.positionAbsolute.y;
  switch (side) {
    case 'top':
      return { x: x + handle.width / 2, y, side };
    case 'right':
      return { x: x + handle.width, y: y + handle.height / 2, side };
    case 'bottom':
      return { x: x + handle.width / 2, y: y + handle.height, side };
    case 'left':
      return { x, y: y + handle.height / 2, side };
  }
}

export interface BuildWireGeometryOptions {
  offset?: number;
  stepPosition?: number;
}

/**
 * Construye la geometría de todos los cables a partir de los nodos medidos
 * por React Flow y de la conectividad eléctrica real (raíz por pin).
 */
export function buildWireGeometries(
  edges: Edge[],
  nodeLookup: WireNodeLookup,
  rootOfPin: (nodeId: string, pinId: string) => string,
  options: BuildWireGeometryOptions = {},
): WireGeometry[] {
  const offset = options.offset ?? SMOOTH_STEP_OFFSET;
  const stepPosition = options.stepPosition ?? 0.5;
  const geometries: WireGeometry[] = [];

  for (const edge of edges) {
    if (edge.hidden) continue;
    const sourceNode = nodeLookup.get(edge.source);
    const targetNode = nodeLookup.get(edge.target);
    if (!sourceNode || !targetNode) continue;

    const sourceHandle = findHandle(sourceNode, edge.sourceHandle, 'source');
    const targetHandle = findHandle(targetNode, edge.targetHandle, 'target');
    if (!sourceHandle || !targetHandle) continue;

    const source = resolveHandlePoint(sourceNode, sourceHandle, 'bottom');
    const target = resolveHandlePoint(targetNode, targetHandle, 'top');
    const points = smoothStepPoints({
      source: { x: source.x, y: source.y },
      sourcePosition: source.side,
      target: { x: target.x, y: target.y },
      targetPosition: target.side,
      offset,
      stepPosition,
    });

    let electricalRoot: string | null = null;
    if (edge.sourceHandle) {
      electricalRoot = rootOfPin(edge.source, edge.sourceHandle);
    } else if (edge.targetHandle) {
      electricalRoot = rootOfPin(edge.target, edge.targetHandle);
    }

    geometries.push({
      edgeId: edge.id,
      points,
      segments: segmentsFromPoints(points),
      electricalRoot,
      bounds: boundsOfPoints(points),
    });
  }

  return geometries;
}
