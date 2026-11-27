/**
 * Alur Koreksi via WhatsApp (MURNI: tanpa I/O, diuji unit).
 *
 * WhatsApp tetap jalur komunikasi utama PIC ↔ pemohon (dari nomor pribadi PIC). DTIC Nexus menempel padanya:
 *  1. PIC mengirim draf/hasil → pesan WA siap kirim berisi versi, pertanyaan, dan SATU tautan halaman hasil.
 *  2. Pemohon membalas di WA (atau menekan Setuju/Revisi di tautan).
 *  3. PIC mencatat balasan WA (teks + screenshot opsional) → keputusan & buktinya terdokumentasi.
 *  4. Belum ada tanggapan setelah REMINDER_WORKING_DAYS hari kerja → tombol "Ingatkan via WA".
 */

export type DeliveryPurpose = "correction" | "final";

/** Pengingat muncul setelah sekian hari kerja (Senin–Jumat, WIB) tanpa tanggapan pemohon. */
export const REMINDER_WORKING_DAYS = 2;

const kak = (name: string) => (name.trim() ? `Kak ${name.trim()}` : "Kak");

export function versionLabel(purpose: DeliveryPurpose, version: number): string {
  return purpose === "final" ? `Hasil final (v${version})` : `Draf v${version}`;
}

export type HandoverMessageInput = {
  requesterName: string;
  senderName: string;
  title: string;
  orderNumber: string;
  purpose: DeliveryPurpose;
  /** Nomor versi pengiriman ini (pengiriman ke pemohon ke-N). */
  version: number;
  question: string;
  fileNames: string[];
  links: { title: string; url: string }[];
  /** Tautan halaman hasil di Riwayat (kosong bila origin belum diketahui). */
  reviewUrl: string;
};

/** Pesan WA saat PIC mengirim draf (minta koreksi) atau hasil final ke pemohon. */
export function composeHandoverMessage(m: HandoverMessageInput): string {
  const label = versionLabel(m.purpose, m.version);
  const p: string[] = [
    `Halo ${kak(m.requesterName)} 👋 Saya ${m.senderName} dari Tim DTIC.`,
    m.purpose === "final"
      ? `Berikut *${label}* untuk *${m.title}* (${m.orderNumber}).`
      : `Berikut *${label}* untuk *${m.title}* (${m.orderNumber}) — mohon dicek dan dikoreksi ya.`,
  ];
  const q = m.question.trim();
  if (q) p.push(`❓ ${q}`);
  if (m.fileNames.length > 0) p.push([`Berisi ${m.fileNames.length} file:`, ...m.fileNames.map((f) => `• ${f}`)].join("\n"));
  if (m.links.length > 0) p.push(["Tautan hasil:", ...m.links.map((l) => `• ${l.title}: ${l.url}`)].join("\n"));
  const hasFiles = m.fileNames.length > 0 || m.links.length > 0;
  // Tanpa file/tautan di sistem: JANGAN menjanjikan file di tautan (kasus nyata DTIC-2026-00036 — pemohon membuka
  // tautan dan tidak menemukan apa pun). Hasil dilampirkan langsung di percakapan; tautan hanya untuk menanggapi.
  if (!hasFiles) p.push("📎 File hasil saya lampirkan langsung di percakapan ini.");
  if (m.reviewUrl) p.push(hasFiles ? `📎 Lihat file & beri tanggapan: ${m.reviewUrl}` : `Beri tanggapan (setuju/revisi) di: ${m.reviewUrl}`);
  p.push(
    m.purpose === "final"
      ? "Balas *OK* bila sudah sesuai, atau tulis bagian yang masih perlu diperbaiki ya, Kak 🙏"
      : "Balas *OK* kalau sudah sesuai, atau tulis koreksinya ya, Kak 🙏",
  );
  return p.join("\n\n");
}

export type ReminderMessageInput = {
  requesterName: string;
  senderName: string;
  title: string;
  orderNumber: string;
  purpose: DeliveryPurpose;
  version: number;
  reviewUrl: string;
};

/** Pengingat sopan saat pemohon belum menanggapi kiriman terakhir. */
export function composeReminderMessage(m: ReminderMessageInput): string {
  const p = [
    `Halo ${kak(m.requesterName)} 👋 Saya ${m.senderName} dari Tim DTIC.`,
    `Mau mengingatkan, *${versionLabel(m.purpose, m.version)}* untuk *${m.title}* (${m.orderNumber}) sudah kami kirim dan masih menunggu tanggapan Kakak.`,
  ];
  if (m.reviewUrl) p.push(`📎 File bisa dilihat di: ${m.reviewUrl}`);
  p.push("Balas *OK* kalau sudah sesuai, atau tulis koreksinya ya, Kak. Terima kasih 🙏");
  return p.join("\n\n");
}

/** Tanggal kalender WIB "YYYY-MM-DD" dan hari dalam minggu (0 = Minggu). */
function wibDay(d: Date): { key: string; dow: number } {
  const w = new Date(d.getTime() + 7 * 3_600_000);
  return { key: w.toISOString().slice(0, 10), dow: w.getUTCDay() };
}

/**
 * Jumlah hari kerja (Senin–Jumat, WIB) yang SUDAH LEWAT penuh sejak `from` sampai `to`. Hari pengiriman
 * sendiri tidak dihitung; dihitung hari kerja setelahnya yang sudah berakhir. Libur nasional tidak dihitung
 * khusus (cukup akhir pekan) — pengingat hanya tombol bantu, tidak mengubah status apa pun.
 */
