import { useEffect, useRef, useState } from "react";
import { fetchAuthConfig } from "../lib/authApi.js";

const GSI_SRC = "https://accounts.google.com/gsi/client";

function loadGoogleScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GSI_SRC}"]`);
    const script = existing ?? Object.assign(document.createElement("script"), { src: GSI_SRC, async: true });
    script.addEventListener("load", () => resolve());
    script.addEventListener("error", () => reject(new Error("Could not load Google sign-in. Check your connection and try again.")));
    if (!existing) document.head.appendChild(script);
  });
}

function GoogleButton({ onCredential, onError }) {
  const button = useRef(null);
  const handlers = useRef({ onCredential, onError });
  handlers.current = { onCredential, onError };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { clientId } = await fetchAuthConfig();
        if (!clientId) throw new Error("Sign-in has not been set up yet.");
        await loadGoogleScript();
        if (cancelled || !button.current || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          ux_mode: "popup",
          callback: ({ credential }) => handlers.current.onCredential(credential),
        });
        window.google.accounts.id.renderButton(button.current, {
          type: "standard",
          theme: "filled_black",
          size: "large",
          shape: "pill",
          text: "continue_with",
          logo_alignment: "left",
          width: 300,
        });
      } catch (err) {
        if (!cancelled) handlers.current.onError(err.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return <div ref={button} className="flex justify-center min-h-[44px]" />;
}

export function SignIn({ status, error, onSignIn, onRetry }) {
  const [signInError, setSignInError] = useState("");
  const [busy, setBusy] = useState(false);

  if (status === "loading") {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <img src="/zombie-cap.jpg" alt="" className="w-20 h-20 object-contain animate-pulse" />
      </div>
    );
  }

  const shownError = signInError || error;

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card p-8 max-w-sm w-full text-center space-y-6">
        <img src="/zombie-cap.jpg" alt="Bricker Billy" className="w-24 h-24 mx-auto object-contain rounded-full shadow-lg" />
        <div>
          <h1 className="text-xl font-black text-white mb-2">Bricker Billy</h1>
          <p className="text-sm text-slate-400">Sign in with Google to view the dashboard.</p>
        </div>

        {status === "error" ? (
          <button onClick={onRetry} className="bg-lego-blue hover:bg-blue-600 text-white font-bold py-3 px-6 rounded-xl w-full transition-colors">
            Try again
          </button>
        ) : busy ? (
          <p className="text-sm text-slate-300 animate-pulse" role="status">Signing you in…</p>
        ) : (
          <GoogleButton
            onCredential={(credential) => {
              setBusy(true);
              setSignInError("");
              onSignIn(credential).catch((err) => {
                setSignInError(err.message);
                setBusy(false);
              });
            }}
            onError={setSignInError}
          />
        )}

        {shownError && <p className="text-sm text-red-300" role="alert">{shownError}</p>}
        <p className="text-[11px] text-slate-500">Private dashboard. Only approved accounts can sign in.</p>
      </div>
    </div>
  );
}
