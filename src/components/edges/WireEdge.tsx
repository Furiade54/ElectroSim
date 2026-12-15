import { createContext, memo, useContext, useMemo } from 'react';
import { BaseEdge } from '@xyflow/react';
import type { EdgeProps } from '@xyflow/react';
import {
  buildWirePath,
  EMPTY_WIRE_DECORATIONS,
  JUNCTION_RADIUS,
  smoothStepPoints,
} from '../../circuit/wire-routing';
import type { WireDecorations } from '../../circuit/wire-routing';

/**
 * Decoraciones visuales de cruces calculadas una sola vez para todo el lienzo.
 * Los cables las consumen sin tocar la topología eléctrica ni los datos guardados.
 */
export const WireDecorationsContext = createContext<WireDecorations>(EMPTY_WIRE_DECORATIONS);

/**
 * Arista `smoothstep` que dibuja puentes (arcos) en los cruces sin conexión
 * eléctrica y puntos de unión en los cruces conectados. Reutiliza el mismo
 * `.react-flow__edge-path` para conservar color, grosor, selección y flujo.
 */
export const WireEdge = memo(function WireEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  style,
  interactionWidth,
  markerStart,
  markerEnd,
}: EdgeProps) {
  const decorations = useContext(WireDecorationsContext);

  const path = useMemo(() => {
    const points = smoothStepPoints({
      source: { x: sourceX, y: sourceY },
      sourcePosition,
      target: { x: targetX, y: targetY },
      targetPosition,
    });
    const hops = decorations.hops.get(id) ?? [];
    return buildWirePath(points, hops);
  }, [sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, decorations, id]);

  const junctions = decorations.junctions.get(id);

  return (
    <>
      <BaseEdge
        path={path}
        style={style}
        interactionWidth={interactionWidth}
        markerStart={markerStart}
        markerEnd={markerEnd}
      />
      {junctions?.map((point, index) => (
        <circle
          key={`${id}-junction-${index}`}
          className="wire-junction"
          cx={point.x}
          cy={point.y}
          r={JUNCTION_RADIUS}
          style={style}
        />
      ))}
    </>
  );
});
