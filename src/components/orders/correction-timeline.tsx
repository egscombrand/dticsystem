import { BellRing, CheckCircle2, Globe, MessageCircle, MessagesSquare, Send, Undo2 } from "lucide-react";
import { cn } from "@/components/ui/cn";
import { formatDateTime } from "@/lib/dates";
import { versionLabel, type CorrectionItem } from "@/lib/wa-correction";

const VIA_LABEL = { whatsapp: "via WhatsApp", portal: "lewat halaman Riwayat", other: "lewat media lain" } as const;

/**
 * Alur Koreksi via WA: kirim draf/hasil → balasan pemohon (WA atau Riwayat) → pengingat, kronologis.
 * Manager/Super Admin dapat menelusuri seluruh proses koreksi tanpa membuka WhatsApp siapa pun.
 */
export function CorrectionTimeline({
  items,
  fileNames,
  linkTitles,
  evidence,
}: {
  items: CorrectionItem[];
  fileNames: Record<string, string>;
  linkTitles: Record<string, string>;
  evidence: Record<string, { fileName: string }>;
}) {
  if (!items.some((i) => i.type === "sent")) return null;
  const versions = items.filter((i) => i.type === "sent").length;
  const replies = items.filter((i) => i.type === "reply").length;
  return (
    <section aria-labelledby="correction-title" data-testid="correction-timeline" className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="correction-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink">
          <MessagesSquare className="size-5 text-accent" aria-hidden="true" /> Alur koreksi
        </h2>
        <p className="text-[13px] text-ink-2">{versions} kiriman · {replies} balasan pemohon</p>
      </header>
      <ol className="mt-4 flex flex-col">
        {items.map((it, idx) => {
          const last = idx === items.length - 1;
          const icon =
            it.type === "sent" ? <Send className="size-4" aria-hidden="true" />
            : it.type === "reminder" ? <BellRing className="size-4" aria-hidden="true" />
            : it.approved ? <CheckCircle2 className="size-4" aria-hidden="true" />
            : <Undo2 className="size-4" aria-hidden="true" />;
          const tone =
            it.type === "sent" ? "bg-accent-soft text-accent"
            : it.type === "reminder" ? "bg-warn-soft text-warn"
            : it.approved ? "bg-ok-soft text-ok"
            : "bg-bad-soft text-bad";
          return (
            <li key={`${it.type}-${it.at}-${idx}`} className="relative flex gap-3 pb-5 last:pb-0" data-testid={`correction-${it.type}`}>
              {!last && <span className="absolute top-8 bottom-0 left-4 w-px bg-line" aria-hidden="true" />}
              <span className={cn("relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full", tone)}>{icon}</span>
              <div className="min-w-0 flex-1 pt-0.5">
                {it.type === "sent" && (
                  <>
                    <p className="text-sm text-ink">
                      <span className="font-semibold">{versionLabel(it.purpose, it.version)}</span> dikirim ke pemohon
                      {it.viaWhatsapp && <span className="ml-1.5 inline-flex items-center gap-1 rounded-full bg-[#e7f5ec] px-2 py-0.5 text-[11px] font-medium text-[#166534]"><MessageCircle className="size-3" aria-hidden="true" /> WhatsApp</span>}
                    </p>
                    {it.question && <p className="mt-1 rounded-lg bg-subtle px-3 py-1.5 text-[13px] text-ink"><span className="font-medium">❓ </span>{it.question}</p>}
                    {(it.fileIds.length > 0 || it.linkIds.length > 0) && (
                      <p className="mt-1 truncate text-[13px] text-ink-2" title={[...it.fileIds.map((f) => fileNames[f] ?? "file"), ...it.linkIds.map((l) => linkTitles[l] ?? "link")].join(", ")}>
                        📎 {[...it.fileIds.map((f) => fileNames[f] ?? "file"), ...it.linkIds.map((l) => linkTitles[l] ?? "link")].join(", ")}
                      </p>
                    )}
                  </>
                )}
                {it.type === "reply" && (
                  <>
                    <p className="text-sm text-ink">
                      <span className="font-semibold">{it.approved ? "Pemohon menyetujui" : "Pemohon minta koreksi"}</span>{" "}
                      <span className="inline-flex items-center gap-1 text-[13px] text-ink-2">
                        {it.via === "whatsapp" ? <MessageCircle className="size-3.5" aria-hidden="true" /> : it.via === "portal" ? <Globe className="size-3.5" aria-hidden="true" /> : null}
                        {VIA_LABEL[it.via]}
                      </span>
                    </p>
                    {it.text && <p className="mt-1 rounded-lg bg-subtle px-3 py-1.5 text-[13px] whitespace-pre-wrap text-ink">“{it.text}”</p>}
                    {it.evidenceIds.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-2" aria-label="Screenshot balasan">
                        {it.evidenceIds.map((id) => (
                          <a key={id} href={`/api/internal/attachments/${id}?inline=1`} target="_blank" rel="noopener noreferrer" className="block size-16 overflow-hidden rounded-lg border border-line hover:border-accent" title={evidence[id]?.fileName ?? "Screenshot"}>
                            {/* eslint-disable-next-line @next/next/no-img-element -- lampiran privat lewat endpoint internal (butuh sesi), bukan aset statis */}
                            <img src={`/api/internal/attachments/${id}?inline=1`} alt={`Screenshot balasan ${evidence[id]?.fileName ?? ""}`} className="size-full object-cover" loading="lazy" />
                          </a>
                        ))}
                      </div>
                    )}
                  </>
                )}
                {it.type === "reminder" && <p className="text-sm text-ink"><span className="font-semibold">Pengingat</span> dikirim ke pemohon via WhatsApp</p>}
                <p className="mt-0.5 text-xs text-ink-3">
                  {formatDateTime(it.at)}
                  {it.by && (it.type === "reply" && it.via !== "portal" ? ` · dicatat oleh ${it.by}` : it.type !== "reply" ? ` · ${it.by}` : "")}
                </p>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
