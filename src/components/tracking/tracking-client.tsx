"use client";

import { AlertCircle, CheckCircle2, Clock3, Download, Eye, Search, Undo2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ReviewCenter } from "@/components/review/review-center";
import { ActivityPanel } from "@/components/tracking/collab/activity-panel";
import { BriefPanel } from "@/components/tracking/collab/brief-panel";
import { ChatPanel } from "@/components/tracking/collab/chat-panel";
import { MyRequests } from "@/components/tracking/collab/my-requests";
import { ReferencesPanel } from "@/components/tracking/collab/references-panel";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, Input, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { ApiError, internalRequest } from "@/lib/client/api";
import { collabGet, rememberMyRequest } from "@/lib/client/collab-api";
import { badgeLabels, type OrderBadges } from "@/lib/collab";
import { formatDateTime, formatLongDate } from "@/lib/dates";
import type { CollabSection } from "@/lib/server/services/collab";
import { PREVIEWABLE_MIME } from "@/lib/files";
import { fileProblemMessage, purposeOfStage, versionLabel } from "@/lib/wa-correction";
import type { OrderStatus } from "@/lib/status";
import { clientStatusLabel, trackingStages } from "@/lib/tracking-labels";
import { DEADLINE_AGREEMENT_META } from "@/lib/deadline-agreement";
import type { TrackingView } from "@/lib/server/services/tracking";
import type { PublicDelivery } from "@/lib/server/repositories/orders";

const isImageMime = (m: string) => m === "image/png" || m === "image/webp" || m === "image/jpeg";
const fileUrl = (orderNumber: string, fileId: string, inline?: boolean) =>
  `/api/public/tracking/files/${fileId}?order=${encodeURIComponent(orderNumber)}${inline ? "&inline=1" : ""}`;

/** Nomor order diformat ulang di sisi klien (huruf besar, tanpa spasi) — sama dengan server. */
const normalize = (v: string) => v.trim().toUpperCase().replace(/\s+/g, "");

