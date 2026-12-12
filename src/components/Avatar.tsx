"use client";
import { avatarDataUrl } from "@/lib/shared/avatar";

/** A user's picture: an uploaded image, or the automatic stitched motif with their initial. */
export function Avatar({ spec, name, size = 32 }: { spec?: string | null; name: string; size?: number }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={avatarDataUrl(spec, name)} alt="" width={size} height={size} className="shrink-0 rounded-[28%] object-cover" style={{ width: size, height: size }} />
  );
}
