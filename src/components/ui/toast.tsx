"use client";

import { AlertCircle, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

export type ToastAction = { label: string; onClick: () => void };
export type ToastInput = { title: string; message?: string; tips?: string[]; action?: ToastAction };
type ToastItem = ToastInput & { id: number };

const TOAST_MS = 10_000;
const MAX_TOASTS = 3;

/** Toast sederhana per halaman: `push` menampilkan, hilang sendiri setelah ~10 detik (atau ditutup). */
export function useToasts() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const timers = useRef(new Map<number, number>());

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
    const timer = timers.current.get(id);
    if (timer) window.clearTimeout(timer);
    timers.current.delete(id);
  }, []);

  const push = useCallback(
    (toast: ToastInput) => {
      const id = ++seq.current;
      setToasts((prev) => [{ ...toast, id }, ...prev].slice(0, MAX_TOASTS));
      timers.current.set(id, window.setTimeout(() => dismiss(id), TOAST_MS));
    },
    [dismiss],
  );

  useEffect(() => {
    const map = timers.current;
    return () => map.forEach((t) => window.clearTimeout(t));
  }, []);

  return { toasts, push, dismiss };
}

export function ToastStack({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const newest = toasts[0]?.id ?? 0;
  // Popover "manual" = top layer browser: toast tetap di ATAS <dialog> modal yang terbuka (z-index tidak bisa).
  // Ditampilkan ulang tiap ada toast baru supaya berada di atas dialog yang dibuka belakangan.
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof el.showPopover !== "function") return;
    try {
      if (el.matches(":popover-open")) el.hidePopover();
      if (newest) el.showPopover();
    } catch {
      /* browser lama tanpa Popover API: tetap tampil sebagai elemen fixed biasa */
    }
  }, [newest]);

  return (
    <div
      ref={ref}
      popover="manual"
      aria-live="assertive"
      className="pointer-events-none fixed inset-x-3 top-3 bottom-auto z-[70] m-0 flex w-auto flex-col gap-2 overflow-visible border-0 bg-transparent p-0 [&:not(:popover-open)]:flex sm:inset-x-auto sm:right-4 sm:left-auto sm:top-4 sm:w-[380px]"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role="alert"
          data-testid="toast"
          className="pointer-events-auto flex gap-3 rounded-xl border border-[#f6cfca] bg-surface p-4 text-sm shadow-[0_10px_30px_-12px_rgba(16,24,40,0.35)] motion-safe:animate-[fadein_.2s_ease-out]"
        >
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-bad" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-ink">{t.title}</p>
            {t.message && <p className="mt-0.5 break-words text-ink-2">{t.message}</p>}
            {t.tips && t.tips.length > 0 && (
              <ul className="mt-2 list-disc space-y-0.5 pl-4 text-[12.5px] text-ink-3">
                {t.tips.map((tip) => <li key={tip}>{tip}</li>)}
              </ul>
            )}
            {t.action && (
              <button
                type="button"
                onClick={() => {
                  t.action!.onClick();
                  onDismiss(t.id);
                }}
                className="mt-3 inline-flex items-center rounded-lg bg-navy px-3 py-1.5 text-[13px] font-medium text-white hover:bg-navy/90"
              >
                {t.action.label}
              </button>
            )}
          </div>
          <button type="button" onClick={() => onDismiss(t.id)} aria-label="Tutup notifikasi" className="-m-1 h-fit rounded-md p-1 text-ink-3 hover:bg-subtle hover:text-ink">
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