function Timeline({ view }: { view: TrackingView }) {
  // Tahap utama + tahap tambahan hanya bila pernah tercatat di riwayat (data database).
  const seen = new Set(view.history.map((h) => h.status));
  const stages = trackingStages(view.status, seen);
  const current = stages.indexOf(view.status);
  const timeOf = (s: OrderStatus) => view.history.filter((h) => h.status === s).at(-1)?.changedAt;

  return (
    <ol data-tour="riwayat-timeline" aria-label="Progres request" className="relative flex flex-col">
      {stages.map((s, i) => {
        // Manager sudah ACC (status pindah ke awaiting_requester) tapi PIC belum benar-benar
        // mengajukan ke pemohon — tahap ini belum boleh terlihat "selesai"/tercapai.
        const pendingSubmission = s === "awaiting_requester" && view.awaitingSubmissionToRequester;
        const reached = i <= current && (view.history.some((h) => h.status === s) || i === 0) && !pendingSubmission;
        const isCurrent = s === view.status;
        const at = timeOf(s);
        const { label, hint } = clientStatusLabel(s, view.awaitingSubmissionToRequester);
        return (
          <li key={s} className="relative flex gap-4 pb-6 last:pb-0">
            {i < stages.length - 1 && (
              <span className={cn("absolute top-7 bottom-0 left-[13px] w-0.5", i < current ? "bg-teal" : "bg-line")} aria-hidden="true" />
            )}
            <span
              className={cn(
                "relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full ring-4 ring-surface",
                isCurrent ? "bg-teal text-white" : reached ? "bg-teal/15 text-teal" : "bg-subtle text-ink-3",
              )}
              aria-hidden="true"
            >
              {reached ? <CheckCircle2 className="size-4" /> : <Clock3 className="size-3.5" />}
            </span>
            <div className="min-w-0 pt-0.5">
              <p className={cn("text-sm font-semibold", isCurrent ? "text-navy" : reached ? "text-ink" : "text-ink-3")}>
                {label}
                {isCurrent && <span className="ml-2 rounded-full bg-teal/10 px-2 py-0.5 text-[11px] font-medium text-teal">Saat ini</span>}
              </p>
              <p className="mt-0.5 text-[13px] text-ink-3">{hint}</p>
              {at && <p className="mt-1 text-[12px] text-ink-3">{formatDateTime(at)}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Hasil yang BENAR-BENAR sudah diajukan ke pemohon (view.deliveries, satu entri per peristiwa
 * delivery_recorded — lihat getPublicDeliveries). Draf internal PIC yang belum diajukan tidak pernah
 * tersedia di sini karena sumbernya murni peristiwa delivery_recorded, bukan daftar lampiran order.
 */
type PreviewFile = { id: string; fileName: string; mimeType: string };

const DECISION_BADGE: Record<PublicDelivery["decision"], { label: string; className: string } | null> = {
  awaiting: null,
  approved: { label: "Disetujui Pemohon", className: "bg-teal/10 text-teal" },
  revision_requested: { label: "Revisi Diminta", className: "bg-warn/10 text-warn" },
  superseded: { label: "Digantikan pengajuan berikutnya", className: "bg-subtle text-ink-3" },
  closed: null,
};

/** Media pengiriman dari sudut pandang pemohon (pengiriman tanpa file di sistem). */
const SENT_VIA: Record<string, string> = { whatsapp: "WhatsApp", email: "email", direct: "secara langsung", google_drive: "Google Drive", external_link: "tautan", other: "media lain" };

/**
 * CTA keputusan (Setujui Hasil / Minta Revisi) HANYA untuk pengajuan TERBARU yang benar-benar masih
 * menunggu (decision "awaiting") — pengajuan lama tetap tampil sebagai riwayat, tidak pernah bisa
 * diputuskan ulang, sama seperti aturan backend (deriveRequesterDecision di qc.ts).
 */
/**
 * Kesepakatan waktu pengerjaan — Pemohon melihat waktu yang diminta, estimasi PIC, dan deadline final,
 * lalu menyetujui atau meminta penyesuaian (alasan wajib). Tidak ada percakapan; hanya alasan singkat.
 */
function DeadlineAgreementSection({ view, onDecided }: { view: TrackingView; onDecided: (next: TrackingView) => void }) {
  const a = view.deadlineAgreement;
  const [mode, setMode] = useState<"approve" | "adjust" | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const meta = DEADLINE_AGREEMENT_META[a.status];

  async function confirm() {
    if (!mode) return;
    if (mode === "adjust" && !reason.trim()) {
      setErr("Alasan penyesuaian wajib diisi.");
      return;
    }
    setBusy(true);
    setErr(null);
    try {
      const next = await internalRequest<TrackingView>("/api/public/tracking/deadline", "POST", {
        orderNumber: view.orderNumber,
        decision: mode,
        reason: reason.trim() || undefined,
      });
      setMode(null);
      setReason("");
      onDecided(next);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Jawaban belum tersimpan. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6" aria-labelledby="agreement-title" data-testid="public-deadline-agreement">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="agreement-title" className="text-[15px] font-semibold text-navy">Waktu Pengerjaan</h2>
        <span className="rounded-full bg-teal/10 px-3 py-1 text-xs font-semibold text-teal" data-testid="public-deadline-status">{meta.label}</span>
      </div>
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-3">
        <div><dt className="text-ink-3">Waktu yang Anda minta</dt><dd className="font-medium text-ink">{formatDateTime(a.requestedDeadline)}</dd></div>
        <div><dt className="text-ink-3">Estimasi PIC</dt><dd className="font-medium text-ink">{a.picEstimatedDeadline ? formatDateTime(a.picEstimatedDeadline) : "Belum ada"}</dd></div>
        <div><dt className="text-ink-3">Deadline final disepakati</dt><dd className="font-medium text-ink">{a.agreedDeadline ? formatDateTime(a.agreedDeadline) : "Belum disepakati"}</dd></div>
      </dl>
      {a.pending && (
        <div className="mt-4 rounded-xl bg-warn-soft p-4 text-sm text-ink" data-testid="public-deadline-pending">
          <p className="font-medium">
            {a.pending.isChange ? "PIC mengusulkan perubahan deadline" : "PIC mengusulkan waktu pengerjaan"}: {formatDateTime(a.pending.deadline)}
            {a.pending.proposedBy ? ` (${a.pending.proposedBy})` : ""}
          </p>
          {a.pending.reason && <p className="mt-1 whitespace-pre-wrap text-ink-2">Alasan: {a.pending.reason}</p>}
          {a.pending.isChange && a.agreedDeadline && <p className="mt-1 text-ink-2">Deadline sepakat saat ini ({formatDateTime(a.agreedDeadline)}) tetap berlaku sampai Anda menyetujui.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => { setMode("approve"); setErr(null); }} icon={<CheckCircle2 className="size-4" aria-hidden="true" />}>Setujui Waktu</Button>
            <Button size="sm" variant="secondary" onClick={() => { setMode("adjust"); setErr(null); }} icon={<Undo2 className="size-4" aria-hidden="true" />}>Minta Penyesuaian</Button>
          </div>
        </div>
      )}
      {!a.pending && a.status !== "agreed" && !view.isClosed && (
        <p className="mt-3 text-[13px] text-ink-3">{meta.description}</p>
      )}
      <Modal
        open={mode !== null}
        onClose={() => !busy && setMode(null)}
        title={mode === "approve" ? "Setujui waktu pengerjaan?" : "Minta penyesuaian waktu"}
        description={mode === "approve" ? "Deadline yang diusulkan PIC akan menjadi deadline final pekerjaan ini." : "Jelaskan singkat waktu yang Anda butuhkan. PIC akan meninjau dan memberikan usulan baru."}
        footer={
          <>
            <Button variant="secondary" onClick={() => setMode(null)} disabled={busy}>Batal</Button>
            <Button onClick={confirm} loading={busy}>{mode === "approve" ? "Ya, Setujui Waktu" : "Kirim Permintaan"}</Button>
          </>
        }
      >
        <Field label={mode === "adjust" ? "Alasan penyesuaian" : "Catatan (opsional)"} htmlFor="agreement-reason" required={mode === "adjust"}>
          <Textarea id="agreement-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={1000} disabled={busy} />
        </Field>
        {err && <p role="alert" className="mt-2 text-[12.5px] text-bad">{err}</p>}
      </Modal>
    </section>
  );
}

function DeliveriesSection({ view, onDecided }: { view: TrackingView; onDecided: (next: TrackingView) => void }) {
  const [preview, setPreview] = useState<PreviewFile | null>(null);
  const [decisionDialog, setDecisionDialog] = useState<{ delivery: PublicDelivery; mode: "approve" | "revision" } | null>(null);
  const [revisionNote, setRevisionNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const requestKeyRef = useState(() => crypto.randomUUID())[0];
  // "File tidak bisa dibuka?" — laporan ke PIC lewat Diskusi (satu kunci per kiriman: klik ulang tidak menggandakan).
  const [report, setReport] = useState<{ deliveryId: string; state: "sending" | "sent" | "error"; message?: string } | null>(null);

  async function reportProblem(d: PublicDelivery, label: string) {
    setReport({ deliveryId: d.id, state: "sending" });
    const fd = new FormData();
    fd.set("order", view.orderNumber);
    fd.set("body", fileProblemMessage(label));
    fd.set("requestKey", d.id);
    try {
      const res = await fetch("/api/public/tracking/chat", { method: "POST", body: fd });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setReport({ deliveryId: d.id, state: "error", message: data.error ?? "Laporan belum terkirim. Coba lagi." });
        return;
      }
      setReport({ deliveryId: d.id, state: "sent" });
    } catch {
      setReport({ deliveryId: d.id, state: "error", message: "Tidak dapat terhubung. Periksa koneksi lalu coba lagi." });
    }
  }

  function openDecision(delivery: PublicDelivery, mode: "approve" | "revision") {
    setDecisionDialog({ delivery, mode });
    setRevisionNote("");
    setDecisionError(null);
  }

  async function confirmDecision() {
    if (!decisionDialog) return;
    const { delivery, mode } = decisionDialog;
    if (mode === "revision" && !revisionNote.trim()) {
      setDecisionError("Catatan revisi wajib diisi.");
      return;
    }
    setBusy(true);
    setDecisionError(null);
    try {
      const next = await internalRequest<TrackingView>("/api/public/tracking/decision", "POST", {
        orderNumber: view.orderNumber,
        deliveryId: delivery.id,
        decision: mode === "approve" ? "approved" : "revision",
        note: mode === "revision" ? revisionNote.trim() : undefined,
        requestKey: requestKeyRef,
      });
      setDecisionDialog(null);
      onDecided(next);
    } catch (err) {
      setDecisionError(err instanceof ApiError ? err.message : "Keputusan belum tersimpan. Coba lagi.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section data-tour="riwayat-hasil" className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6" aria-labelledby="deliveries-title">
      <h2 id="deliveries-title" className="text-[15px] font-semibold text-navy">File Hasil yang Diajukan</h2>
      {!view.deliveries.length ? (
        <p className="mt-2 text-[13px] text-ink-3">Belum ada hasil yang diajukan kepada Anda.</p>
      ) : (
        <div className="mt-3 flex flex-col gap-4">
          {view.deliveries.map((d: PublicDelivery, i) => (
            <div key={d.at} className="rounded-xl border border-line/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex flex-wrap items-center gap-2 text-[13px] font-semibold text-navy">
                  <span data-testid="delivery-version">{versionLabel(purposeOfStage(d.stage), i + 1)}</span>
                  {i === view.deliveries.length - 1 && (
                    <span className="rounded-full bg-teal/10 px-2 py-0.5 text-[11px] font-medium text-teal">Terbaru</span>
                  )}
                  {DECISION_BADGE[d.decision] && (
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", DECISION_BADGE[d.decision]!.className)}>
                      {DECISION_BADGE[d.decision]!.label}{d.decisionVia === "whatsapp" ? " · via WhatsApp" : ""}
                    </span>
                  )}
                </p>
                <p className="text-[12px] text-ink-3">{formatDateTime(d.at)}</p>
              </div>
              {d.question && (
                <p className="mt-2 rounded-lg bg-teal/5 px-3 py-2 text-[13px] text-ink" data-testid="delivery-question">
                  <span className="font-medium text-teal">Pertanyaan dari PIC:</span> {d.question}
                </p>
              )}
              {d.decision === "revision_requested" && d.decisionNote && (
                <p className="mt-2 rounded-lg bg-warn/5 px-3 py-2 text-[13px] text-ink">
                  <span className="font-medium text-warn">Catatan revisi Anda{d.decisionAt ? ` (${formatDateTime(d.decisionAt)})` : ""}:</span> {d.decisionNote}
                </p>
              )}
              {d.externalLink && (
                <p className="mt-2 text-[13px] text-ink" data-testid="delivery-external-link">
                  <span className="text-ink-2">Tautan hasil:</span>{" "}
                  <a href={d.externalLink} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="break-all font-medium text-teal hover:underline">{d.externalLink}</a>
                </p>
              )}
              {!d.files.length && !d.links.length ? (
                !d.externalLink && (
                  <p className="mt-2 rounded-lg bg-subtle/60 px-3 py-2 text-[13px] text-ink-2" data-testid="delivery-no-files">
                    Hasil untuk pengajuan ini dikirim langsung oleh PIC{d.channel && SENT_VIA[d.channel] ? ` lewat ${SENT_VIA[d.channel]}` : ""} — tidak ada file yang disimpan di halaman ini.
                    {d.decision === "awaiting" ? " Periksa pesan dari PIC, lalu beri tanggapan di bawah." : ""}
                  </p>
                )
              ) : (
                <ul className="mt-3 flex flex-col gap-2">
                  {d.files.map((f) => {
                    const previewable = PREVIEWABLE_MIME.has(f.mimeType);
                    return (
                      <li key={f.id} className="flex items-center justify-between gap-3 rounded-lg bg-subtle/60 px-3 py-2">
                        <span className="min-w-0 flex-1 truncate text-[13px] text-ink" title={f.fileName}>
                          {f.fileName}
                          {!previewable && <span className="ml-1.5 text-[11px] text-ink-3">(pratinjau tidak didukung)</span>}
                        </span>
                        <span className="flex shrink-0 gap-1">
                          {previewable &&
                            (isImageMime(f.mimeType) ? (
                              <button
                                type="button"
                                onClick={() => setPreview(f)}
                                className="inline-flex items-center gap-1 rounded-lg p-1.5 text-ink-2 hover:bg-subtle hover:text-ink"
                                aria-label={`Lihat ${f.fileName}`}
                                title="Lihat"
                              >
                                <Eye className="size-4" aria-hidden="true" />
                              </button>
                            ) : (
                              <a
                                href={fileUrl(view.orderNumber, f.id, true)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg p-1.5 text-ink-2 hover:bg-subtle hover:text-ink"
                                aria-label={`Lihat ${f.fileName}`}
                                title="Lihat"
                              >
                                <Eye className="size-4" aria-hidden="true" />
                              </a>
                            ))}
                          <a
                            href={fileUrl(view.orderNumber, f.id)}
                            className="inline-flex items-center gap-1 rounded-lg p-1.5 text-teal hover:bg-teal/10"
                            aria-label={`Unduh ${f.fileName}`}
                            title="Unduh"
                          >
                            <Download className="size-4" aria-hidden="true" />
                          </a>
                        </span>
                      </li>
                    );
                  })}
                  {d.links.map((l) => (
                    <li key={l.id} className="flex items-center justify-between gap-3 rounded-lg bg-subtle/60 px-3 py-2">
                      <span className="min-w-0 truncate text-[13px] text-ink">{l.title}</span>
                      <a
                        href={l.url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        referrerPolicy="no-referrer"
                        className="shrink-0 text-[12px] font-medium text-teal hover:underline"
                      >
                        Buka
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              {i === view.deliveries.length - 1 && !view.isClosed && (
                <div className="mt-2 text-[12.5px]" data-testid="file-problem">
                  {report?.deliveryId === d.id && report.state === "sent" ? (
                    <p className="text-teal">Laporan terkirim ke PIC lewat tab Diskusi. PIC akan mengecek dan mengirim ulang filenya.</p>
                  ) : (
                    <>
                      <button type="button" onClick={() => void reportProblem(d, versionLabel(purposeOfStage(d.stage), i + 1))} disabled={report?.deliveryId === d.id && report.state === "sending"} className="font-medium text-ink-2 underline decoration-dotted underline-offset-2 hover:text-bad disabled:opacity-60">
                        File tidak bisa dibuka atau tidak ditemukan?
                      </button>
                      {report?.deliveryId === d.id && report.state === "error" && <span role="alert" className="ml-2 text-bad">{report.message}</span>}
                    </>
                  )}
                </div>
              )}
              {d.decision === "awaiting" && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-line/70 pt-3">
                  <Button data-tour="riwayat-setujui" size="sm" icon={<CheckCircle2 className="size-4" aria-hidden="true" />} onClick={() => openDecision(d, "approve")} className="bg-teal hover:bg-teal/90">
                    Setujui Hasil
                  </Button>
                  <Button data-tour="riwayat-revisi" size="sm" variant="secondary" icon={<Undo2 className="size-4" aria-hidden="true" />} onClick={() => openDecision(d, "revision")}>
                    Minta Revisi
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal
        open={preview !== null}
        onClose={() => setPreview(null)}
        title={preview?.fileName ?? ""}
        footer={
          preview ? (
            <a href={fileUrl(view.orderNumber, preview.id)} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-teal hover:underline">
              <Download className="size-4" aria-hidden="true" /> Unduh
            </a>
          ) : undefined
        }
      >
        {preview && (
          // eslint-disable-next-line @next/next/no-img-element -- berkas dari endpoint publik berautorisasi, bukan aset Next/Image
          <img src={fileUrl(view.orderNumber, preview.id, true)} alt={preview.fileName} className="max-h-[70vh] w-full rounded-lg object-contain" />
        )}
      </Modal>

      <Modal
        open={decisionDialog !== null}
        onClose={() => { if (!busy) setDecisionDialog(null); }}
        title={decisionDialog?.mode === "approve" ? "Setujui hasil ini?" : "Minta revisi"}
        description={
          decisionDialog?.mode === "approve"
            ? "Persetujuan Anda akan tercatat dan pekerjaan dilanjutkan ke tahap penyelesaian oleh tim DTIC."
            : "Tuliskan apa yang perlu diperbaiki agar tim DTIC tidak perlu menebak."
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setDecisionDialog(null)} disabled={busy}>Batal</Button>
            <Button
              onClick={() => void confirmDecision()}
              loading={busy}
              disabled={decisionDialog?.mode === "revision" && !revisionNote.trim()}
              variant={decisionDialog?.mode === "revision" ? "danger" : "primary"}
            >
              {decisionDialog?.mode === "approve" ? "Ya, Setujui Hasil" : "Kirim Permintaan Revisi"}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3 text-[15px]">
          {decisionDialog?.mode === "revision" && (
            <Field label="Catatan revisi" htmlFor="revision-note" required hint="Wajib diisi — dikirim ke PIC agar bisa ditindaklanjuti.">
              <Textarea id="revision-note" value={revisionNote} onChange={(e) => setRevisionNote(e.target.value)} maxLength={1000} className="min-h-24" disabled={busy} />
            </Field>
          )}
          {decisionError && <p role="alert" className="text-sm text-bad">{decisionError}</p>}
        </div>
      </Modal>
    </section>
  );
}

type TabId = "summary" | "brief" | "chat" | "deadline" | "files" | "activity";

const TABS: { id: TabId; label: string }[] = [
  { id: "summary", label: "Ringkasan" },
  { id: "brief", label: "Brief" },
  { id: "chat", label: "Diskusi dengan PIC" },
  { id: "deadline", label: "Deadline & Kesepakatan" },
  { id: "files", label: "File & Hasil" },
  { id: "activity", label: "Aktivitas" },
];

/** Tab awal yang paling berguna: ada keputusan menunggu Pemohon → langsung ke sana (tombol aksi tidak tersembunyi). */
function initialTab(view: TrackingView): TabId {
  // Tautan dari pesan WhatsApp PIC (?tab=files) langsung membuka "File & Hasil".
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("tab") === "files") return "files";
  if (view.deadlineAgreement.pending) return "deadline";
  if (view.deliveries.some((d) => d.decision === "awaiting")) return "files";
  return "summary";
}

const BADGE_POLL_MS = 30_000;

function TrackingDetail({ view, onView, onRefresh, onBack }: { view: TrackingView; onView: (v: TrackingView) => void; onRefresh: () => void; onBack: () => void }) {
  const [tab, setTab] = useState<TabId>(() => initialTab(view));
  const [badges, setBadges] = useState<OrderBadges | null>(null);
  const [collab, setCollab] = useState<CollabSection | null>(null);
  const [collabError, setCollabError] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<TabId, HTMLButtonElement | null>>>({});
  const order = view.orderNumber;

  const loadBadges = useCallback(async () => {
    try {
      const res = await collabGet<{ badges: OrderBadges[] }>(`/api/public/tracking/badges?orders=${encodeURIComponent(order)}`);
      setBadges(res.badges[0] ?? null);
    } catch {
      // penanda hanya pelengkap
    }
  }, [order]);

  const loadCollab = useCallback(async () => {
    try {
      setCollab(await collabGet<CollabSection>(`/api/public/tracking/collab?order=${encodeURIComponent(order)}`));
      setCollabError(null);
    } catch (e) {
      setCollabError(e instanceof Error ? e.message : "Data belum dapat dimuat.");
    }
  }, [order]);

  // Penanda tab (pesan baru, deadline menunggu, hasil baru): polling pelan, berhenti saat tab browser tersembunyi.
  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    async function tick() {
      if (stopped) return;
      if (!document.hidden) await loadBadges();
      if (!stopped) timer = window.setTimeout(() => void tick(), BADGE_POLL_MS);
    }
    timer = window.setTimeout(() => void tick(), 0);
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [loadBadges]);

  // Brief/berkas/aktivitas dimuat saat tab terkait dibuka (dan dimuat ulang setiap kali dibuka kembali).
  useEffect(() => {
    if (tab !== "brief" && tab !== "files" && tab !== "activity") return;
    const t = window.setTimeout(() => void loadCollab(), 0);
    return () => window.clearTimeout(t);
  }, [tab, loadCollab]);

  // Membuka "File & Hasil" menandai hasil/draf baru sebagai sudah dilihat.
  useEffect(() => {
    if (tab !== "files") return;
    const t = window.setTimeout(() => {
      void internalRequest("/api/public/tracking/collab", "POST", { order, action: "results_seen" }).then(() => loadBadges()).catch(() => undefined);
    }, 0);
    return () => window.clearTimeout(t);
  }, [tab, order, loadBadges]);

  function onTabKey(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const dir = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!dir && e.key !== "Home" && e.key !== "End") return;
    e.preventDefault();
    const next = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : (i + dir + TABS.length) % TABS.length;
    setTab(TABS[next].id);
    tabRefs.current[TABS[next].id]?.focus();
  }

  const tabBadge = (id: TabId): number => (!badges ? 0 : id === "chat" ? badges.unreadMessages : id === "deadline" ? (badges.awaitingDeadline ? 1 : 0) : id === "files" ? badges.newResults + (badges.awaitingClarification ? 1 : 0) : 0);
  const attention = badges ? badgeLabels(badges) : [];

  let panel: ReactNode;
  if (tab === "summary") {
    panel = (
      <div className="flex flex-col gap-6">
        {attention.length > 0 && (
          <section className="rounded-2xl border border-teal/30 bg-teal/5 p-4 sm:p-5" data-testid="attention-summary" aria-label="Perlu perhatian Anda">
            <p className="text-[13px] font-semibold text-navy">Perlu perhatian Anda</p>
            <ul className="mt-2 flex flex-wrap gap-2">
              {attention.map((a) => (
                <li key={a} className="rounded-full bg-surface px-3 py-1 text-[12.5px] text-ink shadow-sm">{a}</li>
              ))}
            </ul>
          </section>
        )}
        <section data-tour="riwayat-status" className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-7" aria-labelledby="progress-title">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <h2 id="progress-title" className="text-[15px] font-semibold text-navy">Progres request</h2>
            <span className="rounded-full bg-teal/10 px-3 py-1 text-xs font-semibold text-teal">{clientStatusLabel(view.status, view.awaitingSubmissionToRequester).label}</span>
          </div>
          <Timeline view={view} />
        </section>

        {view.awaitingSubmissionToRequester && (
          <Alert kind="info">Hasil sudah disetujui secara internal. Tim DTIC akan mengajukan hasil final kepada Anda sebentar lagi.</Alert>
        )}

        {view.awaitingClosure && (
          <Alert kind="info">Anda sudah menyetujui hasil ini — tim DTIC sedang menyelesaikan proses penutupan pekerjaan.</Alert>
        )}

        {view.requesterMessage && (
          <section className="rounded-2xl border border-teal/25 bg-teal/5 p-5 sm:p-6" aria-labelledby="msg-title">
            <h2 id="msg-title" className="text-[15px] font-semibold text-navy">Pesan dari tim DTIC</h2>
            <p className="mt-2 text-sm leading-relaxed whitespace-pre-wrap text-ink">{view.requesterMessage}</p>
          </section>
        )}

        {view.resultUrl && (
          <section className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-6" aria-labelledby="result-title">
            <h2 id="result-title" className="text-[15px] font-semibold text-navy">Hasil pekerjaan</h2>
            <a href={view.resultUrl} target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" className="mt-2 inline-block break-all text-sm font-medium text-teal hover:underline">
              Buka hasil pekerjaan
            </a>
          </section>
        )}
      </div>
    );
  } else if (tab === "chat") {
    panel = <ChatPanel orderNumber={order} onRead={loadBadges} />;
  } else if (tab === "deadline") {
    panel = <DeadlineAgreementSection view={view} onDecided={(next) => { onView(next); void loadBadges(); }} />;
  } else if (tab === "files") {
    panel = (
      <div className="flex flex-col gap-6">
        {collab ? (
          <ReferencesPanel orderNumber={order} references={collab.references} closed={view.isClosed} onChanged={() => void loadCollab()} />
        ) : (
          <p className="text-sm text-ink-3">{collabError ?? "Memuat berkas…"}</p>
        )}
        <DeliveriesSection view={view} onDecided={(next) => { onView(next); void loadBadges(); }} />
        {view.deliveries.length > 0 && (
          <section data-testid="review-section" data-tour="riwayat-review" className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-7" aria-labelledby="review-title">
            <h2 id="review-title" className="text-[15px] font-semibold text-navy">Review Center</h2>
            <p className="mt-1 mb-4 text-[13px] text-ink-2">
              Buka hasil di sini, beri highlight dan komentar pada bagian yang perlu diperbaiki, lalu ajukan sebagai Request Revisi. Anda juga dapat berdiskusi dengan PIC pada setiap highlight.
            </p>
            <ReviewCenter key={view.deliveries.some((d) => d.decision === "approved") ? "approved" : "open"} mode="requester" orderRef={order} onOrderChanged={onRefresh} />
          </section>
        )}
      </div>
    );
  } else if (!collab) {
    panel = <p className="text-sm text-ink-3" data-testid="collab-loading">{collabError ?? "Memuat…"}</p>;
  } else if (tab === "brief") {
    panel = <BriefPanel orderNumber={order} data={collab} onChanged={() => void loadCollab()} />;
  } else {
    panel = <ActivityPanel items={collab.activity} />;
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium tracking-wide text-ink-3 uppercase">Nomor order</p>
            <p className="mt-1 font-mono text-xl font-semibold text-navy">{view.orderNumber}</p>
          </div>
          <Button variant="ghost" size="sm" onClick={onBack}>Cari nomor lain</Button>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-[13px] sm:grid-cols-5">
          <div><dt className="text-ink-3">Tanggal pengajuan</dt><dd className="font-medium text-ink">{formatDateTime(view.createdAt)}</dd></div>
          <div><dt className="text-ink-3">Brand pemohon</dt><dd className="font-medium text-ink">{view.brandName}</dd></div>
          <div><dt className="text-ink-3">Jenis order</dt><dd className="font-medium text-ink">{view.designType}</dd></div>
          <div><dt className="text-ink-3">Deadline</dt><dd className="font-medium text-ink">{formatLongDate(view.deadlineAt)}</dd></div>
          <div><dt className="text-ink-3">PIC</dt><dd className="font-medium text-ink">{view.picNames.length ? view.picNames.join(", ") : "Belum ada PIC"}</dd></div>
        </dl>
      </div>

      <div role="tablist" aria-label="Bagian request" className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" data-testid="tracking-tabs">
        {TABS.map((t, i) => {
          const n = tabBadge(t.id);
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              ref={(el) => { tabRefs.current[t.id] = el; }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={active}
              aria-controls="tracking-panel"
              tabIndex={active ? 0 : -1}
              data-testid={`tab-${t.id}`}
              onClick={() => setTab(t.id)}
              onKeyDown={(e) => onTabKey(e, i)}
              className={cn(
                "inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-[13px] font-semibold whitespace-nowrap transition-colors",
                active ? "border-navy bg-navy text-white" : "border-line bg-surface text-ink-2 hover:border-teal/50 hover:text-ink",
              )}
            >
              {t.label}
              {n > 0 && (
                <span data-testid={`tab-badge-${t.id}`} className="inline-flex min-w-5 items-center justify-center rounded-full bg-bad px-1.5 text-[11px] leading-5 font-bold text-white" aria-label={`${n} baru`}>{n}</span>
              )}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id="tracking-panel" aria-labelledby={`tab-${tab}`} tabIndex={-1}>
        {panel}
      </div>
    </div>
  );
}

export function TrackingClient({ initialOrderNumber }: { initialOrderNumber?: string }) {
  const [orderNumber, setOrderNumber] = useState(initialOrderNumber ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<TrackingView | null>(null);

  // Nomor dari tautan (?order=…) langsung dicari setelah mount — tidak perlu isi ulang manual.
  useEffect(() => {
    if (!initialOrderNumber) return;
    const timer = window.setTimeout(() => void lookup(initialOrderNumber), 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function lookup(raw: string) {
    const o = normalize(raw);
    if (!/^DTIC-\d{4}-\d{5,}$/.test(o)) return setError("Format nomor order tidak valid, contoh: DTIC-2026-00012.");
    setPending(true);
    setError(null);
    try {
      const data = await internalRequest<TrackingView>("/api/public/tracking", "POST", { orderNumber: o });
      setView(data);
      setOrderNumber(o);
      rememberMyRequest(o);
    } catch (err) {
      setView(null);
      setError(
        err instanceof ApiError && err.status === 429
          ? err.message
          : err instanceof ApiError && err.status === 404
            ? "Nomor order tidak ditemukan. Periksa kembali nomor yang Anda terima saat pengajuan."
            : err instanceof Error
              ? err.message
              : "Pencarian gagal. Coba lagi.",
      );
    } finally {
      setPending(false);
    }
  }

  if (view) {
    return (
      <TrackingDetail
        key={view.orderNumber}
        view={view}
        onView={setView}
        onRefresh={() => void lookup(view.orderNumber)}
        onBack={() => { setView(null); setError(null); }}
      />
    );
  }

  return (
    <>
    <form
      className="mx-auto max-w-xl rounded-2xl border border-line bg-surface p-5 shadow-card sm:p-7"
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending) void lookup(orderNumber);
      }}
      noValidate
    >
      <h2 className="text-[15px] font-semibold text-navy">Cari request Anda</h2>
      <p className="mt-1 text-[13px] text-ink-3">Masukkan nomor order yang Anda terima saat pengajuan. Contoh: DTIC-2026-00012.</p>
      <div className="mt-5 flex flex-col gap-4">
        <Field label="Nomor Order" htmlFor="track-order" required>
          <Input
            data-tour="riwayat-cari"
            id="track-order"
            value={orderNumber}
            onChange={(e) => setOrderNumber(e.target.value)}
            autoComplete="off"
            placeholder="DTIC-2026-00012"
            className="font-mono"
            disabled={pending}
            invalid={!!error}
            aria-describedby={error ? "track-error" : undefined}
          />
        </Field>
        {error && (
          <p id="track-error" role="alert" className="flex items-start gap-2 text-[13px] text-bad">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> {error}
          </p>
        )}
        <Button type="submit" loading={pending} icon={<Search className="size-4" />} className="bg-navy hover:bg-navy/90">
          {pending ? "Mencari…" : "Lacak Request"}
        </Button>
      </div>
      {!view && !error && !pending && <Alert kind="info" className="mt-5">Data diambil langsung dari sistem DTIC. Riwayat tampil setelah nomor order ditemukan.</Alert>}
    </form>
    <MyRequests onOpen={(n) => { setOrderNumber(n); void lookup(n); }} />
    </>
  );
}
