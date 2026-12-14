import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Search, X } from 'lucide-react';
import { COMPONENT_BY_KIND, COMPONENT_CATALOG, COMPONENT_MIME } from '../../circuit/catalog';
import type { ComponentKind } from '../../types';
import { useEditorStore } from '../../store/editor-store';
import { COMPONENT_SYMBOLS } from './component-symbols';

interface ComponentLibraryProps {
  /** Vista compacta en forma de riel para móvil. */
  compact?: boolean;
  /** Se llama al empezar a interactuar con un componente (para cerrar solapas). */
  onInteract?: () => void;
  /** Se llama después de añadir un componente (para cerrar solapas). */
  onComponentAdded?: () => void;
}

interface GhostState {
  kind: ComponentKind;
  x: number;
  y: number;
  overCanvas: boolean;
}

/** Normaliza un texto para buscar sin distinguir mayúsculas ni acentos. */
function normalizeText(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Comprueba si un punto de pantalla está sobre el área del lienzo. */
function isPointOverCanvas(x: number, y: number) {
  const canvas = document.querySelector<HTMLElement>('[data-canvas-drop]');
  if (!canvas) return false;
  const rect = canvas.getBoundingClientRect();
  if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return true;
  const element = document.elementFromPoint(x, y);
  return Boolean(element?.closest('.react-flow, [data-canvas-drop]'));
}

export function ComponentLibrary({
  compact = false,
  onInteract,
  onComponentAdded,
}: ComponentLibraryProps = {}) {
  const addComponent = useEditorStore((state) => state.addComponent);
  const nodes = useEditorStore((state) => state.nodes);
  const setDraggingComponent = useEditorStore((state) => state.setDraggingComponent);
  const requestDropAtScreen = useEditorStore((state) => state.requestDropAtScreen);
  const log = useEditorStore((state) => state.log);
  const draggingHtml5 = useRef(false);
  const suppressClick = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const touchState = useRef<{
    kind: ComponentKind;
    id: number;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    dragging: boolean;
  } | null>(null);
  const onInteractRef = useRef(onInteract);
  const [ghost, setGhost] = useState<GhostState | null>(null);
  const [query, setQuery] = useState('');

  const normalizedQuery = normalizeText(query.trim());
  const visibleComponents = normalizedQuery
    ? COMPONENT_CATALOG.filter(({ name }) => normalizeText(name).includes(normalizedQuery))
    : COMPONENT_CATALOG;

  useEffect(() => {
    onInteractRef.current = onInteract;
  }, [onInteract]);

  const addAtCanvas = (kind: ComponentKind) => {
    if (draggingHtml5.current) return;
    const index = nodes.length;
    addComponent(kind, {
      x: 80 + (index % 3) * 180,
      y: 60 + Math.floor(index / 3) * 150,
    });
    onComponentAdded?.();
  };

  /**
   * Arrastre táctil con eventos touch nativos. Es más fiable en móvil que los
   * eventos de puntero, que algunos navegadores cancelan al mover el dedo.
   */
  useEffect(() => {
    const element = listRef.current;
    if (!element) return;

    const handleStart = (event: TouchEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
        '[data-component-kind]',
      );
      const kind = target?.dataset.componentKind as ComponentKind | undefined;
      const touch = event.changedTouches[0];
      if (!kind || !touch) return;

      onInteractRef.current?.();
      touchState.current = {
        kind,
        id: touch.identifier,
        startX: touch.clientX,
        startY: touch.clientY,
        lastX: touch.clientX,
        lastY: touch.clientY,
        dragging: false,
      };
    };

    const handleMove = (event: TouchEvent) => {
      const current = touchState.current;
      if (!current) return;
      const touch = Array.from(event.touches).find((item) => item.identifier === current.id);
      if (!touch) return;

      current.lastX = touch.clientX;
      current.lastY = touch.clientY;

      if (!current.dragging) {
        if (Math.hypot(touch.clientX - current.startX, touch.clientY - current.startY) < 8) {
          return;
        }
        current.dragging = true;
        setDraggingComponent(current.kind);
      }

      if (event.cancelable) event.preventDefault();

      setGhost({
        kind: current.kind,
        x: touch.clientX,
        y: touch.clientY,
        overCanvas: isPointOverCanvas(touch.clientX, touch.clientY),
      });
    };

    const handleEnd = (event: TouchEvent) => {
      const current = touchState.current;
      if (!current) return;
      touchState.current = null;

      const touch = Array.from(event.changedTouches).find((item) => item.identifier === current.id);
      const x = touch?.clientX ?? current.lastX;
      const y = touch?.clientY ?? current.lastY;

      if (!current.dragging) return;

      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 400);

      setDraggingComponent(null);
      setGhost(null);

      if (isPointOverCanvas(x, y)) {
        requestDropAtScreen(current.kind, x, y);
      } else {
        log('warning', 'Suelta el componente dentro del lienzo para añadirlo.');
      }
    };

    const handleCancel = () => {
      if (!touchState.current) return;
      touchState.current = null;
      setDraggingComponent(null);
      setGhost(null);
    };

    element.addEventListener('touchstart', handleStart, { passive: true });
    window.addEventListener('touchmove', handleMove, { passive: false, capture: true });
    window.addEventListener('touchend', handleEnd, { passive: true, capture: true });
    window.addEventListener('touchcancel', handleCancel, { passive: true, capture: true });

    return () => {
      element.removeEventListener('touchstart', handleStart);
      window.removeEventListener('touchmove', handleMove, true);
      window.removeEventListener('touchend', handleEnd, true);
      window.removeEventListener('touchcancel', handleCancel, true);
    };
  }, [setDraggingComponent, requestDropAtScreen, log]);

  /** Arrastre con lápiz mediante eventos de puntero. */
  const startPenDrag = (kind: ComponentKind, event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'pen') return;
    onInteract?.();

    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    let lastX = startX;
    let lastY = startY;
    let dragging = false;
    let finished = false;

    function cleanup() {
      window.removeEventListener('pointermove', handleMove, true);
      window.removeEventListener('pointerup', handleUp, true);
      window.removeEventListener('pointercancel', handleCancel, true);
    }

    function handleMove(moveEvent: PointerEvent) {
      if (finished || moveEvent.pointerId !== pointerId) return;
      lastX = moveEvent.clientX;
      lastY = moveEvent.clientY;

      if (!dragging) {
        if (Math.hypot(lastX - startX, lastY - startY) < 8) return;
        dragging = true;
        setDraggingComponent(kind);
      }

      if (moveEvent.cancelable) moveEvent.preventDefault();
      setGhost({
        kind,
        x: lastX,
        y: lastY,
        overCanvas: isPointOverCanvas(lastX, lastY),
      });
    }

    function handleUp(upEvent: PointerEvent) {
      if (finished || upEvent.pointerId !== pointerId) return;
      finished = true;
      cleanup();

      if (!dragging) return;

      suppressClick.current = true;
      window.setTimeout(() => {
        suppressClick.current = false;
      }, 400);

      setDraggingComponent(null);
      setGhost(null);

      const x = lastX;
      const y = lastY;
      if (isPointOverCanvas(x, y)) {
        requestDropAtScreen(kind, x, y);
      } else {
        log('warning', 'Suelta el componente dentro del lienzo para añadirlo.');
      }
    }

    function handleCancel(cancelEvent: PointerEvent) {
      if (finished || cancelEvent.pointerId !== pointerId) return;
      finished = true;
      cleanup();
      setDraggingComponent(null);
      setGhost(null);
    }

    window.addEventListener('pointermove', handleMove, { passive: false, capture: true });
    window.addEventListener('pointerup', handleUp, true);
    window.addEventListener('pointercancel', handleCancel, true);
  };

  return (
    <aside
      className={`flex h-full shrink-0 flex-col border-r border-slate-800 bg-slate-900/40 ${
        compact ? 'w-20 min-[400px]:w-24' : 'w-full md:w-60'
      }`}
    >
      {compact ? (
        <div className="border-b border-slate-800 px-1 py-2">
          <p className="text-center text-[9px] font-semibold uppercase tracking-wider text-slate-500">
            Arrastra →
          </p>
          <div className="relative mt-1.5">
            <Search className="pointer-events-none absolute left-1 top-1/2 size-3 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar"
              aria-label="Buscar componente por nombre"
              className="w-full rounded border border-slate-800 bg-slate-950 py-1 pl-5 pr-1 text-[9px] text-slate-200 outline-none transition placeholder:text-slate-600 focus:border-emerald-500/50"
            />
          </div>
        </div>
      ) : (
        <div className="border-b border-slate-800 px-4 py-3">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Biblioteca
          </h2>
          <div className="relative mt-2">
            <Search className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar componente"
              aria-label="Buscar componente por nombre"
              className="w-full rounded-md border border-slate-800 bg-slate-950 py-1.5 pl-7 pr-7 text-[11px] text-slate-200 outline-none transition placeholder:text-slate-600 focus:border-emerald-500/50"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Limpiar búsqueda"
                className="absolute right-1.5 top-1/2 grid size-4 -translate-y-1/2 place-items-center rounded text-slate-500 transition hover:text-slate-200"
              >
                <X className="size-3" />
              </button>
            )}
          </div>
          <p className="mt-1 text-[10px] text-slate-600">
            {visibleComponents.length} de {COMPONENT_CATALOG.length} componentes
          </p>
        </div>
      )}

      <div
        ref={listRef}
        className={`flex-1 overflow-y-auto ${compact ? 'space-y-1 p-1' : 'space-y-2 p-3'}`}
      >
        {visibleComponents.map(({ kind, name, spec }) => {
          const Symbol = COMPONENT_SYMBOLS[kind];
          return (
            <div
              key={kind}
              data-component-kind={kind}
              draggable={!compact}
              onPointerDown={(event) => startPenDrag(kind, event)}
              onClick={() => {
                if (suppressClick.current) {
                  suppressClick.current = false;
                  return;
                }
                addAtCanvas(kind);
              }}
              onDragStart={(event) => {
                draggingHtml5.current = true;
                onInteract?.();
                event.dataTransfer.setData(COMPONENT_MIME, kind);
                event.dataTransfer.effectAllowed = 'copy';
              }}
              onDragEnd={() => {
                window.setTimeout(() => {
                  draggingHtml5.current = false;
                }, 150);
              }}
              onContextMenu={(event) => event.preventDefault()}
              role="button"
              tabIndex={0}
              aria-label={`Añadir ${name} al lienzo`}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault();
                  addAtCanvas(kind);
                }
              }}
              title="Arrastra o toca para añadir este componente al lienzo"
              className={
                compact
                  ? 'flex touch-pan-y select-none flex-col items-center gap-0.5 rounded-lg border border-slate-800 bg-slate-900 p-1 text-center transition hover:border-emerald-500/40 hover:bg-slate-800/60 active:cursor-grabbing'
                  : 'flex cursor-grab select-none items-center gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3 transition hover:border-emerald-500/40 hover:bg-slate-800/60 active:cursor-grabbing'
              }
            >
              <div
                className={`grid shrink-0 place-items-center rounded-md bg-slate-950 text-emerald-400 ring-1 ring-slate-800 ${
                  compact ? 'size-8' : 'size-10'
                }`}
              >
                <Symbol />
              </div>
              <div className="min-w-0">
                <p
                  className={
                    compact
                      ? 'text-[8px] font-medium leading-tight text-slate-300'
                      : 'truncate text-xs font-medium text-slate-200'
                  }
                >
                  {name}
                </p>
                {!compact && (
                  <p className="mt-0.5 truncate text-[11px] text-slate-500">{spec}</p>
                )}
              </div>
            </div>
          );
        })}

        {visibleComponents.length === 0 && (
          <p className="px-2 py-6 text-center text-[11px] leading-relaxed text-slate-500">
            Sin resultados para «{query.trim()}».
          </p>
        )}
      </div>

      {!compact && (
        <p className="border-t border-slate-800 p-3 text-[11px] leading-relaxed text-slate-600">
          Arrastra un componente al lienzo o tócalo para añadirlo. Doble clic sobre un valor
          (resistencia, batería, fuente o agua) para cambiarlo y clic en el estado de un interruptor
          para abrirlo o cerrarlo.
        </p>
      )}

      {ghost && (() => {
        const definition = COMPONENT_BY_KIND[ghost.kind];
        const GhostSymbol = COMPONENT_SYMBOLS[ghost.kind];
        return (
          <div
            className={`pointer-events-none fixed z-50 flex -translate-x-1/2 -translate-y-[130%] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium shadow-xl ${
              ghost.overCanvas
                ? 'border-emerald-400/60 bg-slate-900/95 text-emerald-300'
                : 'border-slate-700 bg-slate-900/90 text-slate-300'
            }`}
            style={{ left: ghost.x, top: ghost.y }}
          >
            <span className="text-emerald-400">
              <GhostSymbol />
            </span>
            {definition.name}
          </div>
        );
      })()}
    </aside>
  );
}
