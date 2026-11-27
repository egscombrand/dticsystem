"use client";

import { Search, Users } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { cn } from "@/components/ui/cn";
import { avatarColor, filterRoster, initialsOf, type RosterItem } from "@/lib/calendar-roster";

export type RosterRow = RosterItem & { href: string };

/**
 * Daftar bawahan ala WhatsApp untuk Manager: kolom cari nama di atas, baris "Semua PIC", lalu satu baris per PIC
 * (avatar, nama, jabatan, jumlah tugas aktif, dan lencana merah bila ada yang terlambat). Memilih baris menyaring
 * kalender & daftar tugas untuk orang itu lewat tautan biasa (server-render), jadi tetap berfungsi tanpa state klien.
 */
export function PicRoster({ rows, allHref, selectedId, total }: { rows: RosterRow[]; allHref: string; selectedId?: string; total: number }) {
  const [q, setQ] = useState("");
  const shown = useMemo(() => filterRoster(rows, q), [rows, q]);
  return (
    <aside aria-label="Daftar PIC" data-testid="pic-roster" className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-card">
      <div className="border-b border-line p-3">
        <h2 className="mb-2 px-1 text-[13px] font-semibold text-ink">PIC</h2>
        <label className="relative block">
          <span className="sr-only">Cari nama PIC</span>
          <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-ink-3" aria-hidden="true" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari nama PIC"
            data-testid="pic-roster-search"
            className="h-9 w-full rounded-full border border-line-strong bg-subtle pr-3 pl-8 text-[13px] text-ink outline-none focus:border-accent focus:bg-surface focus:ring-3 focus:ring-accent/15"
          />
        </label>
      </div>
      <ul className="min-h-0 flex-1 overflow-y-auto">
        <li>
          <Link
            href={allHref}
            aria-current={!selectedId ? "true" : undefined}
            className={cn("flex items-center gap-3 border-b border-line/60 px-3 py-2.5 hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none", !selectedId && "bg-accent-soft")}
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-navy text-white"><Users className="size-5" aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold text-ink">Semua PIC</span>
              <span className="block truncate text-[12px] text-ink-3">{total} PIC</span>
            </span>
          </Link>
        </li>
        {shown.map((r) => {
          const selected = r.id === selectedId;
          return (
            <li key={r.id}>
              <Link
                href={r.href}
                aria-current={selected ? "true" : undefined}
                data-testid="pic-roster-item"
                className={cn("flex items-center gap-3 border-b border-line/60 px-3 py-2.5 hover:bg-subtle focus-visible:bg-subtle focus-visible:outline-none", selected && "bg-accent-soft")}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-full text-[13px] font-semibold text-white" style={{ backgroundColor: avatarColor(r.name) }} aria-hidden="true">{initialsOf(r.name)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{r.name}</span>
                  <span className="block truncate text-[12px] text-ink-3">{r.position ? `${r.position} · ` : ""}{r.active} aktif</span>
                </span>
                {r.overdue > 0 && (
                  <span className="grid min-w-5 shrink-0 place-items-center rounded-full bg-[#f04438] px-1.5 text-[11px] leading-5 font-semibold text-white" title={`${r.overdue} pekerjaan terlambat`} aria-label={`${r.overdue} pekerjaan terlambat`}>{r.overdue}</span>
                )}
              </Link>
            </li>
          );
        })}
        {shown.length === 0 && <li className="px-4 py-8 text-center text-[13px] text-ink-3" data-testid="pic-roster-empty">Tidak ada PIC dengan nama itu.</li>}
      </ul>
    </aside>
  );
}
