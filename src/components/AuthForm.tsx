"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, savedLogins, saveLogin, forgetLogin, toast, type SavedLogin } from "@/lib/client";
import { Icon, Mark } from "./Icon";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") || "/market";
  const [saved, setSaved] = useState<SavedLogin[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState({
    username: "",
    password: "",
    displayName: "",
    studentId: "",
    course: "",
    startingBalance: "1000000",
    startDate: new Date().toISOString().slice(0, 10),
    remember: true,
    rememberDevice: true,
  });
  useEffect(() => setSaved(savedLogins()), []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const body =
        mode === "login"
          ? { username: f.username, password: f.password, remember: f.remember, rememberDevice: f.rememberDevice }
          : {
              username: f.username,
              password: f.password,
              displayName: f.displayName || f.username,
              studentId: f.studentId || null,
              course: f.course || null,
              startingBalance: Number(f.startingBalance.replace(/,/g, "")) || undefined,
              startDate: f.startDate,
              remember: f.remember,
              rememberDevice: f.rememberDevice,
            };
      const r = await api<{ deviceToken: string | null; user: { username: string; displayName: string } }>(`/api/auth/${mode}`, { body });
      if (r.deviceToken) saveLogin({ username: r.user.username, displayName: r.user.displayName, token: r.deviceToken, savedAt: new Date().toISOString() });
      router.replace(next);
      router.refresh();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function quick(s: SavedLogin) {
    setBusy(true);
    try {
      await api("/api/auth/quick", { body: { token: s.token } });
      router.replace(next);
      router.refresh();
    } catch (e) {
      forgetLogin(s.username);
      setSaved(savedLogins());
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-rail p-10 text-rail-ink lg:flex">
        <div className="flex items-center gap-3 text-white">
          <Mark size={40} />
          <span className="fig text-3xl font-semibold">Stock Kini</span>
        </div>
        <div className="max-w-md">
          <p className="fig text-[2.6rem] font-semibold leading-[1.05] text-white">Trade the Dhaka Stock Exchange with real prices and practice money.</p>
          <p className="mt-5 text-lg leading-relaxed">
            Every order keeps your reasoning, the chart you looked at and the indicators of that moment, so the end-of-semester report writes itself.
          </p>
        </div>
        <ul className="grid grid-cols-3 gap-4 border-t border-white/15 pt-6 text-sm">
          <li><span className="fig block text-2xl text-accent">T+2</span>settlement, like DSE</li>
          <li><span className="fig block text-2xl text-accent">±10%</span>circuit breaker bands</li>
          <li><span className="fig block text-2xl text-accent">12</span>forecasting models</li>
        </ul>
      </aside>

      <main className="flex items-center justify-center px-5 py-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Mark size={34} />
            <span className="fig text-2xl font-semibold">Stock Kini</span>
          </div>
          <h1 className="text-3xl">{mode === "login" ? "Sign in" : "Create your account"}</h1>
          <p className="mt-1 text-muted">
            {mode === "login" ? (
              <>New here? <Link className="font-bold text-ink underline decoration-accent decoration-2 underline-offset-4" href={`/register?next=${encodeURIComponent(next)}`}>Create an account</Link></>
            ) : (
              <>Already registered? <Link className="font-bold text-ink underline decoration-accent decoration-2 underline-offset-4" href={`/login?next=${encodeURIComponent(next)}`}>Sign in</Link></>
            )}
          </p>

          {mode === "login" && saved.length > 0 && (
            <div className="mt-6">
              <p className="label">Saved on this device</p>
              <div className="flex flex-col gap-2">
                {saved.map((s) => (
                  <div key={s.username} className="flex items-center gap-2">
                    <button type="button" disabled={busy} onClick={() => quick(s)} className="panel flex flex-1 items-center gap-3 px-3 py-2.5 text-left hover:border-accent">
                      <span className="fig grid h-9 w-9 place-items-center rounded-full bg-accent-soft font-bold text-accent-ink">{s.displayName.slice(0, 1).toUpperCase()}</span>
                      <span className="flex-1">
                        <span className="block font-bold">{s.displayName}</span>
                        <span className="hint">@{s.username} · one tap to continue</span>
                      </span>
                      <Icon name="forward" />
                    </button>
                    <button type="button" className="btn btn-ghost btn-icon" title="Remove from this device" onClick={() => { forgetLogin(s.username); setSaved(savedLogins()); }}>
                      <Icon name="close" />
                    </button>
                  </div>
                ))}
              </div>
              <div className="my-6 flex items-center gap-3 text-sm text-muted"><span className="h-px flex-1 bg-line" />or sign in with a password<span className="h-px flex-1 bg-line" /></div>
            </div>
          )}

          <form onSubmit={submit} className="mt-6 flex flex-col gap-4">
            {mode === "register" && (
              <div>
                <label className="label" htmlFor="dn">Your name</label>
                <input id="dn" className="input" value={f.displayName} onChange={set("displayName")} required autoComplete="name" />
              </div>
            )}
            <div>
              <label className="label" htmlFor="un">Username</label>
              <input id="un" className="input" value={f.username} onChange={set("username")} required autoComplete="username" autoCapitalize="none" />
            </div>
            <div>
              <label className="label" htmlFor="pw">Password</label>
              <input id="pw" type="password" className="input" value={f.password} onChange={set("password")} required minLength={mode === "register" ? 6 : 1} autoComplete={mode === "login" ? "current-password" : "new-password"} />
            </div>
            {mode === "register" && (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="sid">Student ID <span className="font-normal">(optional)</span></label>
                    <input id="sid" className="input" value={f.studentId} onChange={set("studentId")} />
                  </div>
                  <div>
                    <label className="label" htmlFor="crs">Course <span className="font-normal">(optional)</span></label>
                    <input id="crs" className="input" value={f.course} onChange={set("course")} placeholder="FIN 302" />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="label" htmlFor="bal">Starting balance (৳)</label>
                    <input id="bal" inputMode="numeric" className="input fig" value={f.startingBalance} onChange={set("startingBalance")} />
                  </div>
                  <div>
                    <label className="label" htmlFor="sd">Portfolio start date</label>
                    <input id="sd" type="date" className="input" value={f.startDate} onChange={set("startDate")} max={new Date().toISOString().slice(0, 10)} />
                  </div>
                </div>
                <p className="hint -mt-2">Use the amount your instructor gave you. Set the start date to the first day of the assignment if you want to record trades from earlier sessions at their closing prices.</p>
              </>
            )}
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.remember} onChange={set("remember")} className="h-4 w-4 accent-[var(--accent)]" />
              Keep me signed in for 30 days
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.rememberDevice} onChange={set("rememberDevice")} className="h-4 w-4 accent-[var(--accent)]" />
              Save this account for one-tap login on this device
            </label>
            {err && (
              <p role="alert" className="flex items-start gap-2 rounded-md bg-down-soft px-3 py-2 text-sm text-down">
                <Icon name="warning" className="mt-0.5 shrink-0" />
                {err}
              </p>
            )}
            <button className="btn btn-primary h-11 text-base" disabled={busy}>
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
