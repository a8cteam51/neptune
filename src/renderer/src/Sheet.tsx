import { useEffect, useId, useRef, type ReactNode } from 'react';

/** A sheet over the window: it keeps the rest out of reach until it closes, and Escape asks to close it.
 *  Return goes to the button marked data-default, as on a Mac, or else to the first control. */
export function Sheet({ open, title, onClose, className = '', children }: { open: boolean; title: string; onClose(): void; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) { dialog.showModal(); dialog.querySelector<HTMLElement>('[data-default]')?.focus(); }
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`sheet ${className}`} aria-labelledby={id} onCancel={(event) => { event.preventDefault(); onClose(); }}>
      {open && <><h2 id={id}>{title}</h2>{children}</>}
    </dialog>
  );
}
