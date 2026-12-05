import { useEffect, useState } from "react";
import { X, RefreshCw } from "lucide-react";
import { fetchUsage } from "../lib/authApi.js";

const when = (iso) => (iso ? new Date(iso).toLocaleString() : "—");

// Just enough to tell phone from laptop; the raw string is in the tooltip.
function deviceLabel(ua = "") {
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return [browser, os].filter(Boolean).join(" · ") || "Unknown";
}

export function UsageModal({ onClose }) {
  const [state, setState] = useState({ loading: true, error: "", data: null });

  const load = () => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    fetchUsage()
      .then((data) => setState({ loading: false, error: "", data }))
      .catch((err) => setState({ loading: false, error: err.message, data: null }));
  };

  useEffect(load, []);

  const { data } = state;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="card w-full max-w-4xl max-h-[88vh] flex flex-col gap-4 p-4 sm:p-6">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-xl font-black text-white">Sign-in Activity</h2>
            <p className="text-xs text-slate-400">Who has signed in, and who tried to and was turned away (last 90 days).</p>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={load} className="text-slate-400 hover:text-white" title="Refresh"><RefreshCw size={16} className={state.loading ? "animate-spin" : ""} /></button>
            <button onClick={onClose} className="text-slate-400 hover:text-white"><X size={20} /></button>
          </div>
        </div>

        {state.error && <p className="text-sm text-red-300">{state.error}</p>}

        {data && (
          <div className="overflow-y-auto flex flex-col gap-6">
            {data.deniedRecent > 0 && (
              <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5">
                {data.deniedRecent} recent sign-in attempt{data.deniedRecent === 1 ? "" : "s"} from accounts that aren't approved.
              </p>
            )}

            <section>
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">People</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[560px]">
                  <thead>
                    <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/10">
                      <th className="pb-2">Account</th><th className="pb-2">First seen</th><th className="pb-2">Last seen</th>
                      <th className="pb-2 text-right">Visits</th><th className="pb-2 text-right">Sign-ins</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.users.map((u) => (
                      <tr key={u.email} className="border-t border-white/5">
                        <td className="py-1.5 pr-3 text-white">{u.email}</td>
                        <td className="py-1.5 pr-3 text-xs text-slate-400">{when(u.firstSeen)}</td>
                        <td className="py-1.5 pr-3 text-xs text-slate-300">{when(u.lastSeen)}</td>
                        <td className="py-1.5 pr-3 text-right font-bold text-white">{u.visits}</td>
                        <td className="py-1.5 text-right font-bold text-white">{u.logins}</td>
                      </tr>
                    ))}
                    {data.users.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-xs text-slate-500">No one yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>

            <section>
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">Recent sign-ins</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[560px]">
                  <thead>
                    <tr className="text-left text-[10px] uppercase tracking-wider text-slate-500 border-b border-white/10">
                      <th className="pb-2">When</th><th className="pb-2">Result</th><th className="pb-2">Account</th><th className="pb-2">Where</th><th className="pb-2">Device</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.events.map((e, i) => (
                      <tr key={`${e.at}-${i}`} className="border-t border-white/5">
                        <td className="py-1.5 pr-3 text-xs text-slate-300 whitespace-nowrap">{when(e.at)}</td>
                        <td className="py-1.5 pr-3">
                          <span className={`text-xs font-bold rounded-full px-2 py-0.5 border ${e.type === "login" ? "bg-green-500/15 text-green-300 border-green-500/30" : "bg-red-500/15 text-red-300 border-red-500/30"}`}>
                            {e.type === "login" ? "signed in" : "turned away"}
                          </span>
                        </td>
                        <td className="py-1.5 pr-3 text-white">{e.email}</td>
                        <td className="py-1.5 pr-3 text-xs text-slate-400">{[e.city, e.country].filter(Boolean).join(", ") || "—"}</td>
                        <td className="py-1.5 text-xs text-slate-400" title={e.userAgent}>{deviceLabel(e.userAgent)}</td>
                      </tr>
                    ))}
                    {data.events.length === 0 && <tr><td colSpan={5} className="py-4 text-center text-xs text-slate-500">No sign-ins recorded yet.</td></tr>}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
