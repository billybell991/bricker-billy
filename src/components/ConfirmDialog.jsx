import { useCallback, useState } from "react";
import { createPortal } from "react-dom";

/** A Yes/No box with big buttons that sit well above the page so a stray tap can't remove anything. */
export function ConfirmDialog({ title = "Are you sure?", message, yesLabel = "Yes, remove", noLabel = "No, keep it", onYes, onNo }) {
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={(e) => e.target === e.currentTarget && onNo()}>
      <div role="alertdialog" aria-modal="true" aria-label={title} className="card w-full max-w-sm flex flex-col gap-4 p-5">
        <div>
          <h3 className="text-lg font-black text-white">{title}</h3>
          {message && <p className="text-sm text-slate-300 mt-1">{message}</p>}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button type="button" autoFocus onClick={onNo} className="min-h-[52px] rounded-xl bg-lego-accent/40 border border-white/15 text-white font-bold text-base hover:bg-white/10">
            {noLabel}
          </button>
          <button type="button" onClick={onYes} className="min-h-[52px] rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-base">
            {yesLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** const { ask, dialog } = useConfirm(); ask({ message }, () => remove()); render {dialog} somewhere in the component. */
export function useConfirm() {
  const [pending, setPending] = useState(null);
  const ask = useCallback((options, onYes) => setPending({ ...options, onYes }), []);
  const close = () => setPending(null);
  const dialog = pending ? (
    <ConfirmDialog
      title={pending.title}
      message={pending.message}
      yesLabel={pending.yesLabel}
      noLabel={pending.noLabel}
      onNo={close}
      onYes={() => {
        const { onYes } = pending;
        close();
        onYes();
      }}
    />
  ) : null;
  return { ask, dialog };
}