export function workingDaysElapsed(from: Date, to: Date): number {
  if (to.getTime() <= from.getTime()) return 0;
  const start = wibDay(from).key;
  const today = wibDay(to).key;
  let n = 0;
  // Iterasi per hari kalender dari hari SETELAH pengiriman sampai KEMARIN (hari ini belum selesai).
  const cursor = new Date(`${start}T00:00:00Z`);
  for (;;) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const key = cursor.toISOString().slice(0, 10);
    if (key >= today) break;
    const dow = cursor.getUTCDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  return n;
}

export function reminderDue(lastDeliveryAt: Date, now: Date, afterWorkingDays = REMINDER_WORKING_DAYS): boolean {
  return workingDaysElapsed(lastDeliveryAt, now) >= afterWorkingDays;
}

/** Tujuan pengiriman ditentukan dari tahap yang tercatat: "final" = hasil final; selain itu = draf minta koreksi. */
export const purposeOfStage = (stage: string | null | undefined): DeliveryPurpose => (stage === "final" ? "final" : "correction");

// ---------------------------------------------------------------- linimasa koreksi

type Ev = { id?: string; kind: string; at: string; actorName: string | null; stage?: string | null; summary?: string | null; needsRevision?: boolean | null; detail: Record<string, unknown> };

export type CorrectionItem =
  | { type: "sent"; at: string; by: string | null; version: number; purpose: DeliveryPurpose; question: string | null; viaWhatsapp: boolean; fileIds: string[]; linkIds: string[] }
  | { type: "reply"; at: string; by: string | null; via: "whatsapp" | "portal" | "other"; text: string | null; approved: boolean; evidenceIds: string[] }
  | { type: "reminder"; at: string; by: string | null };

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Sumber balasan: tercatat eksplisit; peristiwa lama tanpa sumber → "portal" bila dicatat pemohon publik, selain itu "other". */
export function replySource(e: { actorName: string | null; detail: Record<string, unknown> }): "whatsapp" | "portal" | "other" {
  const s = e.detail.source;
  if (s === "whatsapp" || s === "portal" || s === "other") return s;
  return e.actorName === "Pemohon (publik)" ? "portal" : "other";
}

/** Urutan kirim → balasan → pengingat, kronologis. Hanya dari peristiwa yang benar-benar tercatat. */
export function correctionTimeline(events: Ev[]): CorrectionItem[] {
  const sorted = [...events].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const out: CorrectionItem[] = [];
  let version = 0;
  for (const e of sorted) {
    if (e.kind === "delivery_recorded") {
      version += 1;
      const q = typeof e.detail.question === "string" && e.detail.question.trim() ? e.detail.question : null;
      out.push({ type: "sent", at: e.at, by: e.actorName, version, purpose: purposeOfStage(e.stage), question: q, viaWhatsapp: e.detail.channel === "whatsapp", fileIds: ids(e.detail.resultFileIds), linkIds: ids(e.detail.resultLinkIds) });
    } else if (e.kind === "feedback_recorded") {
      out.push({ type: "reply", at: e.at, by: e.actorName, via: replySource(e), text: e.summary ?? null, approved: e.needsRevision === false, evidenceIds: ids(e.detail.evidenceFileIds) });
    } else if (e.kind === "whatsapp_opened" && e.detail.template === "review_reminder") {
      out.push({ type: "reminder", at: e.at, by: e.actorName });
    }
  }
  return out;
}

/** Persetujuan terakhir pemohon tercatat via WhatsApp (dicatat PIC) — untuk label "disetujui via WA". */
export function lastApprovalViaWhatsapp(events: Ev[]): boolean {
  const last = [...events].filter((e) => e.kind === "feedback_recorded").sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0)).at(-1);
  return !!last && last.needsRevision === false && replySource(last) === "whatsapp";
}

// ---------------------------------------------------------------- QC: kabari Manager via WA

export type ManagerQcMessageInput = { managerName: string; senderName: string; title: string; orderNumber: string; orderUrl: string; note: string | null };

/** Pesan PIC ke Manager setelah mengajukan QC — tautan langsung ke halaman detail (Manager tetap memutuskan di aplikasi). */
export function composeManagerQcMessage(m: ManagerQcMessageInput): string {
  const p = [
    `Halo ${m.managerName.trim() || "Manager"} 👋 Saya ${m.senderName} (PIC).`,
    `Hasil *${m.title}* (${m.orderNumber}) sudah saya ajukan untuk QC di DTIC Nexus.`,
  ];
  const n = m.note?.trim();
  if (n) p.push(`Catatan: ${n}`);
  if (m.orderUrl) p.push(`Mohon diperiksa di sini: ${m.orderUrl}`);
  p.push("Terima kasih 🙏");
  return p.join("\n\n");
}

// ---------------------------------------------------------------- laporan pemohon: file tidak bisa dibuka

/** Awalan pesan chat dari tombol "File tidak bisa dibuka?" di Riwayat — dideteksi kotak "Perlu perhatian". */
export const FILE_PROBLEM_MARKER = "⚠️ File hasil tidak bisa saya buka/temukan";

export function fileProblemMessage(version: string): string {
  return `${FILE_PROBLEM_MARKER} (${version}). Mohon dicek dan dikirim ulang ya. Terima kasih.`;
}

/** Pemohon belum menanggapi kiriman terakhir selama sekian hari kerja → muncul di "Perlu perhatian". */
export const NO_RESPONSE_ATTENTION_WORKING_DAYS = 3;
