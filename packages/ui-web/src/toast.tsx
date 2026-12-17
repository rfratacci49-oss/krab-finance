"use client";

import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { cn } from "./cn";
import { X } from "./icons";

export interface ToastOptions {
  message: string;
  tone?: "default" | "error" | "success";
  action?: { label: string; onClick: () => void };
  /** Durée d'affichage en ms (défaut 5 s ; 10 s conseillé pour une annulation). */
  duration?: number;
}

interface ToastItem extends ToastOptions {
  id: number;
}

const ToastContext = createContext<((t: ToastOptions) => void) | null>(null);

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast doit être utilisé dans <ToastProvider>");
  return ctx;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);
  const show = useCallback((t: ToastOptions) => {
    const id = nextId.current++;
    setItems((l) => [...l.slice(-2), { ...t, id }]);
  }, []);
  const value = useMemo(() => show, [show]);

  const errors = items.filter((t) => t.tone === "error");
  const others = items.filter((t) => t.tone !== "error");

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center px-4 md:bottom-6">
        {/* Régions distinctes : les erreurs sont annoncées immédiatement (alert), le reste poliment. */}
        <div role="alert" className="flex w-full flex-col items-center gap-2 not-empty:mb-2">
          {errors.map((t) => (
            <Toast key={t.id} item={t} onDismiss={dismiss} />
          ))}
        </div>
        <div role="status" aria-live="polite" className="flex w-full flex-col items-center gap-2">
          {others.map((t) => (
            <Toast key={t.id} item={t} onDismiss={dismiss} />
          ))}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  // Temps restant conservé entre deux pauses (survol ou focus) : WCAG 2.2.1.
  const remaining = useRef(item.duration ?? 5000);

  useEffect(() => {
    if (paused) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => onDismiss(item.id), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt));
    };
  }, [paused, item.id, onDismiss]);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      className={cn(
        "pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl border px-4 py-3 text-sm shadow-lg",
        "border-border bg-fg text-bg",
        item.tone === "error" && "border-danger bg-danger text-danger-fg",
      )}
    >
      <p className="flex-1">{item.message}</p>
      {item.action ? (
        <button
          type="button"
          className="inline-flex min-h-11 items-center rounded-md px-3 py-1 font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-current md:min-h-0 md:px-2"
          onClick={() => {
            item.action!.onClick();
            onDismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      ) : null}
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        className="grid size-11 place-items-center rounded-md opacity-70 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-current md:size-7"
        aria-label="Fermer la notification"
      >
        <X className="size-4" />
      </button>
    </div>
  );
}
