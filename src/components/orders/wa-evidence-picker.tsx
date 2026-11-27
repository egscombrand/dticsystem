"use client";

import { ImagePlus, Loader2, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

type Item = { key: string; name: string; previewUrl: string; state: "uploading" | "done" | "error"; id?: string; error?: string };

const ACCEPT = "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp";
const MAX_ITEMS = 5;
const MAX_BYTES = 4 * 1024 * 1024;

/**
 * Screenshot balasan WhatsApp pemohon (opsional) untuk "Catat balasan pemohon". Tiap gambar langsung diunggah
 * sebagai lampiran 'wa_evidence' (privat, tidak pernah tampil sebagai file hasil); id-nya dikaitkan ke catatan
 * balasan saat PIC menekan Simpan. Kunci unggah per gambar membuat percobaan ulang tidak menggandakan.
 */
export function WaEvidencePicker({ orderId, disabled, onChange }: { orderId: string; disabled?: boolean; onChange: (ids: string[], busy: boolean, failed: number) => void }) {
  const uid = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    onChange(items.filter((i) => i.state === "done" && i.id).map((i) => i.id!), items.some((i) => i.state === "uploading"), items.filter((i) => i.state === "error").length);
  }, [items, onChange]);
  useEffect(() => () => items.forEach((i) => URL.revokeObjectURL(i.previewUrl)), []); // eslint-disable-line react-hooks/exhaustive-deps

  async function upload(key: string, file: File) {
    const fd = new FormData();
    fd.set("uploadKey", key);
    fd.set("file", file);
    let patch: Partial<Item>;
    try {
      const res = await fetch(`/api/internal/orders/${orderId}/wa-evidence`, { method: "POST", body: fd, headers: { "X-DTIC-Request": "1" } });
      const data = (await res.json().catch(() => ({}))) as { file?: { id: string }; error?: string };
      patch = res.ok && data.file ? { state: "done", id: data.file.id } : { state: "error", error: data.error ?? `Unggahan gagal (HTTP ${res.status}).` };
    } catch {
      patch = { state: "error", error: "Koneksi terputus. Hapus lalu pilih ulang screenshot ini." };
    }
    setItems((prev) => prev.map((i) => (i.key === key ? { ...i, ...patch } : i)));
  }

  function add(files: FileList | null) {
    setNotice(null);
    if (!files) return;
    const room = MAX_ITEMS - items.length;
    const list = Array.from(files);
    if (list.length > room) setNotice(`Maksimal ${MAX_ITEMS} screenshot.`);
    const fresh: Item[] = [];
    for (const f of list.slice(0, Math.max(0, room))) {
      if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { setNotice(`"${f.name}" bukan gambar PNG/JPG/WEBP.`); continue; }
      if (f.size > MAX_BYTES) { setNotice(`"${f.name}" melebihi 4 MB.`); continue; }
      const item: Item = { key: crypto.randomUUID(), name: f.name, previewUrl: URL.createObjectURL(f), state: "uploading" };
      fresh.push(item);
      void upload(item.key, f);
    }
    if (fresh.length) setItems((prev) => [...prev, ...fresh]);
    if (inputRef.current) inputRef.current.value = "";
  }

  function remove(key: string) {
    setItems((prev) => {
      const gone = prev.find((i) => i.key === key);
      if (gone) URL.revokeObjectURL(gone.previewUrl);
      return prev.filter((i) => i.key !== key);
    });
  }

  return (
    <div className="flex flex-col gap-2" data-testid="wa-evidence">
      <div className="flex flex-wrap gap-2">
        {items.map((i) => (
          <figure key={i.key} className="relative size-20 overflow-hidden rounded-lg border border-line bg-subtle" title={i.error ?? i.name}>
            {/* eslint-disable-next-line @next/next/no-img-element -- pratinjau lokal (blob:), bukan aset yang dioptimasi */}
            <img src={i.previewUrl} alt={`Screenshot ${i.name}`} className={i.state === "error" ? "size-full object-cover opacity-40" : "size-full object-cover"} />
            {i.state === "uploading" && <span className="absolute inset-0 flex items-center justify-center bg-white/60"><Loader2 className="size-5 animate-spin text-accent" aria-label="Mengunggah" /></span>}
            {i.state === "error" && <span className="absolute inset-x-0 bottom-0 bg-bad px-1 py-0.5 text-center text-[10px] font-medium text-white">Gagal</span>}
            <button type="button" onClick={() => remove(i.key)} disabled={disabled} className="absolute top-1 right-1 rounded-full bg-white/90 p-0.5 text-ink shadow hover:bg-white" aria-label={`Hapus ${i.name}`}>
              <X className="size-3.5" />
            </button>
          </figure>
        ))}
        {items.length < MAX_ITEMS && (
          <label htmlFor={`${uid}-file`} className="flex size-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-line-strong text-[11px] font-medium text-ink-2 hover:border-accent hover:text-accent">
            <ImagePlus className="size-5" aria-hidden="true" /> Tambah
          </label>
        )}
        <input ref={inputRef} id={`${uid}-file`} type="file" accept={ACCEPT} multiple className="sr-only" onChange={(e) => add(e.target.files)} disabled={disabled} aria-label="Pilih screenshot balasan WhatsApp" />
      </div>
      {items.some((i) => i.state === "error") && <p role="alert" className="text-[13px] text-bad">{items.find((i) => i.state === "error")?.error} Hapus yang gagal agar bisa menyimpan.</p>}
      {notice && <p role="status" className="text-[13px] text-warn">{notice}</p>}
    </div>
  );
}
