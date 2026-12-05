import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { SignIn } from "../components/SignIn.jsx";
import { fetchMe, postGoogleCredential, postLogout } from "./authApi.js";

const AuthContext = createContext(null);

/** { user: { email, isAdmin }, signOut } for anything rendered inside <AuthGate>. */
export const useAuth = () => useContext(AuthContext);

// Nothing in the dashboard (or its data) is requested until sign-in succeeds: children only mount
// once the server has confirmed the session, so the app itself never deals with a signed-out state.
export function AuthGate({ children }) {
  const [state, setState] = useState({ status: "loading", user: null, error: "" });

  const load = useCallback(async () => {
    setState({ status: "loading", user: null, error: "" });
    try {
      const user = await fetchMe();
      setState({ status: user ? "signedIn" : "signedOut", user, error: "" });
    } catch (err) {
      setState({ status: "error", user: null, error: err.message || "Could not reach the sign-in service." });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const signInWithGoogle = useCallback(async (credential) => {
    await postGoogleCredential(credential);
    await load();
  }, [load]);

  const signOut = useCallback(async () => {
    await postLogout();
    setState({ status: "signedOut", user: null, error: "" });
  }, []);

  if (state.status === "signedIn") {
    return <AuthContext.Provider value={{ user: state.user, signOut }}>{children}</AuthContext.Provider>;
  }
  return <SignIn status={state.status} error={state.error} onSignIn={signInWithGoogle} onRetry={load} />;
}
