import { AlertTriangle, Download, ExternalLink, Link2, PackageCheck } from "lucide-react";
import { PreviewButton } from "@/components/orders/preview-button";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/dates";
import { formatFileSize, getExtension } from "@/lib/files";
import type { LatestHandover } from "@/lib/final-result";
import type { StatusTone } from "@/lib/status";

type FileView = { id: string; fileName: string; mimeType: string; fileSize: number };
type LinkView = { id: string; title: string; url: string };

/**
 * Ringkasan "apa yang diminta ↔ apa yang diserahkan" di bagian atas detail pekerjaan — dokumentasi hasil kerja
 * untuk permintaan ini (mis. pemohon meminta PPT → PPT yang benar-benar dikirim, versinya, oleh siapa, kapan).
 */
export function FinalResult({
  requested,
  handover,
  files,
  links,
  status,
  completedAt,
}: {
  requested: { designType: string; title: string };
  handover: LatestHandover | null;
  files: FileView[];
  links: LinkView[];
  status: { label: string; tone: StatusTone };
  completedAt: string | null;
}) {
  const empty = handover && files.length === 0 && links.length === 0 && !handover.externalLink;
  return (
    <section aria-labelledby="final-result-title" data-testid="final-result" className="rounded-2xl border border-accent/30 bg-surface p-5 shadow-card sm:p-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="final-result-title" className="flex items-center gap-2 text-lg font-semibold tracking-tight text-ink">
          <PackageCheck className="size-5 text-accent" aria-hidden="true" /> Hasil akhir
        </h2>
        <Badge tone={status.tone} dot>{status.label}</Badge>
      </header>

      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
        <div className="rounded-xl bg-subtle p-4">
          <p className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Yang diminta</p>
          <p className="mt-1 text-[15px] font-semibold text-ink">{requested.designType}</p>
          <p className="mt-0.5 text-sm text-ink-2">{requested.title}</p>
        </div>

        <div className="rounded-xl border border-line p-4">
          <p className="text-[12px] font-semibold tracking-wide text-ink-3 uppercase">Yang diserahkan</p>
          {!handover ? (
            <p className="mt-1 text-sm text-ink-2" data-testid="final-result-none">Belum ada hasil yang diserahkan. File hasil akan tercatat di sini saat PIC mengajukan QC atau mengirim ke pemohon.</p>
          ) : (
            <>
              <p className="mt-1 text-sm text-ink-2" data-testid="final-result-meta">
                <span className="font-semibold text-ink">Versi {handover.version}</span> · {handover.to === "requester" ? "dikirim ke pemohon" : "diajukan ke Manager"} · oleh {handover.actorName ?? "PIC"} · {formatDateTime(handover.at)}
                {completedAt && <> · selesai {formatDateTime(completedAt)}</>}
              </p>
              {empty ? (
                <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-warn-soft px-3 py-2 text-[13px] text-[#7a4a06]" data-testid="final-result-empty">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden="true" /> Diserahkan tanpa file atau link hasil — hasilnya tidak terdokumentasi di sistem.
                </p>
              ) : (
                <ul className="mt-2 flex flex-col gap-1.5" aria-label="File dan link yang diserahkan">
                  {files.map((f) => (
                    <li key={f.id} className="flex items-center gap-3 rounded-lg bg-subtle px-3 py-2">
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent-soft text-[10px] font-semibold text-accent" aria-hidden="true">{getExtension(f.fileName).toUpperCase() || "FILE"}</span>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink" title={f.fileName}>{f.fileName}</p>
                        <p className="text-xs text-ink-3">{formatFileSize(f.fileSize)}</p>
                      </div>
                      <PreviewButton id={f.id} fileName={f.fileName} mimeType={f.mimeType} />
                      <a href={`/api/internal/attachments/${f.id}`} className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-medium text-accent hover:bg-accent-soft" aria-label={`Unduh ${f.fileName}`}>
                        <Download className="size-4" aria-hidden="true" /> <span className="hidden sm:inline">Unduh</span>
                      </a>
                    </li>
                  ))}
                  {links.map((l) => (
                    <li key={l.id} className="flex items-center gap-3 rounded-lg bg-subtle px-3 py-2">
                      <Link2 className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                      <a href={l.url} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-sm font-medium text-accent hover:underline">{l.title}</a>
                      <ExternalLink className="size-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                    </li>
                  ))}
                  {handover.externalLink && (
                    <li className="flex items-center gap-3 rounded-lg bg-subtle px-3 py-2">
                      <Link2 className="size-4 shrink-0 text-ink-3" aria-hidden="true" />
                      <a href={handover.externalLink} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-sm font-medium text-accent hover:underline">{handover.externalLink}</a>
                    </li>
                  )}
                </ul>
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
