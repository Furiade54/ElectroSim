import { useEffect, useRef } from 'react';
import { CircleCheck, CircleX, Info, Triangle } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useEditorStore } from '../../store/editor-store';
import type { ConsoleLevel } from '../../types';

const LEVEL_META: Record<ConsoleLevel, { Icon: LucideIcon; className: string }> = {
  info: { Icon: Info, className: 'text-slate-400' },
  success: { Icon: CircleCheck, className: 'text-emerald-400' },
  warning: { Icon: Triangle, className: 'text-amber-400' },
  error: { Icon: CircleX, className: 'text-red-400' },
};

function formatTime(date: Date) {
  return date.toLocaleTimeString('es-ES', { hour12: false });
}

export function SimulationConsole() {
  const messages = useEditorStore((state) => state.messages);
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length]);

  return (
    <div ref={scrollRef} className="h-full overflow-y-auto px-4 py-2">
      {messages.length === 0 ? (
        <p className="py-3 text-center font-mono text-[11px] text-slate-600">
          Sin mensajes. Presiona PLAY para ejecutar la simulación.
        </p>
      ) : (
        <ul className="space-y-1">
          {messages.map((message) => {
            const { Icon, className } = LEVEL_META[message.level];
            return (
              <li key={message.id} className="flex items-start gap-2 font-mono text-[11px] leading-5">
                <span className="shrink-0 text-slate-600">[{formatTime(message.timestamp)}]</span>
                <Icon className={`mt-0.5 size-3.5 shrink-0 ${className}`} />
                <span className="text-slate-300">{message.message}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
