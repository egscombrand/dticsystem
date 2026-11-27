import type { QcStatus, RequesterDecision } from "@/lib/qc";
import type { OrderStatus, StatusTone } from "@/lib/status";

/**
 * "Hasil akhir" satu pekerjaan: apa yang terakhir benar-benar DISERAHKAN (file/link + siapa + kapan + versi) dan
 * bagaimana statusnya. Murni dari peristiwa yang tercatat — tidak menebak. Penyerahan ke pemohon diutamakan;
 * bila belum pernah dikirim ke pemohon, pengajuan terakhir ke Manager ditampilkan sebagai gantinya.
 */

type Ev = { kind: string; at: string; actorName: string | null; link: string | null; detail: Record<string, unknown> };

export type LatestHandover = {
  to: "requester" | "manager";
  at: string;
  actorName: string | null;
  fileIds: string[];
  linkIds: string[];
  externalLink: string | null;
  /** Urutan penyerahan ke tujuan yang sama (versi 1, 2, …). */
  version: number;
};

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const asc = (a: Ev, b: Ev) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);

export function latestHandover(events: Ev[]): LatestHandover | null {
  const sorted = [...events].sort(asc);
  for (const [kind, to] of [["delivery_recorded", "requester"], ["qc_submitted", "manager"]] as const) {
    const list = sorted.filter((e) => e.kind === kind);
    const last = list.at(-1);
    if (last) {
      return { to, at: last.at, actorName: last.actorName, fileIds: ids(last.detail.resultFileIds), linkIds: ids(last.detail.resultLinkIds), externalLink: last.link, version: list.length };
    }
  }
  return null;
}

export function finalResultStatus(input: { status: OrderStatus; qcStatus: QcStatus; requesterDecision: RequesterDecision; /** Persetujuan terakhir tercatat via WhatsApp (dicatat PIC). */ approvedViaWhatsapp?: boolean }): { label: string; tone: StatusTone } {
  const via = input.approvedViaWhatsapp ? " via WhatsApp" : "";
  if (input.status === "cancelled") return { label: "Pekerjaan dibatalkan", tone: "muted" };
  if (input.status === "completed") return input.requesterDecision === "approved" ? { label: `Selesai · disetujui pemohon${via}`, tone: "success" } : { label: "Pekerjaan selesai", tone: "success" };
  if (input.requesterDecision === "approved") return { label: `Disetujui pemohon${via}`, tone: "success" };
  if (input.requesterDecision === "awaiting") return { label: "Menunggu tanggapan pemohon", tone: "info" };
  if (input.requesterDecision === "revision_requested") return { label: "Pemohon meminta revisi", tone: "warning" };
  if (input.qcStatus === "pending") return { label: "Menunggu pemeriksaan Manager", tone: "violet" };
  if (input.qcStatus === "revision") return { label: "Manager meminta revisi", tone: "warning" };
  if (input.qcStatus === "approved") return { label: "Disetujui Manager · belum dikirim ke pemohon", tone: "accent" };
  return { label: "Belum ada hasil yang diserahkan", tone: "neutral" };
}
