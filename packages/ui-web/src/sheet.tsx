"use client";

import { X } from "./icons";
import { type ReactNode, useEffect, useId, useRef } from "react";
import { cn } from "./cn";

const FIELD_SELECTOR =
  "input:not([type=hidden]):not([disabled]):not([type=radio]:not(:checked)), select:not([disabled]), textarea:not([disabled])";

/**
 * Panneau latéral (droite sur grand écran, plein écran sur mobile) basé sur `<dialog>` :
 * piège du focus, fermeture par Échap et restitution du focus gérés par le navigateur.
 * À l'ouverture, le focus va sur le champ marqué `data-autofocus`, sinon sur le premier champ.
 */
export function Sheet({
  open,
  onClose,
  title,
  description,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      const body = bodyRef.current;
      const target =
        body?.querySelector<HTMLElement>("[data-autofocus]") ??
        body?.querySelector<HTMLElement>(FIELD_SELECTOR);
      target?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={open && description ? descId : undefined}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // Clic sur le fond (hors du contenu) : fermeture.
        if (e.target === e.currentTarget) onClose();
      }}
      className={cn(
        "fixed inset-0 m-0 ml-auto h-dvh max-h-dvh w-full max-w-none bg-surface p-0 text-fg shadow-2xl sm:max-w-lg",
        "border-l border-border backdrop:bg-black/40 backdrop:backdrop-blur-[1px]",
        className,
      )}
    >
      {open ? (
        <div className="flex h-full flex-col">
          <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
            <div>
              <h2 id={titleId} className="text-lg font-semibold tracking-tight">
                {title}
              </h2>
              {description ? (
                <p id={descId} className="mt-0.5 text-sm text-fg-muted">
                  {description}
                </p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="grid size-11 shrink-0 place-items-center rounded-md text-fg-muted hover:bg-surface-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-primary md:size-8"
              aria-label="Fermer"
            >
              <X className="size-4" />
            </button>
          </header>
          <div ref={bodyRef} className="flex-1 overflow-y-auto px-5 pt-5">
            <div className="pb-5">{children}</div>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

/** Boîte de confirmation modale pour les actions sensibles (suppression, archivage, ajustement). */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirmer",
  tone = "danger",
  loading,
  disabled,
  onConfirm,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  tone?: "danger" | "primary";
  loading?: boolean;
  /** Désactive la confirmation sans afficher de chargement (ex. données indisponibles). */
  disabled?: boolean;
  onConfirm: () => void;
  onClose: () => void;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClose={onClose}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-xl border border-border bg-surface p-0 text-fg shadow-2xl backdrop:bg-black/40"
    >
      {open ? (
        <div className="flex flex-col gap-4 p-5">
          <div>
            <h2 id={titleId} className="text-base font-semibold">
              {title}
            </h2>
            {description ? (
              <div id={descId} className="mt-1 text-sm text-fg-muted">
                {description}
              </div>
            ) : null}
          </div>
          {children}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              Annuler
            </button>
            <button
              type="button"
              onClick={onConfirm}
              disabled={loading || disabled}
              aria-busy={loading || undefined}
              className={cn(
                "inline-flex h-10 items-center rounded-lg px-4 text-sm font-medium hover:opacity-90 disabled:opacity-50",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                tone === "danger" ? "bg-danger text-danger-fg" : "bg-primary text-primary-fg",
              )}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
