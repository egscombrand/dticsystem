import { AlertTriangle, CheckCircle2, FileX2, Hourglass, MessageSquareWarning, UploadCloud } from "lucide-react";
import Link from "next/link";
import { Card, CardHeader } from "@/components/ui/card";
import { cn } from "@/components/ui/cn";
import { formatDateTime } from "@/lib/dates";
import type { AttentionItem, AttentionReason } from "@/lib/server/repositories/attention";

const META: Record<AttentionReason, { label: string; hint: string; icon: typeof AlertTriangle; tone: string }> = {
  requester_report: { label: "Pemohon tidak bisa membuka file", hint: "Pemohon menekan \"File tidak bisa dibuka?\" di Riwayat", icon: MessageSquareWarning, tone: "bg-bad-soft text-bad" },
  failed_upload: { label: "Upload gagal tersimpan", hint: "Ada file hasil yang isinya tidak pernah tersimpan — PIC perlu upload ulang", icon: UploadCloud, tone: "bg-bad-soft text-bad" },
  no_files: { label: "Dikirim tanpa file", hint: "Pemohon tidak melihat file apa pun di Riwayat", icon: FileX2, tone: "bg-warn-soft text-warn" },
  no_response: { label: "Pemohon belum menanggapi", hint: "Lebih dari 3 hari kerja sejak kiriman terakhir", icon: Hourglass, tone: "bg-subtle text-ink-2" },
};

/** Kotak "Perlu perhatian" (Manager/Super Admin) — hanya di dashboard, tidak pernah dikirim ke Telegram. */
export function AttentionCard({ items }: { items: AttentionItem[] }) {
  const shown = items.slice(0, 12);
  return (
    <Card data-testid="attention-card">
      <CardHeader title="Perlu perhatian" description="Pekerjaan yang berisiko membuat pemohon bingung atau menunggu terlalu lama" />
      <div className="px-5 pb-5">
        {shown.length === 0 ? (
          <p className="flex items-center gap-2 rounded-xl bg-ok-soft px-3 py-2.5 text-sm text-ok" data-testid="attention-empty">
            <CheckCircle2 className="size-4" aria-hidden="true" /> Semua kiriman ke pemohon aman — tidak ada yang perlu ditindaklanjuti.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {shown.map((it) => {
              const m = META[it.reason];
              const Icon = m.icon;
              return (
                <li key={`${it.orderId}-${it.reason}`} data-testid={`attention-${it.reason}`}>
                  <Link href={`/dtic/orders/${it.orderId}`} className="flex items-start gap-3 rounded-xl border border-line p-3 hover:border-accent hover:bg-accent-soft/40">
                    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-full", m.tone)}><Icon className="size-4" aria-hidden="true" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-ink">
                        {m.label}
                        {it.isTest && <span className="rounded-md bg-brand-violet-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-violet">UJI</span>}
                      </span>
                      <span className="block truncate text-[13px] text-ink-2"><span className="font-mono">{it.orderNumber}</span> · {it.title}</span>
                      <span className="block text-xs text-ink-3">{it.picNames.length ? `PIC: ${it.picNames.join(", ")} · ` : ""}sejak {formatDateTime(it.since)} — {m.hint}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        {items.length > shown.length && <p className="mt-2 text-xs text-ink-3">+{items.length - shown.length} lainnya</p>}
      </div>
    </Card>
  );
}
