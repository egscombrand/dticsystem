/** Pencarian & tampilan daftar PIC di kalender (murni, agar mudah diuji). */

export type RosterItem = { id: string; name: string; position: string; active: number; overdue: number };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/** Saring nama tanpa memedulikan huruf besar/kecil atau aksen; setiap kata kueri harus ada di nama/jabatan. */
export function filterRoster<T extends Pick<RosterItem, "name" | "position">>(items: T[], query: string): T[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return items;
  return items.filter((i) => {
    const hay = norm(`${i.name} ${i.position}`);
    return words.every((w) => hay.includes(w));
  });
}

/** Urutan daftar: yang terlambat dulu, lalu paling banyak tugas aktif, lalu nama. */
export function sortRoster<T extends Pick<RosterItem, "name" | "active" | "overdue">>(items: T[]): T[] {
  return [...items].sort((a, b) => b.overdue - a.overdue || b.active - a.active || a.name.localeCompare(b.name, "id"));
}

/** Inisial maksimal dua huruf untuk avatar. */
export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts.length === 1 ? parts[0].slice(0, 2) : parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const AVATAR_COLORS = ["#0f766e", "#2563eb", "#7c3aed", "#c2410c", "#be185d", "#4d7c0f", "#0e7490", "#a16207"] as const;

/** Warna avatar yang stabil per nama. */
export function avatarColor(name: string): string {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}
