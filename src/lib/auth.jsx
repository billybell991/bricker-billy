import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { fetchMe, postLogout } from "./authApi.js";
import { migrateLocalRebrickableKey } from "./rebrickable.js";

const AuthContext = createContext(null);

/** { user: { email, isAdmin }, signOut } for anything rendered inside <AuthGate>. */
export const useAuth = () => useContext(AuthContext);

// The server only ever serves the app to a signed-in account. If the session has expired while the tab was
// open, the next check fails and we go to the sign-in page. Nothing renders until the server confirms the session.
export function AuthGate({ children }) {
  const [state, setState] = useState({ status: "loading", user: null, error: "" });

  const load = useCallback(async () => {
    setState({ status: "loading", user: null, error: "" });
    try {
      const user = await fetchMe();
      if (!user) {
        window.location.replace("/login");
        return;
      }
      setState({ status: "signedIn", user, error: "" });
      if (user.isAdmin) migrateLocalRebrickableKey();
    } catch (err) {
      setState({ status: "error", user: null, error: err.message || "Could not reach the server." });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const signOut = useCallback(async () => {
    await postLogout();
    window.location.replace("/login");
  }, []);

  if (state.status === "signedIn") {
    return <AuthContext.Provider value={{ user: state.user, signOut }}>{children}</AuthContext.Provider>;
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      {state.status === "error" ? (
        <div className="card p-8 max-w-sm w-full text-center space-y-4">
          <p className="text-sm text-red-300" role="alert">{state.error}</p>
          <button onClick={load} className="bg-lego-blue hover:bg-blue-600 text-white font-bold py-3 px-6 rounded-xl w-full transition-colors">
            Try again
          </button>
        </div>
      ) : (
        <img src="/logo.png" alt="" className="w-24 h-24 object-contain animate-pulse" />
      )}
    </div>
  );
}
