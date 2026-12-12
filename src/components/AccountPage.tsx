"use client";
import { useEffect, useState } from "react";
import { useApi, api, toast, downloadBlob, savedLogins, forgetLogin, setTheme, useTheme } from "@/lib/client";
import { mutate as globalMutate } from "swr";
import { Icon } from "./Icon";
import { Seg } from "./ui";
import { AvatarPicker } from "./AvatarPicker";
import { dateTime, n0 } from "@/lib/shared/format";
import { SectionTitle } from "./Tip";

export function AccountPage() {
  const { data: me, mutate } = useApi<{ user: any }>("/api/auth/me");
  const { data: dev, mutate: mutDev } = useApi<{ devices: any[] }>("/api/account/devices");
  const theme = useTheme();
  const [prof, setProf] = useState({ displayName: "", studentId: "", course: "" });
  const [pw, setPw] = useState({ current: "", next: "" });
  useEffect(() => {
    if (me?.user) setProf({ displayName: me.user.displayName, studentId: me.user.studentId || "", course: me.user.course || "" });
  }, [me]);

  async function saveProfile() {
    try {
      await api("/api/account/profile", { method: "PATCH", body: prof });
      toast("Profile saved.");
      mutate();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function changePw() {
    try {
      await api("/api/account/password", { body: pw });
      toast("Password changed. Saved one-tap logins were removed; sign in again on other devices.");
      setPw({ current: "", next: "" });
      mutDev();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function removeDevice(id?: number) {
    await api(`/api/account/devices${id ? `?id=${id}` : ""}`, { method: "DELETE" });
    if (!id) savedLogins().forEach((l) => forgetLogin(l.username));
    mutDev();
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-[2rem]">Account</h1>
        <p className="text-sm text-muted">Signed in as @{me?.user?.username}{me?.user?.role === "admin" ? " (superuser)" : ""}.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="panel">
          <div className="panel-head"><SectionTitle>Profile</SectionTitle></div>
          <div className="flex flex-col gap-3 p-4">
            <div><label className="label" htmlFor="pdn">Name shown on reports</label><input id="pdn" className="input" value={prof.displayName} onChange={(e) => setProf({ ...prof, displayName: e.target.value })} /></div>
            <div className="grid grid-cols-2 gap-3">
              <div><label className="label" htmlFor="psid">Student ID</label><input id="psid" className="input" value={prof.studentId} onChange={(e) => setProf({ ...prof, studentId: e.target.value })} /></div>
              <div><label className="label" htmlFor="pcr">Course</label><input id="pcr" className="input" value={prof.course} onChange={(e) => setProf({ ...prof, course: e.target.value })} /></div>
            </div>
            <div className="flex items-center gap-3">
              <button className="btn btn-primary" onClick={saveProfile}>Save profile</button>
              <span className="ml-auto text-sm text-muted">Theme</span>
              <Seg<"light" | "dark"> label="Theme" value={theme} onChange={setTheme} options={[{ v: "light", label: <><Icon name="sun" size={15} />Light</> }, { v: "dark", label: <><Icon name="moon" size={15} />Dark</> }]} />
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head"><SectionTitle>Avatar</SectionTitle></div>
          <div className="p-4">
            {me?.user && (
              <AvatarPicker
                name={me.user.displayName}
                value={me.user.avatar}
                onSave={async (v) => {
                  try {
                    await api("/api/account/avatar", { method: "PATCH", body: { avatar: v } });
                    toast("Avatar updated.");
                    mutate();
                    location.reload();
                  } catch (e) {
                    toast((e as Error).message, "error");
                  }
                }}
              />
            )}
          </div>
        </section>

        <section className="panel">
          <div className="panel-head"><SectionTitle>Password</SectionTitle></div>
          <div className="flex flex-col gap-3 p-4">
            <div><label className="label" htmlFor="cpw">Current password</label><input id="cpw" type="password" className="input" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} autoComplete="current-password" /></div>
            <div><label className="label" htmlFor="npw">New password</label><input id="npw" type="password" className="input" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} autoComplete="new-password" minLength={6} /></div>
            <button className="btn btn-primary self-start" disabled={!pw.current || pw.next.length < 6} onClick={changePw}>Change password</button>
          </div>
        </section>

        <Backups />

        <section className="panel">
          <div className="panel-head"><SectionTitle>One-tap logins</SectionTitle>{!!dev?.devices.length && <button className="btn btn-sm" onClick={() => removeDevice()}>Remove all</button>}</div>
          {!dev?.devices.length ? (
            <p className="p-4 text-sm text-muted">Tick “Save this account for one-tap login” when signing in to skip the password next time on that device.</p>
          ) : (
            <ul>
              {dev.devices.map((d) => (
                <li key={d.id} className="flex items-center gap-3 border-b border-line px-4 py-2.5 last:border-0">
                  <Icon name="keyboard" className="text-muted" />
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="truncate">{d.label || "Unknown browser"}</div>
                    <div className="hint">Saved {dateTime(d.created_at)} · last used {d.last_used_at ? dateTime(d.last_used_at) : "never"}</div>
                  </div>
                  <button className="btn btn-sm" onClick={() => removeDevice(d.id)}>Remove</button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function Backups() {
  const [file, setFile] = useState<{ name: string; data: any } | null>(null);
  const [mode, setMode] = useState<"merge" | "replace">("merge");
  const [busy, setBusy] = useState(false);

  async function exportNow() {
    try {
      const b = await api("/api/backup");
      downloadBlob(new Blob([JSON.stringify(b, null, 2)], { type: "application/json" }), `Stock-Kini-backup-${b.user?.username || "me"}-${new Date().toISOString().slice(0, 10)}.json`);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function pick(f: File | undefined) {
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data.format !== "stock-kini-backup") throw new Error("This is not a Stock Kini backup file. Use a file made with “Download backup”.");
      setFile({ name: f.name, data });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  async function importNow() {
    if (!file) return;
    if (mode === "replace" && !confirm("Replace everything in this account with the backup? Your current transactions, notes and forecasts will be removed.")) return;
    setBusy(true);
    try {
      const r = await api<{ added: number; total: number }>("/api/backup", { body: { mode, data: file.data } });
      toast(`Imported ${n0(r.added)} entries. The account now has ${n0(r.total)}.`);
      setFile(null);
      globalMutate(() => true);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel">
      <div className="panel-head"><SectionTitle>Backups</SectionTitle></div>
      <div className="flex flex-col gap-4 p-4">
        <div className="flex items-start gap-3">
          <p className="flex-1 text-sm text-muted">A backup is one JSON file with all your transactions, orders, reasoning, notes, forecasts and watchlist.</p>
          <button className="btn" onClick={exportNow}><Icon name="download" size={16} />Download backup</button>
        </div>
        <div className="rounded-lg border border-dashed border-line-strong p-4">
          <label className="flex cursor-pointer flex-col items-center gap-2 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files[0]); }}>
            <Icon name="upload" size={22} className="text-muted" />
            <span className="font-bold">{file ? file.name : "Choose or drop a backup file"}</span>
            {file && <span className="hint">{file.data.ledger?.length || 0} ledger entries, {file.data.orders?.length || 0} orders, {file.data.notes?.length || 0} notes, exported {dateTime(file.data.exportedAt)}</span>}
            <input type="file" accept="application/json,.json" className="sr-only" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          {file && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Seg<"merge" | "replace"> label="Import mode" value={mode} onChange={setMode} options={[{ v: "merge", label: "Add missing entries" }, { v: "replace", label: "Replace everything" }]} />
              <button className="btn btn-primary ml-auto" disabled={busy} onClick={importNow}>{busy ? "Importing…" : "Import backup"}</button>
            </div>
          )}
        </div>
        <p className="hint">Imports are checked first: if cash would go negative or shares would be sold before they were owned, nothing is imported.</p>
      </div>
    </section>
  );
}
