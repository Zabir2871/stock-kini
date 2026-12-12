// Automatic avatars: a stitched motif (after nakshi kantha embroidery patterns) on a coloured tile, with the
// person's initial in the middle. Stored as "auto:<seed>" so the same seed always draws the same picture.

const PALETTES: [string, string, string][] = [
  ["#17324d", "#e9a23b", "#f6d9a8"], // river blue / marigold
  ["#12543f", "#f0c96a", "#cfe8d8"], // paddy green / mustard
  ["#7a2533", "#f3b6a4", "#f9dcd2"], // rickshaw red / peach
  ["#1f5f66", "#9fe0d6", "#d6f2ee"], // teal / mint
  ["#4b2c63", "#d7b4f0", "#efe2f9"], // plum / lilac
  ["#6b4a12", "#f2d27a", "#f7ebc4"], // ochre / sand
  ["#24405e", "#8fc1ea", "#dcecf9"], // indigo / sky
  ["#5a3420", "#e9a77b", "#f6dccb"], // terracotta
];

export function randomAvatar() {
  return `auto:${Math.random().toString(36).slice(2, 10)}`;
}

function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h >>> 0;
}

export function avatarSvg(seed: string, name: string) {
  const h = hash(seed);
  const [bg, fg, soft] = PALETTES[h % PALETTES.length];
  const motif = (h >>> 3) % 5;
  const petals = 5 + ((h >>> 7) % 4);
  const rot = (h >>> 11) % 45;
  const letter = (name.trim()[0] || "?").toUpperCase();
  const stitch = `stroke="${fg}" stroke-width="1.6" fill="none" stroke-linecap="round" stroke-dasharray="2.2 2.4"`;
  let art = "";
  if (motif === 0) {
    // lotus: petals around the centre
    for (let i = 0; i < petals; i++) art += `<ellipse cx="32" cy="14" rx="5.5" ry="11" fill="${soft}" opacity=".55" transform="rotate(${(360 / petals) * i + rot} 32 32)"/>`;
    art += `<circle cx="32" cy="32" r="25" ${stitch}/>`;
  } else if (motif === 1) {
    // concentric running stitch rings
    art += [27, 21, 15].map((r, i) => `<circle cx="32" cy="32" r="${r}" ${stitch} opacity="${1 - i * 0.2}"/>`).join("");
  } else if (motif === 2) {
    // diamond lattice
    for (let y = -8; y <= 72; y += 12) for (let x = -8; x <= 72; x += 12) art += `<path d="M${x} ${y - 5}l5 5-5 5-5-5z" fill="${soft}" opacity=".45"/>`;
  } else if (motif === 3) {
    // sun rays
    for (let i = 0; i < petals * 2; i++) art += `<line x1="32" y1="3" x2="32" y2="13" stroke="${fg}" stroke-width="2" stroke-linecap="round" opacity=".8" transform="rotate(${(360 / (petals * 2)) * i + rot} 32 32)"/>`;
  } else {
    // waves of stitches
    for (let y = 8; y < 64; y += 9) art += `<path d="M0 ${y} q8 -5 16 0 t16 0 t16 0 t16 0" ${stitch} opacity=".8"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${bg}"/>${art}<circle cx="32" cy="32" r="13.5" fill="${bg}" stroke="${fg}" stroke-width="1.5"/><text x="32" y="38.5" text-anchor="middle" font-family="Barlow Semi Condensed, Arial, sans-serif" font-weight="700" font-size="18" fill="${fg}">${letter.replace(/[<&>"]/g, "")}</text></svg>`;
}

export function avatarDataUrl(spec: string | null | undefined, name: string) {
  if (spec && spec.startsWith("data:")) return spec;
  const seed = spec?.startsWith("auto:") ? spec.slice(5) : `name-${name}`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(avatarSvg(seed, name))}`;
}
