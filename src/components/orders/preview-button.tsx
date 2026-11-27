"use client";

import { Eye, Loader2 } from "lucide-react";
import { useState } from "react";
import { previewKind } from "@/lib/files";

/**
 * Ikon mata untuk melihat lampiran tanpa mengunduh. Gambar/PDF/teks dibuka langsung di tab baru; dokumen
 * Word/Excel/PowerPoint dikonversi server ke PDF lebih dulu (tab dibuka seketika lalu diisi, supaya tidak diblokir
 * popup). Bila konversi tidak tersedia, alasannya ditampilkan sebagai pemberitahuan di bawah layar — bukan halaman galat mentah.
 * Jenis tanpa pratinjau (ZIP, PSD, AI) tidak menampilkan tombol; unduh tetap tersedia.
 */
export function PreviewButton({ id, fileName, mimeType, className }: { id: string; fileName: string; mimeType: string; className?: string }) {
  const kind = previewKind(mimeType, fileName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (kind === "none") return null;

  const cls = className ?? "inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-medium text-ink-2 hover:bg-subtle hover:text-ink focus-visible:ring-2 focus-visible:ring-accent/40 focus-visible:outline-none";

  if (kind === "native") {
    return (
      <a href={`/api/internal/attachments/${id}?inline=1`} target="_blank" rel="noopener noreferrer" className={cls} aria-label={`Lihat ${fileName}`} title="Lihat">
        <Eye className="size-4" aria-hidden="true" /> <span className="hidden sm:inline">Lihat</span>
      </a>
    );
  }

  async function open() {
    if (busy) return;
    setBusy(true);
    setError(null);
    const tab = window.open("", "_blank");
    if (tab) tab.document.write("<p style=\"font-family:system-ui;padding:24px\">Menyiapkan pratinjau…</p>");
    try {
      const res = await fetch(`/api/internal/attachments/${id}/preview`, { cache: "no-store" });
      if (!res.ok) {
        let message = "Pratinjau belum dapat ditampilkan. Unduh file-nya.";
        try {
          const body = (await res.json()) as { error?: string };
          if (body.error) message = body.error;
        } catch {
          // respons bukan JSON
        }
        tab?.close();
        setError(message);
        return;
      }
      const url = URL.createObjectURL(await res.blob());
      if (tab) tab.location.href = url;
      else window.open(url, "_blank");
      window.setTimeout(() => URL.revokeObjectURL(url), 5 * 60_000);
    } catch {
      tab?.close();
      setError("Pratinjau belum dapat ditampilkan. Periksa koneksi lalu coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button type="button" onClick={() => void open()} className={cls} aria-label={`Lihat ${fileName}`} title="Lihat" aria-busy={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />} <span className="hidden sm:inline">{busy ? "Menyiapkan…" : "Lihat"}</span>
      </button>
      {error && (
        <span role="alert" className="fixed bottom-24 left-1/2 z-[120] w-[min(92vw,28rem)] -translate-x-1/2 rounded-xl border border-bad/30 bg-bad-soft px-4 py-3 text-sm text-bad shadow-lg">
          {error}
          <button type="button" onClick={() => setError(null)} className="ml-3 font-semibold underline">Tutup</button>
        </span>
      )}
    </>
  );
}
