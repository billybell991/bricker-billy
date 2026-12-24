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

/** const { askName, nameDialog } = usePrompt(); askName({ title, value, okLabel }, (text) => ...); render {nameDialog}. */
export function usePrompt() {
  const [pending, setPending] = useState(null);
  const askName = useCallback((options, onOk) => setPending({ ...options, onOk }), []);
  const close = () => setPending(null);
  const nameDialog = pending
    ? createPortal(
        <NameForm
          key={pending.title}
          {...pending}
          onCancel={close}
          onSubmit={(text) => {
            const { onOk } = pending;
            close();
            onOk(text);
          }}
        />,
        document.body
      )
    : null;
  return { askName, nameDialog };
}

function NameForm({ title, message, value = "", okLabel = "Save", placeholder = "", onSubmit, onCancel }) {
  const [text, setText] = useState(value);
  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4" onClick={(e) => e.target === e.currentTarget && onCancel()}>
      <form
        className="card w-full max-w-sm flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) onSubmit(text);
        }}
      >
        <div>
          <h3 className="text-lg font-black text-white">{title}</h3>
          {message && <p className="text-sm text-slate-300 mt-1">{message}</p>}
        </div>
        <input
          autoFocus
          value={text}
          maxLength={40}
          onChange={(e) => setText(e.target.value)}
          placeholder={placeholder}
          className="bg-lego-accent/30 border border-white/10 text-white text-base rounded-xl px-3 min-h-[52px] focus:outline-none focus:ring-1 focus:ring-lego-blue placeholder-slate-600"
        />
        <div className="grid grid-cols-2 gap-3">
          <button type="button" onClick={onCancel} className="min-h-[52px] rounded-xl bg-lego-accent/40 border border-white/15 text-white font-bold text-base hover:bg-white/10">
            Cancel
          </button>
          <button type="submit" disabled={!text.trim()} className="min-h-[52px] rounded-xl bg-lego-blue hover:bg-blue-600 disabled:opacity-40 text-white font-bold text-base">
            {okLabel}
          </button>
        </div>
      </form>
    </div>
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
