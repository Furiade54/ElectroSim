import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { MousePointer2, SlidersHorizontal, Terminal, X } from 'lucide-react';
import { ReactFlowProvider } from '@xyflow/react';
import { ComponentLibrary } from '../components/library/ComponentLibrary';
import { CircuitCanvas } from '../components/editor/CircuitCanvas';
import { PropertiesPanel } from '../components/properties/PropertiesPanel';
import { BottomPanel } from './layout/BottomPanel';
import { TopBar } from './layout/TopBar';

type MobilePanel = 'properties' | 'console';

const MOBILE_PANEL_TITLES: Record<MobilePanel, string> = {
  properties: 'Propiedades',
  console: 'Consola y conexiones',
};

const MOBILE_QUERY = '(max-width: 767px), (pointer: coarse)';

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(MOBILE_QUERY).matches,
  );

  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const handleChange = (event: MediaQueryListEvent) => setIsMobile(event.matches);
    query.addEventListener('change', handleChange);
    return () => query.removeEventListener('change', handleChange);
  }, []);

  return isMobile;
}

function MobileTab({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex h-14 flex-col items-center justify-center gap-1 text-[10px] font-medium transition ${
        active ? 'text-emerald-300' : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {children}
      {label}
    </button>
  );
}

export function App() {
  return (
    <ReactFlowProvider>
      <AppLayout />
    </ReactFlowProvider>
  );
}

function AppLayout() {
  const isMobile = useIsMobile();
  const [mobilePanel, setMobilePanel] = useState<MobilePanel | null>(null);

  if (isMobile) {
    return (
      <div className="flex h-full flex-col overflow-hidden bg-slate-950 text-slate-100">
        <TopBar />
        <div className="flex min-h-0 flex-1">
          <ComponentLibrary compact onInteract={() => setMobilePanel(null)} />
          <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-slate-950">
            <CircuitCanvas />

            {mobilePanel && (
              <div className="absolute inset-0 z-20 flex flex-col bg-slate-900">
                <div className="flex h-11 shrink-0 items-center justify-between border-b border-slate-800 px-3">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    {MOBILE_PANEL_TITLES[mobilePanel]}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMobilePanel(null)}
                    aria-label="Cerrar panel"
                    className="grid size-8 place-items-center rounded-md text-slate-400 transition hover:bg-slate-800 hover:text-slate-200"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                <div className="min-h-0 flex-1 overflow-hidden">
                  {mobilePanel === 'properties' && <PropertiesPanel />}
                  {mobilePanel === 'console' && <BottomPanel />}
                </div>
              </div>
            )}
          </main>
        </div>

        <nav
          aria-label="Paneles"
          className="grid shrink-0 grid-cols-3 border-t border-slate-800 bg-slate-900/70 pb-[env(safe-area-inset-bottom)]"
        >
          <MobileTab
            active={mobilePanel === null}
            label="Lienzo"
            onClick={() => setMobilePanel(null)}
          >
            <MousePointer2 className="size-5" />
          </MobileTab>
          <MobileTab
            active={mobilePanel === 'properties'}
            label="Propiedades"
            onClick={() => setMobilePanel('properties')}
          >
            <SlidersHorizontal className="size-5" />
          </MobileTab>
          <MobileTab
            active={mobilePanel === 'console'}
            label="Consola"
            onClick={() => setMobilePanel('console')}
          >
            <Terminal className="size-5" />
          </MobileTab>
        </nav>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-950 text-slate-100">
      <TopBar />
      <div className="flex min-h-0 flex-1">
        <ComponentLibrary />
        <main className="relative min-h-0 min-w-0 flex-1 overflow-hidden bg-slate-950">
          <CircuitCanvas />
        </main>
        <PropertiesPanel />
      </div>
      <BottomPanel />
    </div>
  );
}
