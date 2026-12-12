"use client";
import { useMemo, useState } from "react";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";
import { randomAvatar } from "@/lib/shared/avatar";
import { toast } from "@/lib/client";

/** Choose from freshly drawn automatic avatars, upload a picture, or remove it. */
export function AvatarPicker({ name, value, onSave }: { name: string; value: string | null | undefined; onSave: (v: string | null) => Promise<void> }) {
  const [round, setRound] = useState(0);
  const options = useMemo(() => Array.from({ length: 8 }, () => randomAvatar()), [round]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const save = async (v: string | null) => {
    setBusy(true);
    try {
      await onSave(v);
    } finally {
      setBusy(false);
    }
  };
  async function upload(f?: File) {
    if (!f) return;
    if (f.size > 200_000) return toast("Pictures must be under 200 KB.", "error");
    const r = new FileReader();
    r.onload = () => save(String(r.result));
    r.readAsDataURL(f);
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <Avatar spec={value} name={name} size={64} />
        <div className="text-sm text-muted">Pick one of the patterns below, upload a picture, or remove it to show the default.</div>
      </div>
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <button key={o} type="button" disabled={busy} onClick={() => save(o)} className="rounded-[28%] outline-offset-2 hover:outline hover:outline-2 hover:outline-accent" title="Use this avatar">
            <Avatar spec={o} name={name} size={44} />
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn btn-sm" onClick={() => setRound(round + 1)}><Icon name="refresh" size={14} />More patterns</button>
        <label className="btn btn-sm cursor-pointer"><Icon name="upload" size={14} />Upload picture<input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => upload(e.target.files?.[0])} /></label>
        {value && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => save(null)}>Remove</button>}
      </div>
    </div>
  );
}
