"use client";

import { BellRing, CheckCircle2, ExternalLink, Copy, FileUp, FolderOpen, KeyRound, Link2, MessageCircle, MessageSquareReply, Paperclip, Plus, Send, ShieldCheck, Undo2, UserCheck, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useId, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/components/ui/cn";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Modal } from "@/components/ui/modal";
import { ApiError, internalRequest } from "@/lib/client/api";
import { ACTION_LABEL, HANDOVER_BUTTON_LABEL, FINAL_NO_FILE_REASON_MIN, COMPLETION_NOTE_MIN, EXTERNAL_NOTE_MIN, HANDOVER_CHANNEL_LABEL, HANDOVER_CHANNELS, QC_STATUS_LABEL, SELECTABLE_HANDOVER_CHANNELS, type DeliveryStage, type HandoverChannel, type QcStatus, type WorkflowAction } from "@/lib/qc";
import { formatWhatsappDisplay, whatsappLink } from "@/lib/whatsapp";
import { formatFileSize } from "@/lib/files";
import { ResultUploader, type UploadedResult } from "@/components/orders/result-uploader";
import { WaEvidencePicker } from "@/components/orders/wa-evidence-picker";
import { formatDateTime } from "@/lib/dates";
import { composeHandoverMessage, composeManagerQcMessage, composeReminderMessage, versionLabel, type DeliveryPurpose } from "@/lib/wa-correction";

export type ExistingResult = { id: string; fileName: string; fileSize: number; statusLabel: string };
export type ExistingLink = { id: string; title: string; url: string };

type Dialog = "handover" | Exclude<WorkflowAction, "submit_qc" | "record_delivery"> | null;
type Destination = "manager" | "requester";
/** Cara melampirkan file hasil (opsional): pilih yang sudah ada, unggah baru, atau tanpa lampiran. */
type AttachMode = "existing" | "upload" | "none";

const URL_RE = /^https?:\/\/\S+$/i;

/**
 * Checklist konfirmasi penutupan (dialog "complete") — mengingatkan PIC bahwa QC disetujui BUKAN berarti
 * seluruh tanggung jawab nyata (termasuk yang terjadi di luar aplikasi) sudah tuntas. Murni UI/pengingat;
 * tidak dikirim ke server sebagai field terpisah (penyelesaian tetap dicatat lewat note yang sudah ada).
 */
const CLOSURE_CHECKLIST = [
  "Hasil pekerjaan sudah benar-benar diserahkan kepada pemohon (lewat aplikasi atau media lain).",
  "Komunikasi dan koordinasi yang menjadi tanggung jawab saya untuk pekerjaan ini sudah tuntas.",
  "Tidak ada pekerjaan lanjutan, dokumen, atau file yang masih tertinggal.",
  "File hasil dan dokumentasi yang diwajibkan sudah tersimpan di lokasi yang ditentukan sistem.",
  "Seluruh tanggung jawab saya untuk pekerjaan ini sudah selesai.",
] as const;

/** datetime-local (WIB) → ISO; kosong = tidak diketahui (tidak diisi otomatis dengan waktu sekarang). */
const wibToIso = (v: string) => (v ? new Date(`${v}:00+07:00`).toISOString() : undefined);

/**
 * Tombol & dialog penyerahan hasil, QC, dan penyelesaian. Daftar aksi dihitung server
 * (availableWorkflowActions); server memeriksa ulang setiap permintaan. Kunci permintaan dipertahankan
 * selama dialog terbuka, sehingga klik ganda atau mengulang setelah timeout tidak menggandakan catatan.
 */
export function QcFlowActions({
  orderId,
  orderTitle,
  orderNumber,
  senderName,
  reviewed,
  deliveryEmpty,
  actions,
  qcStatus,
  requester,
  managerNames,
  lastLink,
  completionNeedsNote,
  maxResultBytes,
  driveDirectMaxBytes,
  existingResults,
  defaultResultIds,
  resultLinks,
  defaultResultLinkIds,
  deliveryCount = 0,
  reminder = null,
  managerContacts = [],
  qcNote = null,
  appUrl = "",
  fileReported = false,
}: {
  orderId: string;
  orderTitle: string;
  orderNumber: string;
  /** Nama akun yang login — dicantumkan sebagai pengirim pesan WhatsApp ke pemohon. */
  senderName: string;
  /** Sudah ada review nyata: Manager menyetujui atau hasil sudah diserahkan ke pemohon. */
  reviewed: boolean;
  /** Pengiriman terakhir ke pemohon tercatat tanpa file/link: boleh dilengkapi dengan menambahkan file/link. */
  deliveryEmpty: boolean;
  actions: WorkflowAction[];
  qcStatus: QcStatus;
  requester: { name: string; whatsapp: string | null };
  managerNames: string[];
  lastLink: string | null;
  completionNeedsNote: boolean;
  maxResultBytes: number;
  /** >0 = file di atas maxResultBytes diunggah langsung ke Google Drive (Drive aktif), sampai batas ini. */
  driveDirectMaxBytes: number;
  existingResults: ExistingResult[];
  /** File dari penyerahan/persetujuan terakhir: dipilih otomatis sebagai referensi. */
  defaultResultIds: string[];
  /** Link hasil (website/repo/hosting) — pelengkap atau pengganti file untuk hasil yang bukan dokumen. */
  resultLinks: ExistingLink[];
  defaultResultLinkIds: string[];
  /** Jumlah pengiriman ke pemohon yang sudah tercatat — kiriman berikutnya = versi deliveryCount + 1. */
  deliveryCount?: number;
  /** Kiriman terakhir belum ditanggapi pemohon selama ≥ 2 hari kerja: tampilkan "Ingatkan via WA". */
  reminder?: { sentAt: string; version: number; purpose: DeliveryPurpose } | null;
  /** Manager aktif yang punya nomor WhatsApp — tombol "Kabari via WA" saat QC menunggu pemeriksaan. */
  managerContacts?: { name: string; whatsapp: string }[];
  /** Catatan pengajuan QC terakhir (ikut di pesan ke Manager). */
  qcNote?: string | null;
  /** Domain resmi aplikasi (DTIC_APP_URL) untuk tautan di pesan WA; kosong = domain yang sedang dibuka. */
  appUrl?: string;
  /** Pemohon melaporkan file kiriman terakhir tidak bisa dibuka — kirim ulang dengan file. */
  fileReported?: boolean;
}) {
  const router = useRouter();
  const uid = useId();
  const keyRef = useRef("");
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldError, setFieldError] = useState<Record<string, string>>({});
  const [flash, setFlash] = useState<string | null>(null);
  // Setelah kirim ke pemohon: tautan untuk memastikan sendiri apa yang dilihat pemohon di Riwayat.
  const [flashLink, setFlashLink] = useState<string | null>(null);

  const [dest, setDest] = useState<Destination | null>(null);
  const [note, setNote] = useState("");
  const [link, setLink] = useState("");
  const [messageDraft, setMessageDraft] = useState<string | null>(null);
  // Isi pesan susunan sistem saat PIC mulai mengedit — bila daftar file/versi berubah setelahnya, pesan editan
  // tidak lagi cocok dengan yang benar-benar dicatat (lihat draftStale).
  const [draftBase, setDraftBase] = useState<string | null>(null);
  const [closingDraft, setClosingDraft] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");
  const [handedAt, setHandedAt] = useState("");
  const [needsRevision, setNeedsRevision] = useState<boolean | null>(null);
  // Alur Koreksi via WA: tujuan kiriman (draf minta koreksi / hasil final) + pertanyaan untuk pemohon.
  const [purpose, setPurpose] = useState<DeliveryPurpose>("correction");
  const [question, setQuestion] = useState("");
  // Catat balasan pemohon: dari WhatsApp (default bila nomor ada) atau media lain, + screenshot bukti.
  const [replySource, setReplySource] = useState<"whatsapp" | "other">("whatsapp");
  const [evidenceIds, setEvidenceIds] = useState<string[]>([]);
  const [evidenceBusy, setEvidenceBusy] = useState(false);
  const [evidenceFailed, setEvidenceFailed] = useState(0);
  const [evidenceKey, setEvidenceKey] = useState(0);
  const onEvidence = useCallback((ids: string[], isBusy: boolean, failed: number) => { setEvidenceIds(ids); setEvidenceBusy(isBusy); setEvidenceFailed(failed); }, []);
  // Checklist penyelesaian (dialog "complete") — SEMUA harus dicentang sebelum pekerjaan benar-benar
  // ditutup, supaya PIC tidak menutup hanya karena QC sudah disetujui (lihat CLOSURE_CHECKLIST di bawah).
  const [closureChecks, setClosureChecks] = useState<boolean[]>(() => CLOSURE_CHECKLIST.map(() => false));

  const [attachMode, setAttachMode] = useState<AttachMode>("none");
  const [channel, setChannel] = useState<HandoverChannel | "">("");
  const [recipient, setRecipient] = useState("");
  const [uploaded, setUploaded] = useState<UploadedResult[]>([]);
  const [uploading, setUploading] = useState(false);
  const [failedUploads, setFailedUploads] = useState(0);
  const [noFilesOk, setNoFilesOk] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const [uploaderKey, setUploaderKey] = useState(0);
  const resultIds = attachMode === "existing" ? [...picked] : attachMode === "upload" ? uploaded.map((u) => u.id) : [];

  // Link hasil (website/repo/hosting) — TERPISAH dari mode lampiran file: bisa dikombinasikan dengan file.
  const [links, setLinks] = useState<ExistingLink[]>(resultLinks);
  const [pickedLinks, setPickedLinks] = useState<Set<string>>(() => new Set());
  const [addLinkOpen, setAddLinkOpen] = useState(false);
  const [newLinkUrl, setNewLinkUrl] = useState("");
  const [newLinkTitle, setNewLinkTitle] = useState("");
  const [newLinkDescription, setNewLinkDescription] = useState("");
  const [addingLink, setAddingLink] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const linkIds = [...pickedLinks];

  async function addLink() {
    setAddingLink(true);
    setLinkError(null);
    try {
      const r = await internalRequest<{ link: ExistingLink }>(`/api/internal/orders/${orderId}/result-links`, "POST", {
        url: newLinkUrl.trim(),
        title: newLinkTitle.trim(),
        description: newLinkDescription.trim() || undefined,
      });
      setLinks((prev) => [r.link, ...prev]);
      setPickedLinks((prev) => new Set(prev).add(r.link.id));
      setNewLinkUrl("");
      setNewLinkTitle("");
      setNewLinkDescription("");
      setAddLinkOpen(false);
    } catch (err) {
      setLinkError(err instanceof ApiError ? err.message : "Link belum tersimpan. Coba lagi.");
    } finally {
      setAddingLink(false);
    }
  }

  const canManager = actions.includes("submit_qc");
  const canRequester = actions.includes("record_delivery");

  /** Ke Manager: tahap dari status QC. Ke pemohon: dari pilihan PIC (hasil final / draf minta koreksi). */
  const qcStage: DeliveryStage = qcStatus === "approved" ? "final" : qcStatus === "revision" ? "revision" : "draft";
  const stage: DeliveryStage = dest === "requester" ? (purpose === "final" ? "final" : qcStage === "final" ? "draft" : qcStage) : qcStage;
  const nextVersion = deliveryCount + 1;
  const waNumber = requester.whatsapp;
  /** File yang ikut diserahkan — tautan unduhnya disisipkan ke pesan (WhatsApp tidak bisa melampirkan file dari tautan). */
  const sendFiles: { id: string; fileName: string }[] =
    attachMode === "existing" ? existingResults.filter((r) => picked.has(r.id)) : attachMode === "upload" ? uploaded : [];
  // SATU tautan ke "File & Hasil": semua file (pratinjau + unduh), Review Center, dan tombol tanggapan ada di sana.
  const baseUrl = appUrl || origin;
  const reviewUrl = baseUrl ? `${baseUrl}/riwayat?order=${encodeURIComponent(orderNumber)}&tab=files` : "";
  const defaultMessage = composeHandoverMessage({
    requesterName: requester.name,
    senderName,
    title: orderTitle,
    orderNumber,
    purpose,
    version: nextVersion,
    question,
    fileNames: sendFiles.map((f) => f.fileName),
    links: links.filter((l) => pickedLinks.has(l.id)).map((l) => ({ title: l.title, url: l.url })),
    reviewUrl,
  });
  const message = messageDraft ?? defaultMessage;
  const draftStale = messageDraft !== null && draftBase !== null && draftBase !== defaultMessage;
  const defaultClosing = [
    `Halo ${requester.name}, pekerjaan "${orderTitle}" (${orderNumber}) sudah kami selesaikan.`,
    "Terima kasih atas kerja samanya. Bila masih ada yang dibutuhkan, silakan ajukan request baru atau hubungi kami kembali.",
    `— ${senderName}, Tim DTIC`,
  ].join("\n\n");
  const closingMessage = closingDraft ?? defaultClosing;

  async function copyClosing() {
    try {
      await navigator.clipboard.writeText(closingMessage.trim());
    } catch {
      // Cadangan untuk konteks tanpa Clipboard API: pilih teks di kotak agar bisa disalin manual.
      document.getElementById(`${uid}-closing`)?.focus();
      (document.getElementById(`${uid}-closing`) as HTMLTextAreaElement | null)?.select();
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  function open(next: Exclude<Dialog, null>) {
    keyRef.current = crypto.randomUUID();
    setError(null);
    setFieldError({});
    setClosureChecks(CLOSURE_CHECKLIST.map(() => false));
    setFlash(null);
    setFlashLink(null);
    setNote("");
    setLink(next === "complete" || (next === "handover" && canManager) ? (lastLink ?? "") : "");
    setMessageDraft(null);
    setDraftBase(null);
    setClosingDraft(null);
    setCopied(false);
    setOrigin(window.location.origin);
    setHandedAt("");
    setNeedsRevision(null);
    setPurpose(qcStatus === "approved" ? "final" : "correction");
    setQuestion("");
    setReplySource(waNumber ? "whatsapp" : "other");
    setEvidenceIds([]);
    setEvidenceBusy(false);
    setEvidenceFailed(0);
    setEvidenceKey((k) => k + 1);
    setUploaded([]);
    setUploading(false);
    setFailedUploads(0);
    setNoFilesOk(false);
    setChannel("");
    setRecipient("");
    const defaults = defaultResultIds.filter((id) => existingResults.some((r) => r.id === id));
    setPicked(new Set(defaults));
    // Melengkapi pengiriman yang kosong: area unggah langsung terbuka (bukan "Tidak melampirkan file"), supaya tidak terlewat.
    setAttachMode(defaults.length > 0 ? "existing" : next === "handover" && deliveryEmpty ? "upload" : "none");
    setUploaderKey((k) => k + 1);
    setLinks(resultLinks);
    setPickedLinks(new Set(defaultResultLinkIds.filter((id) => resultLinks.some((l) => l.id === id))));
    setAddLinkOpen(false);
    setNewLinkUrl("");
    setNewLinkTitle("");
    setNewLinkDescription("");
    setLinkError(null);
    setDest(next === "handover" && canManager !== canRequester ? (canManager ? "manager" : "requester") : null);
    setDialog(next);
  }

  /** Pengingat: WA dibuka DI DALAM klik (tidak diblokir popup), lalu dicatat sebagai "WhatsApp dibuka · pengingat". */
  function sendReminder(number: string, r: { version: number; purpose: DeliveryPurpose }) {
    const text = composeReminderMessage({ requesterName: requester.name, senderName, title: orderTitle, orderNumber, purpose: r.purpose, version: r.version, reviewUrl: `${appUrl || window.location.origin}/riwayat?order=${encodeURIComponent(orderNumber)}&tab=files` });
    window.open(`${whatsappLink(number)}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
    void internalRequest(`/api/internal/orders/${orderId}/whatsapp-log`, "POST", { template: "review_reminder", edited: false, requestKey: crypto.randomUUID() })
      .then(() => { setFlash("Pengingat dibuka di WhatsApp dan tercatat di alur koreksi."); router.refresh(); })
      .catch(() => {});
  }

  /** Kabari Manager via WA (dibuka DI DALAM klik). Keputusan QC tetap diklik Manager di aplikasi. */
  function notifyManager(m: { name: string; whatsapp: string }) {
    const text = composeManagerQcMessage({ managerName: m.name, senderName, title: orderTitle, orderNumber, orderUrl: `${appUrl || window.location.origin}/dtic/orders/${orderId}`, note: qcNote });
    window.open(`${whatsappLink(m.whatsapp)}?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  }

  function close() {
    if (!busy) setDialog(null);
  }

  /**
   * Kirim ke pemohon: pengiriman DICATAT DULU, baru WhatsApp diarahkan. Sebelumnya WA dibuka lebih dulu — bila
   * pencatatan gagal (koneksi, file tidak valid, status sudah berubah), pemohon tetap menerima tautan Riwayat yang
   * tidak berisi apa pun. Tab kosong dibuka DI DALAM klik (tidak diblokir popup), lalu diarahkan ke WA setelah
   * berhasil, atau ditutup bila gagal.
   */
  async function confirm() {
    if (dialog === "handover" && dest === "requester" && waNumber) {
      const url = `${whatsappLink(waNumber)}?text=${encodeURIComponent(message.trim())}`;
      const tab = window.open("about:blank", "_blank");
      const ok = await submit();
      if (ok) {
        if (tab) {
          tab.opener = null;
          tab.location.href = url;
        } else window.open(url, "_blank", "noopener,noreferrer");
      } else {
        tab?.close();
        setError((prev) => `${prev ?? "Pengiriman belum tercatat."} WhatsApp tidak dibuka supaya pemohon tidak menerima tautan yang belum berisi hasil.`);
      }
      return;
    }
    void submit();
  }

  async function submit(): Promise<boolean> {
    if (!dialog) return false;
    setBusy(true);
    setError(null);
    setFieldError({});
    let body: Record<string, unknown>;
    let done: string;
    if (dialog === "handover") {
      const common = { link: link.trim() || undefined, note: note.trim() || undefined, stage };
      body =
        dest === "manager"
          ? resultIds.length > 0 || linkIds.length > 0
            ? { action: "submit_qc", method: "in_app", resultFileIds: resultIds, resultLinkIds: linkIds, handedAt: wibToIso(handedAt), ...common }
            : { action: "submit_qc", method: "external", channel: channel || undefined, recipient: recipient.trim() || undefined, handedAt: wibToIso(handedAt), ...common }
          : { action: "record_delivery", confirmSent: true, channel: waNumber ? "whatsapp" : channel || undefined, resultFileIds: resultIds, resultLinkIds: linkIds, question: question.trim() || undefined, ...common };
      done = dest === "manager" ? `Hasil diajukan ke Manager untuk diperiksa.${managerContacts.length > 0 ? " Kabari Manager lewat tombol WhatsApp di bawah agar segera diperiksa." : ""}` : `${versionLabel(purpose, nextVersion)} tercatat dikirim ke pemohon.`;
    } else if (dialog === "record_feedback") {
      body = { action: dialog, needsRevision, note: note.trim(), source: replySource, evidenceFileIds: evidenceIds };
      done = needsRevision ? "Koreksi pemohon tercatat. Tekan Perbaiki Hasil untuk mulai merevisi." : replySource === "whatsapp" ? "Persetujuan pemohon via WhatsApp tercatat." : "Persetujuan pemohon tercatat.";
    } else if (dialog === "complete") {
      body = { action: dialog, note: note.trim() || undefined, link: link.trim() || undefined, resultFileIds: resultIds, resultLinkIds: linkIds };
      done = "Pekerjaan diselesaikan.";
    } else {
      body = { action: dialog, note: note.trim() || undefined };
      done = `${ACTION_LABEL[dialog]} berhasil.`;
    }
    try {
      await internalRequest(`/api/internal/orders/${orderId}/workflow`, "POST", { ...body, requestKey: keyRef.current });
      setDialog(null);
      setFlash(done);
      setFlashLink(dialog === "handover" && dest === "requester" && reviewUrl ? reviewUrl : null);
      router.refresh();
      return true;
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        if (err.fieldErrors) setFieldError(err.fieldErrors as Record<string, string>);
      } else setError("Permintaan belum tersimpan. Coba lagi; catatan tidak akan tergandakan.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const hasAttachmentNow = resultIds.length > 0 || linkIds.length > 0;
  // Hasil FINAL tanpa file/link: alasan wajib (aturan yang sama diperiksa server, lihat checkWorkflowAction).
  const finalWithoutFiles = dest === "requester" && purpose === "final" && !hasAttachmentNow && link.trim() === "";
  const finalNeedsReason = finalWithoutFiles && note.trim().length < FINAL_NO_FILE_REASON_MIN;
  const canConfirm = (() => {
    if (busy || !dialog || uploading) return false;
    const linkOk = link.trim() === "" || URL_RE.test(link.trim());
    if (dialog === "handover") {
      // Unggahan yang GAGAL tidak boleh terlewat diam-diam: hapus atau coba lagi dulu.
      if (failedUploads > 0) return false;
      if (dest === "manager") {
        if (!linkOk) return false;
        // Dengan lampiran (file ATAU link) → sudah ada hasil yang dapat ditinjau di DTIC Nexus; tanpa
        // keduanya → keterangan penyerahan di luar aplikasi wajib.
        return resultIds.length > 0 || linkIds.length > 0 || (channel !== "" && note.trim().length >= EXTERNAL_NOTE_MIN);
      }
      if (dest === "requester") return linkOk && (!waNumber || message.trim().length > 0) && !draftStale && (hasAttachmentNow || (!deliveryEmpty && noFilesOk && !finalNeedsReason));
      return false;
    }
    if (dialog === "request_revision" || dialog === "request_access") return note.trim().length > 0;
    if (dialog === "record_feedback") return needsRevision !== null && note.trim().length > 0 && !evidenceBusy && evidenceFailed === 0;
    if (dialog === "complete") return (!completionNeedsNote || note.trim().length >= COMPLETION_NOTE_MIN) && linkOk && closureChecks.every(Boolean);
    return true;
  })();

  // Alasan tombol "Ya, Selesaikan" belum aktif — ditampilkan di footer agar jelas apa yang kurang (bukan sekadar abu-abu).
  const handoverMissing = dialog === "handover" && dest
    ? [
        failedUploads > 0 && `${failedUploads} file gagal diunggah (hapus atau coba lagi)`,
        uploading && "tunggu unggahan file selesai",
        dest === "requester" && !hasAttachmentNow && (deliveryEmpty ? "lampirkan file atau link hasil" : !noFilesOk && 'lampirkan file/link, atau centang "Kirim tanpa file hasil"'),
        dest === "requester" && draftStale && "sesuaikan pesan WhatsApp dengan file yang dipilih",
        dest === "requester" && noFilesOk && finalNeedsReason && `tulis alasan hasil final tanpa file (minimal ${FINAL_NO_FILE_REASON_MIN} karakter)`,
      ].filter((x): x is string => typeof x === "string")
    : [];
  const completeMissing = dialog === "complete"
    ? [
        !closureChecks.every(Boolean) && "centang semua butir di atas",
        completionNeedsNote && note.trim().length < COMPLETION_NOTE_MIN && `isi catatan penyelesaian (minimal ${COMPLETION_NOTE_MIN} karakter)`,
        link.trim() !== "" && !URL_RE.test(link.trim()) && "perbaiki format tautan (harus diawali https://)",
        uploading && "tunggu unggahan file selesai",
      ].filter((x): x is string => typeof x === "string")
    : [];

  const titles: Record<Exclude<Dialog, null>, { title: string; description: string; confirm: string }> = {
    handover: { title: "Pilih Tujuan Penyerahan Hasil", description: "Upload file hasil, lalu pilih tujuannya: Manager untuk QC (opsional) atau langsung ke pemohon. Penyerahan tercatat saat Anda menekan tombol kirim/ajukan.", confirm: dest === "requester" ? (waNumber ? "Kirim lewat WhatsApp" : "Catat Penyerahan") : dest === "manager" ? "Ajukan QC" : "Pilih tujuan" },
    withdraw_qc: { title: "Tarik pengajuan QC?", description: "Pengajuan dibatalkan dan pekerjaan kembali ke Sedang Dikerjakan. Riwayat pengajuan tetap tersimpan.", confirm: "Tarik Pengajuan" },
    approve_qc: { title: "Setujui hasil?", description: "Persetujuan tercatat atas nama Anda. PIC dapat melanjutkan pengiriman ke pemohon atau menyelesaikan pekerjaan.", confirm: "Ya, Setujui" },
    request_access: { title: "Minta file atau akses", description: "Gunakan bila hasil belum dapat diperiksa (file belum diterima atau tidak bisa dibuka). Pengajuan dikembalikan ke PIC tanpa keputusan atas hasil.", confirm: "Kirim Permintaan" },
    request_revision: { title: "Minta revisi", description: "Tulis apa yang perlu diperbaiki agar PIC tidak perlu menebak. Pekerjaan kembali ke PIC.", confirm: "Kirim Permintaan Revisi" },
    record_feedback: { title: "Catat balasan pemohon", description: "Pemohon membalas lewat WhatsApp? Tempel balasannya di sini agar koreksi atau persetujuannya terdokumentasi. Persetujuan belum otomatis menyelesaikan pekerjaan — lanjutkan ke Selesaikan Pekerjaan setelah ini.", confirm: "Simpan Balasan" },
    complete: {
      title: "Selesaikan Pekerjaan?",
      description: "Pastikan pekerjaan ini sudah selesai. Jika penyelesaian telah dibahas atau disepakati di luar aplikasi, kamu dapat mencatatnya di sini agar status dan riwayat pekerjaan tetap akurat.",
      confirm: "Ya, Selesaikan",
    },
  };
  const t = dialog ? titles[dialog] : null;

  const primary = actions.filter((a) => a !== "record_delivery");

  const selectedCount = resultIds.length;
  const selectedLinkCount = linkIds.length;
  const hasAttachment = selectedCount > 0 || selectedLinkCount > 0;
  const resultsBlock = (
    <section className="flex flex-col gap-3 rounded-xl border border-line p-4" aria-labelledby={`${uid}-att`} data-testid="attachments">
      <div>
        <h3 id={`${uid}-att`} className="flex items-center gap-2 text-sm font-semibold text-ink"><Paperclip className="size-4 text-ink-2" aria-hidden="true" /> Lampiran hasil (opsional)</h3>
        <p className="mt-1 text-[13px] leading-relaxed text-ink-2">
          {dest === "manager"
            ? "Lampirkan file dan/atau link hasil agar Manager dapat memeriksanya langsung di DTIC Nexus. Lewati hanya bila hasil sudah dibagikan ke Manager lewat kanal lain — jelaskan di catatan penyerahan."
            : "Jika file sudah dikirim melalui WhatsApp, email, atau media lain, Anda tidak perlu mengunggahnya kembali. Lampirkan file di sini hanya jika perlu menyimpan salinan di DTIC Nexus."}
        </p>
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Cara melampirkan file">
        {([
          ["existing", "Pilih file yang sudah ada", FolderOpen, existingResults.length > 0],
          ["upload", "Unggah file baru", FileUp, true],
          ["none", "Tidak melampirkan file", null, true],
        ] as const).filter(([, , , show]) => show).map(([v, label, Icon]) => (
          <label key={v} className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium", attachMode === v ? "border-accent bg-accent-soft text-accent" : "border-line-strong text-ink-2 hover:border-accent")}>
            <input type="radio" name={`${uid}-attach`} className="sr-only" checked={attachMode === v} onChange={() => setAttachMode(v)} disabled={busy} />
            {Icon && <Icon className="size-4" aria-hidden="true" />} {label}
          </label>
        ))}
      </div>
      {attachMode === "existing" && (
        <fieldset className="flex flex-col gap-1.5" disabled={busy}>
          <legend className="sr-only">File yang sudah tersimpan</legend>
          {existingResults.map((r) => (
            <label key={r.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink hover:bg-subtle">
              <input type="checkbox" className="size-4 accent-[#0f766e]" checked={picked.has(r.id)} onChange={(e) => setPicked((prev) => { const n = new Set(prev); if (e.target.checked) n.add(r.id); else n.delete(r.id); return n; })} />
              <span className="min-w-0 flex-1 truncate" title={r.fileName}>{r.fileName}</span>
              <span className="shrink-0 text-xs text-ink-2">{formatFileSize(r.fileSize)} · {r.statusLabel}</span>
            </label>
          ))}
        </fieldset>
      )}
      {/* Uploader tetap terpasang (agar unggahan berjalan tidak hilang), hanya ditampilkan pada mode unggah. */}
      <div className={attachMode === "upload" ? "" : "hidden"}>
        <ResultUploader key={uploaderKey} orderId={orderId} maxBytes={maxResultBytes} directMaxBytes={driveDirectMaxBytes} disabled={busy} onChange={(list, isBusy, failed) => { setUploaded(list); setUploading(isBusy); setFailedUploads(failed); }} />
        <p className="mt-2 text-xs text-ink-2">File baru tersimpan privat sebagai draf sampai Anda mengonfirmasi. Menyimpan file belum berarti hasil sudah diserahkan.</p>
      </div>

      {/* Link hasil — TERPISAH dari mode lampiran file di atas (bisa dikombinasikan): untuk hasil yang
          bukan dokumen, mis. website yang sudah online, repo, atau hosting lain. */}
      <div className="border-t border-line pt-3">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-ink"><Link2 className="size-4 text-ink-2" aria-hidden="true" /> Link hasil (opsional)</h4>
        <p className="mt-1 text-[13px] text-ink-2">Untuk hasil yang bukan dokumen, mis. website yang sudah online — tidak perlu diunggah sebagai ZIP.</p>
        {links.length > 0 && (
          <fieldset className="mt-2 flex flex-col gap-1.5" disabled={busy}>
            <legend className="sr-only">Link yang sudah tersimpan</legend>
            {links.map((l) => (
              <label key={l.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-ink hover:bg-subtle">
                <input type="checkbox" className="size-4 accent-[#0f766e]" checked={pickedLinks.has(l.id)} onChange={(e) => setPickedLinks((prev) => { const n = new Set(prev); if (e.target.checked) n.add(l.id); else n.delete(l.id); return n; })} />
                <span className="min-w-0 flex-1 truncate" title={l.url}>{l.title}</span>
              </label>
            ))}
          </fieldset>
        )}
        {addLinkOpen ? (
          <div className="mt-2 flex flex-col gap-2 rounded-lg border border-line-strong p-3">
            <Field label="URL Hasil" htmlFor={`${uid}-lurl`} hint="Wajib https://.">
              <Input id={`${uid}-lurl`} type="url" inputMode="url" placeholder="https://" value={newLinkUrl} onChange={(e) => setNewLinkUrl(e.target.value)} disabled={addingLink} />
            </Field>
            <Field label="Nama/Judul Hasil" htmlFor={`${uid}-ltitle`}>
              <Input id={`${uid}-ltitle`} value={newLinkTitle} onChange={(e) => setNewLinkTitle(e.target.value)} maxLength={200} disabled={addingLink} />
            </Field>
            <Field label="Keterangan" htmlFor={`${uid}-ldesc`} hint="Opsional.">
              <Textarea id={`${uid}-ldesc`} value={newLinkDescription} onChange={(e) => setNewLinkDescription(e.target.value)} maxLength={1000} disabled={addingLink} className="min-h-16" />
            </Field>
            {linkError && <p role="alert" className="text-sm text-bad">{linkError}</p>}
            <div className="flex gap-2">
              <Button size="sm" onClick={addLink} loading={addingLink} disabled={!newLinkUrl.trim() || !newLinkTitle.trim()}>Tambah Link</Button>
              <Button size="sm" variant="ghost" onClick={() => setAddLinkOpen(false)} disabled={addingLink}>Batal</Button>
            </div>
          </div>
        ) : (
          <Button size="sm" variant="secondary" className="mt-2" icon={<Plus className="size-3.5" aria-hidden="true" />} onClick={() => setAddLinkOpen(true)} disabled={busy}>Tambah Link</Button>
        )}
      </div>

      <p className="text-[13px] text-ink-2" data-testid="attachments-summary">
        {selectedCount > 0 || selectedLinkCount > 0
          ? [selectedCount > 0 ? `${selectedCount} file` : null, selectedLinkCount > 0 ? `${selectedLinkCount} link` : null].filter(Boolean).join(" + ") + " akan dikaitkan dengan penyerahan ini."
          : "Tidak ada file atau link yang dilampirkan."}
      </p>
    </section>
  );

  return (
    <div className="flex flex-col gap-3">
      {flash && (
        <Alert kind="success">
          {flash}
          {flashLink && (
            <a href={flashLink} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex items-center gap-1 font-semibold underline" data-testid="open-requester-view">
              <ExternalLink className="size-3.5" aria-hidden="true" /> Buka halaman pemohon
            </a>
          )}
        </Alert>
      )}
      <div className="flex flex-col gap-2" data-testid="qc-actions">
        {primary.map((a) => {
          if (a === "submit_qc") return (
            <Button key={a} icon={<Send className="size-4" />} onClick={() => open("handover")} className="w-full justify-center">{HANDOVER_BUTTON_LABEL}</Button>
          );
          if (a === "approve_qc") return <Button key={a} icon={<ShieldCheck className="size-4" />} onClick={() => open("approve_qc")} className="w-full justify-center">{ACTION_LABEL.approve_qc}</Button>;
          if (a === "request_access") return <Button key={a} variant="secondary" icon={<KeyRound className="size-4" />} onClick={() => open("request_access")} className="w-full justify-center">{ACTION_LABEL.request_access}</Button>;
          if (a === "request_revision") return <Button key={a} variant="danger" icon={<Undo2 className="size-4" />} onClick={() => open("request_revision")} className="w-full justify-center">{ACTION_LABEL.request_revision}</Button>;
          if (a === "record_feedback") return <Button key={a} variant="secondary" icon={<MessageSquareReply className="size-4" />} onClick={() => open("record_feedback")} className="w-full justify-center">{ACTION_LABEL.record_feedback}</Button>;
          if (a === "withdraw_qc") return <Button key={a} variant="ghost" size="sm" icon={<Undo2 className="size-4" />} onClick={() => open("withdraw_qc")} className="justify-center">{ACTION_LABEL.withdraw_qc}</Button>;
          // Belum ada review: jalur utama adalah Ajukan QC / serahkan ke pemohon; menutup langsung dibuat
          // kurang menonjol dan diberi label jujur agar tidak ditekan karena mengira "sudah selesai".
          if (!reviewed) return <Button key={a} variant="secondary" size="sm" icon={<CheckCircle2 className="size-4" />} onClick={() => open("complete")} className="w-full justify-center border-[#0f766e]! bg-[#e3f3ef]! font-semibold text-[#0b5c55]! hover:bg-[#d2ece6]!">Selesaikan tanpa review</Button>;
          return <Button key={a} variant="secondary" icon={<CheckCircle2 className="size-4" />} onClick={() => open("complete")} className="w-full justify-center">{ACTION_LABEL.complete}</Button>;
        })}
        {qcStatus === "pending" && actions.includes("withdraw_qc") && managerContacts.length > 0 && (
          <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-subtle p-3" data-testid="notify-manager">
            <p className="text-[13px] text-ink-2">Hasil menunggu pemeriksaan. Kabari Manager agar segera diperiksa — keputusan QC tetap dicatat Manager di aplikasi.</p>
            {managerContacts.map((m) => (
              <Button key={m.whatsapp} variant="secondary" size="sm" icon={<MessageCircle className="size-4" aria-hidden="true" />} onClick={() => notifyManager(m)} className="w-full justify-center">
                {`Kabari ${m.name} via WA`}
              </Button>
            ))}
          </div>
        )}
        {reminder && waNumber && (
          <div className="flex flex-col gap-1.5 rounded-xl border border-warn/40 bg-warn-soft p-3" data-testid="wa-reminder">
            <p className="text-[13px] text-[#7a4a06]">Belum ada tanggapan untuk <strong>{versionLabel(reminder.purpose, reminder.version)}</strong> sejak {formatDateTime(reminder.sentAt)}.</p>
            <Button variant="secondary" icon={<BellRing className="size-4" aria-hidden="true" />} onClick={() => sendReminder(waNumber, reminder)} className="w-full justify-center border-warn/50! text-[#7a4a06]!">
              Ingatkan Pemohon via WA
            </Button>
          </div>
        )}
        {!canManager && canRequester && (
          <Button variant="secondary" icon={<Send className="size-4" />} onClick={() => open("handover")} className="w-full justify-center">
            {/* Manager sudah ACC & "Ke Manager" tidak lagi ditawarkan (lihat checkWorkflowAction) — ini
                giliran PERTAMA meneruskan hasil yang sudah disetujui ke pemohon, bukan "kirim ULANG". */}
            {deliveryEmpty ? (fileReported ? "Kirim Ulang File ke Pemohon" : "Tambahkan File ke Pengiriman") : qcStatus === "approved" ? "Ajukan ke Pemohon" : "Kirim Ulang ke Pemohon"}
          </Button>
        )}
      </div>

      <Modal
        open={dialog !== null}
        onClose={close}
        size={dialog === "handover" || dialog === "complete" ? "wide" : "md"}
        title={t?.title ?? ""}
        description={t?.description}
        footer={
          <>
            {[...completeMissing, ...handoverMissing].length > 0 && !busy && (
              <p className="mr-auto self-center text-[13px] leading-snug text-ink-2" data-testid={dialog === "complete" ? "complete-missing" : "handover-missing"}>
                Agar tombol aktif: {[...completeMissing, ...handoverMissing].join("; ")}.
              </p>
            )}
            <Button variant="secondary" onClick={close} disabled={busy}>Batal</Button>
            <Button onClick={confirm} loading={busy} disabled={!canConfirm} variant={dialog === "request_revision" ? "danger" : "primary"}>{t?.confirm}</Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 text-[15px]">
          {dialog && (
            <p className="rounded-xl bg-subtle px-3 py-2.5 text-sm text-ink-2" data-testid="qc-dialog-order">
              <span className="font-medium text-ink">{orderTitle}</span> · <span className="font-mono">{orderNumber}</span>
            </p>
          )}

          {dialog === "handover" && (
            <>
              {/* Pilihan tujuan HANYA ditampilkan bila keduanya benar-benar tersedia — bila cuma satu jalur
                  yang mungkin (kasus paling umum: hanya "Ke Manager"), tampilkan pernyataan statis saja
                  agar dialog tidak menyodorkan pilihan yang sebenarnya bukan pilihan. */}
              {canManager && canRequester ? (
                <fieldset className="grid gap-3 sm:grid-cols-2" disabled={busy}>
                  <legend className="mb-2 text-sm font-semibold text-ink">Tujuan penyerahan</legend>
                  {([
                    ["manager", "Ke Manager", "Serahkan hasil untuk pemeriksaan QC oleh Manager.", Users, canManager],
                    ["requester", "Langsung ke Pemohon", "Catat penyerahan hasil langsung kepada pemohon tanpa melalui QC Manager.", UserCheck, canRequester],
                  ] as const).map(([value, label, hint, Icon, enabled]) => (
                    <label key={value} className={cn("flex cursor-pointer gap-3 rounded-xl border-2 p-4 transition-colors motion-reduce:transition-none", dest === value ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong", !enabled && "cursor-not-allowed opacity-50")}>
                      <input type="radio" name={`${uid}-dest`} value={value} checked={dest === value} disabled={!enabled} onChange={() => setDest(value)} className="mt-1 accent-[#0f766e]" />
                      <span>
                        <span className="flex items-center gap-2 font-semibold text-ink"><Icon className="size-4 text-accent" aria-hidden="true" /> {label}</span>
                        <span className="mt-0.5 block text-sm text-ink-2">{hint}</span>
                      </span>
                    </label>
                  ))}
                </fieldset>
              ) : (
                <p className="flex items-center gap-2 text-sm font-medium text-ink">
                  {dest === "manager" ? <Users className="size-4 text-accent" aria-hidden="true" /> : <UserCheck className="size-4 text-accent" aria-hidden="true" />}
                  Diajukan ke {dest === "manager" ? "Manager" : "Pemohon"}
                </p>
              )}

              {dest && (
                <section className="rounded-xl bg-subtle p-4 text-sm" aria-label="Informasi tujuan" data-testid={dest === "manager" ? "qc-manager-recipient" : "qc-whatsapp"}>
                  {dest === "manager" ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <p><span className="text-ink-2">Ditujukan ke:</span> <span className="font-medium text-ink">{managerNames.length ? `Manager (${managerNames.join(", ")})` : "Manager"}</span></p>
                      <p><span className="text-ink-2">Status QC saat ini:</span> <span className="font-medium text-ink">{QC_STATUS_LABEL[qcStatus]}</span></p>
                      <p className="text-[13px] text-ink-2 sm:col-span-2">Mengajukan QC belum berarti disetujui. Manager dapat menyetujui, meminta revisi, atau meminta file/akses bila belum bisa memeriksa.</p>
                      {managerContacts.length > 0 && <p className="text-[13px] text-ink-2 sm:col-span-2">Setelah diajukan, Anda dapat mengabari Manager lewat WhatsApp dengan tautan langsung ke pekerjaan ini.</p>}
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      <p><span className="text-ink-2">Pemohon:</span> <span className="font-medium text-ink">{requester.name}</span></p>
                      {waNumber ? (
                        <p className="font-mono text-ink">{formatWhatsappDisplay(waNumber)}</p>
                      ) : (
                        <p className="text-ink-2">Nomor WhatsApp pemohon belum tersedia (pengajuan lama).</p>
                      )}
                      <p><span className="text-ink-2">Status QC:</span> <span className="font-medium text-ink">{QC_STATUS_LABEL[qcStatus]}</span></p>
                    </div>
                  )}
                </section>
              )}

              {/* Ke Manager: hanya field yang relevan untuk pemeriksaan QC internal (media/catatan HANYA
                  muncul sebagai jalan keluar bila PIC benar-benar tidak melampirkan file di sini — mis.
                  sudah dibagikan ke Manager lewat kanal lain). Tahap/Waktu/Penerima/Tautan eksternal (field
                  pencatatan serah-terima) hanya relevan untuk penyerahan LANGSUNG ke pemohon, lihat di bawah. */}
              {dest === "manager" && (
                <section className="flex flex-col gap-4" aria-labelledby={`${uid}-info`}>
                  <h3 id={`${uid}-info`} className="text-sm font-semibold text-ink">Informasi penyerahan</h3>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {hasAttachment ? (
                      <div className="sm:col-span-2">
                        <span className="mb-1.5 block text-sm font-medium text-ink">Media penyerahan</span>
                        <p className="flex items-center gap-2 rounded-xl border border-line bg-subtle px-3 py-2.5 text-sm text-ink">
                          <Paperclip className="size-4 text-accent" aria-hidden="true" /> {HANDOVER_CHANNEL_LABEL.dtic_nexus}
                          <span className="text-[13px] text-ink-2">— file/link disimpan dan statusnya dilacak langsung di sini.</span>
                        </p>
                      </div>
                    ) : (
                      <Field
                        label="Media penyerahan"
                        htmlFor={`${uid}-ch`}
                        required
                        error={fieldError.channel}
                        hint="Wajib bila tidak melampirkan file atau link."
                      >
                        <Select id={`${uid}-ch`} value={channel} onChange={(e) => setChannel(e.target.value as HandoverChannel | "")} disabled={busy}>
                          <option value="">Pilih media</option>
                          {HANDOVER_CHANNELS.map((c) => <option key={c} value={c}>{HANDOVER_CHANNEL_LABEL[c]}</option>)}
                        </Select>
                      </Field>
                    )}
                    <Field
                      label="Catatan penyerahan (internal)"
                      htmlFor={`${uid}-note`}
                      required={!hasAttachment}
                      error={fieldError.note}
                      hint={`Catatan ini digunakan untuk komunikasi internal antara PIC, manager, dan reviewer QC. Jangan masukkan informasi yang ditujukan khusus untuk pemohon.${!hasAttachment ? ` Wajib (minimal ${EXTERNAL_NOTE_MIN} karakter) bila tidak melampirkan file/link, mis. "Sudah dikirim ke WhatsApp Manager".` : ""}`}
                      className={hasAttachment ? "sm:col-span-2" : undefined}
                    >
                      <Textarea id={`${uid}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} disabled={busy} className="min-h-20" />
                    </Field>
                  </div>
                </section>
              )}

              {dest === "requester" && (
                <section className="flex flex-col gap-4" aria-labelledby={`${uid}-info`}>
                  <fieldset className="grid gap-2 sm:grid-cols-2" disabled={busy} data-testid="delivery-purpose">
                    <legend className="mb-2 text-sm font-semibold text-ink">Jenis kiriman · {versionLabel(purpose, nextVersion)}</legend>
                    {([
                      ["correction", "Minta koreksi (draf)", "Pemohon diminta mengecek dan memberi koreksi."],
                      ["final", "Hasil final", "Hasil akhir untuk disetujui pemohon."],
                    ] as const).map(([v, label, hint]) => (
                      <label key={v} className={cn("flex cursor-pointer gap-2.5 rounded-xl border p-3 text-sm", purpose === v ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong")}>
                        <input type="radio" name={`${uid}-purpose`} checked={purpose === v} onChange={() => { setPurpose(v); setMessageDraft(null); }} className="mt-0.5 accent-[#0f766e]" />
                        <span><span className="block font-medium text-ink">{label}</span><span className="block text-[13px] text-ink-2">{hint}</span></span>
                      </label>
                    ))}
                  </fieldset>
                  <Field label="Pertanyaan untuk pemohon" htmlFor={`${uid}-q`} hint="Opsional. Ikut di pesan WhatsApp dan tampil di halaman Riwayat pemohon, mis. &quot;Warna logonya begini oke?&quot;">
                    <Textarea id={`${uid}-q`} value={question} onChange={(e) => { setQuestion(e.target.value); setMessageDraft(null); }} maxLength={500} disabled={busy} className="min-h-14" />
                  </Field>
                  <h3 id={`${uid}-info`} className="text-sm font-semibold text-ink">Pratinjau pesan{waNumber ? " WhatsApp" : ""}</h3>
                  {waNumber ? (
                    <div className="rounded-xl bg-[#e7f5ec] p-3" data-testid="wa-preview">
                      <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-ink-2"><MessageCircle className="size-3.5" aria-hidden="true" /> Ke {requester.name} · {formatWhatsappDisplay(waNumber)}</p>
                      <Textarea aria-label="Isi pesan WhatsApp" value={message} onChange={(e) => { if (messageDraft === null) setDraftBase(defaultMessage); setMessageDraft(e.target.value); }} maxLength={1500} disabled={busy} className="min-h-40 bg-white" />
                      <p className="mt-2 text-[13px] text-ink-2">Anda dapat mengubah pesan. WhatsApp akan terbuka dengan pesan ini; tekan kirim di WhatsApp untuk menyelesaikannya.{sendFiles.length > 0 ? " File dikirim sebagai satu tautan ke halaman hasil. Bila ingin melampirkan file langsung, seret berkas aslinya ke percakapan WhatsApp setelah terbuka." : ""}</p>
                      {draftStale && (
                        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-warn/40 bg-warn-soft p-2.5 text-[13px] text-[#7a4a06]" role="alert" data-testid="wa-draft-stale">
                          <p>Anda mengubah file/versi setelah mengedit pesan — daftar file di pesan mungkin tidak sama dengan yang akan tercatat dan terlihat pemohon di Riwayat.</p>
                          <div className="flex flex-wrap gap-2">
                            <Button size="sm" onClick={() => { setMessageDraft(null); setDraftBase(null); }}>Susun ulang pesan</Button>
                            <Button size="sm" variant="secondary" onClick={() => setDraftBase(defaultMessage)}>Tetap pakai pesan saya</Button>
                          </div>
                        </div>
                      )}
                    </div>
                  ) : (
                    <Field label="Media penyerahan" htmlFor={`${uid}-ch`} error={fieldError.channel}>
                      <Select id={`${uid}-ch`} value={channel} onChange={(e) => setChannel(e.target.value as HandoverChannel | "")} disabled={busy}>
                        <option value="">Pilih media</option>
                        {SELECTABLE_HANDOVER_CHANNELS.map((c) => <option key={c} value={c}>{c === "direct" ? "Langsung kepada pemohon" : HANDOVER_CHANNEL_LABEL[c]}</option>)}
                      </Select>
                    </Field>
                  )}
                  <Field
                    label={finalWithoutFiles ? "Alasan hasil final tanpa file (internal)" : "Catatan penyerahan (internal)"}
                    htmlFor={`${uid}-note`}
                    required={finalWithoutFiles}
                    error={fieldError.note}
                    hint={finalWithoutFiles ? `Wajib (minimal ${FINAL_NO_FILE_REASON_MIN} karakter) — mis. "File dikirim langsung di WhatsApp karena ukurannya besar". Tidak terlihat oleh pemohon.` : "Opsional. Tidak terlihat oleh pemohon."}
                  >
                    <Textarea id={`${uid}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} disabled={busy} className="min-h-16" />
                  </Field>
                  {deliveryEmpty && (
                    <Alert kind="warning">{fileReported ? <>Pemohon melaporkan <strong>file tidak bisa dibuka atau tidak ditemukan</strong>. Lampirkan ulang file atau link hasil di bawah, lalu kirim.</> : <>Pengiriman sebelumnya tercatat <strong>tanpa file atau link hasil</strong>, jadi pemohon belum bisa melihat hasilnya. Lampirkan file atau link di bawah untuk melengkapinya.</>}</Alert>
                  )}
                </section>
              )}

              {dest && resultsBlock}
              {dest === "requester" && (
                <section className="rounded-xl border border-teal/30 bg-[#f3faf8] p-4" aria-label="Yang akan dilihat pemohon" data-testid="requester-preview">
                  <h3 className="text-sm font-semibold text-ink">Yang akan dilihat pemohon di Riwayat</h3>
                  <div className="mt-2 rounded-lg border border-line bg-surface p-3 text-[13px]">
                    <p className="font-semibold text-navy">{versionLabel(purpose, nextVersion)} <span className="ml-1 rounded-full bg-teal/10 px-2 py-0.5 text-[11px] font-medium text-teal">Terbaru</span></p>
                    {question.trim() && <p className="mt-1.5 text-ink"><span className="font-medium text-teal">Pertanyaan dari PIC:</span> {question.trim()}</p>}
                    {sendFiles.length > 0 || links.some((l) => pickedLinks.has(l.id)) || link.trim() ? (
                      <ul className="mt-1.5 flex flex-col gap-1 text-ink">
                        {sendFiles.map((f) => <li key={f.id} className="truncate">📄 {f.fileName}</li>)}
                        {links.filter((l) => pickedLinks.has(l.id)).map((l) => <li key={l.id} className="truncate">🔗 {l.title}</li>)}
                        {link.trim() && <li className="truncate">🔗 {link.trim()}</li>}
                      </ul>
                    ) : (
                      <p className="mt-1.5 text-warn">Tidak ada file — pemohon hanya melihat keterangan &quot;hasil dikirim langsung oleh PIC{waNumber ? " lewat WhatsApp" : ""}&quot;. Pastikan Anda melampirkan file di chat WhatsApp.</p>
                    )}
                    <p className="mt-2 text-ink-3">+ tombol Setujui Hasil / Minta Revisi</p>
                  </div>
                </section>
              )}
              {dest === "requester" && !hasAttachmentNow && !deliveryEmpty && (
                <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-line p-3 text-sm text-ink" data-testid="send-without-files">
                  <input type="checkbox" checked={noFilesOk} onChange={(e) => setNoFilesOk(e.target.checked)} disabled={busy} className="mt-0.5 size-4" />
                  <span>Kirim <strong>tanpa file hasil</strong> (hasilnya sudah dikirim lewat media lain, atau memang tidak ada file). Pemohon tidak akan melihat file apa pun di Riwayatnya.</span>
                </label>
              )}

            </>
          )}

          {dialog === "record_feedback" && (
            <fieldset className="flex flex-wrap gap-2" disabled={busy} data-testid="reply-source">
              <legend className="mb-2 text-sm font-medium text-ink">Balasan diterima lewat</legend>
              {([["whatsapp", "WhatsApp"], ["other", "Media lain (telepon, langsung, email)"]] as const).map(([v, label]) => (
                <label key={v} className={cn("inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium", replySource === v ? "border-accent bg-accent-soft text-accent" : "border-line-strong text-ink-2 hover:border-accent")}>
                  <input type="radio" name={`${uid}-src`} className="sr-only" checked={replySource === v} onChange={() => setReplySource(v)} />
                  {v === "whatsapp" && <MessageCircle className="size-4" aria-hidden="true" />} {label}
                </label>
              ))}
            </fieldset>
          )}

          {dialog === "record_feedback" && (
            <fieldset className="flex flex-col gap-2" disabled={busy}>
              <legend className="mb-1 text-sm font-medium text-ink">Keputusan pemohon<span className="ml-0.5 text-bad" aria-hidden="true">*</span></legend>
              {([[true, "Minta koreksi / revisi", "Status menjadi Perlu Revisi — tekan Perbaiki Hasil, lalu kirim versi berikutnya."], [false, replySource === "whatsapp" ? "Disetujui (mis. pemohon membalas \"OK\" di WhatsApp)" : "Disetujui pemohon", replySource === "whatsapp" ? "Tercatat \"Disetujui via WhatsApp\" atas nama Anda beserta buktinya. Belum otomatis Selesai — lanjutkan ke Selesaikan Pekerjaan." : "Belum otomatis Selesai — lanjutkan ke Selesaikan Pekerjaan setelah ini untuk menutup pekerjaan."]] as const).map(([v, label, hint]) => (
                <label key={label} className={cn("flex cursor-pointer gap-3 rounded-xl border p-3 text-sm", needsRevision === v ? "border-accent bg-accent-soft" : "border-line")}>
                  <input type="radio" name={`${uid}-rev`} checked={needsRevision === v} onChange={() => setNeedsRevision(v)} className="mt-1 accent-[#0f766e]" />
                  <span><span className="block font-medium text-ink">{label}</span><span className="block text-ink-2">{hint}</span></span>
                </label>
              ))}
            </fieldset>
          )}

          {dialog === "complete" && (
            <>
              {!reviewed && (
                <div data-testid="complete-no-review"><Alert kind="warning">Pekerjaan ini belum direview Manager maupun pemohon. Sebaiknya ajukan QC ke Manager atau serahkan ke pemohon lebih dulu. Bila tetap ditutup, tulis alasannya; pekerjaan akan diberi penanda &quot;Ditutup tanpa review&quot; yang terlihat oleh Manager.</Alert></div>
              )}
              {completionNeedsNote && (
                <Alert kind="info">Pemohon belum tercatat menyetujui hasil ini (baik karena belum ada pengiriman yang tercatat, maupun sudah dikirim tapi belum ada keputusan pemohon). Tuliskan keterangan sesuai kondisi sebenarnya, mis. &quot;Hasil sudah dikirim melalui WhatsApp&quot; atau &quot;Penyelesaian sudah disepakati langsung dengan pemohon&quot;. Penyelesaian tidak membuat catatan pengiriman atau persetujuan baru.</Alert>
              )}
              <fieldset className="flex flex-col gap-2 rounded-xl border border-line p-3" disabled={busy}>
                <legend className="px-1 text-sm font-medium text-ink">Pastikan sebelum menutup pekerjaan ini<span className="ml-0.5 text-bad" aria-hidden="true">*</span></legend>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-lg bg-accent-soft px-2.5 py-2 text-sm font-semibold text-accent">
                  <input
                    type="checkbox"
                    checked={closureChecks.every(Boolean)}
                    onChange={(e) => setClosureChecks(CLOSURE_CHECKLIST.map(() => e.target.checked))}
                    className="size-4"
                  />
                  <span>Centang semua</span>
                </label>
                {CLOSURE_CHECKLIST.map((item, i) => (
                  <label key={item} className="flex cursor-pointer items-start gap-2.5 text-sm text-ink">
                    <input
                      type="checkbox"
                      checked={closureChecks[i] ?? false}
                      onChange={(e) => setClosureChecks((prev) => prev.map((c, j) => (j === i ? e.target.checked : c)))}
                      className="mt-0.5 size-4 accent-[#0f766e]"
                    />
                    <span>{item}</span>
                  </label>
                ))}
              </fieldset>
              {resultsBlock}
              <section className="flex flex-col gap-2 rounded-xl bg-[#e7f5ec] p-3" aria-label="Pesan penutup untuk pemohon" data-testid="closing-message">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink"><MessageCircle className="size-4" aria-hidden="true" /> Pesan penutup untuk pemohon (opsional)</h3>
                <Textarea id={`${uid}-closing`} aria-label="Isi pesan penutup" value={closingMessage} onChange={(e) => setClosingDraft(e.target.value)} maxLength={1500} disabled={busy} className="min-h-32 bg-white" />
                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="secondary" icon={<Copy className="size-3.5" aria-hidden="true" />} onClick={copyClosing} disabled={busy || !closingMessage.trim()}>{copied ? "Tersalin" : "Salin pesan"}</Button>
                  {requester.whatsapp && (
                    <a href={`${whatsappLink(requester.whatsapp)}?text=${encodeURIComponent(closingMessage.trim())}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong bg-surface px-3 text-[13px] font-medium text-accent hover:bg-accent-soft">
                      <MessageCircle className="size-3.5" aria-hidden="true" /> Kirim lewat WhatsApp
                    </a>
                  )}
                </div>
                <p className="text-[13px] text-ink-2">Salin atau kirim pesan ini ke pemohon bila perlu. Pekerjaan baru dianggap selesai setelah Anda menekan &quot;Ya, Selesaikan&quot;.</p>
              </section>
              <p className="text-[13px] text-ink-2">Upload file tidak wajib bila pekerjaan tidak menghasilkan file. Penyelesaian tidak menandai file sebagai terkirim.</p>
              <Field label="Tautan referensi hasil" htmlFor={`${uid}-clink`} error={fieldError.link} hint="Opsional.">
                <Input id={`${uid}-clink`} type="url" inputMode="url" placeholder="https://" value={link} onChange={(e) => setLink(e.target.value)} disabled={busy} />
              </Field>
            </>
          )}

          {dialog && dialog !== "handover" && (
            <Field
              label={dialog === "request_revision" ? "Instruksi revisi" : dialog === "record_feedback" ? (replySource === "whatsapp" ? "Balasan WhatsApp pemohon" : "Ringkasan balasan pemohon") : dialog === "complete" ? "Catatan penyelesaian" : "Catatan"}
              htmlFor={`${uid}-note`}
              required={dialog === "request_revision" || dialog === "record_feedback" || (dialog === "complete" && completionNeedsNote)}
              error={fieldError.note}
              hint={dialog === "complete" && completionNeedsNote ? `Minimal ${COMPLETION_NOTE_MIN} karakter.` : dialog === "record_feedback" ? (replySource === "whatsapp" ? "Tempel balasan pemohon apa adanya dari WhatsApp. Bila berisi koreksi, teks ini tampil di Riwayat pemohon sebagai catatan revisinya." : "Ringkas tanggapan pemohon. Bila berisi koreksi, teks ini tampil di Riwayat pemohon sebagai catatan revisinya.") : undefined}
            >
              <Textarea id={`${uid}-note`} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} disabled={busy} placeholder={dialog === "record_feedback" && replySource === "whatsapp" ? "mis. \"OK kak, sudah sesuai 👍\" atau \"Logonya dibesarkan sedikit ya\"" : undefined} />
            </Field>
          )}
          {dialog === "record_feedback" && (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink">Screenshot balasan <span className="font-normal text-ink-2">(opsional, maks. 5)</span></span>
              <WaEvidencePicker key={evidenceKey} orderId={orderId} disabled={busy} onChange={onEvidence} />
              <p className="text-[13px] text-ink-2">Bukti tersimpan privat untuk tim DTIC; tidak terlihat oleh pemohon.</p>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-bad">{error}</p>}
        </div>
      </Modal>
    </div>
  );
}
