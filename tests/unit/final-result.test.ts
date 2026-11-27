import { describe, expect, it } from "vitest";
import { finalResultStatus, latestHandover } from "@/lib/final-result";

const ev = (kind: string, at: string, detail: Record<string, unknown> = {}, actorName = "Fathin", link: string | null = null) => ({ kind, at, actorName, link, detail });

describe("Hasil akhir", () => {
  it("belum ada penyerahan → null", () => {
    expect(latestHandover([ev("completed", "2026-11-01T00:00:00Z")])).toBeNull();
  });

  it("mengutamakan penyerahan TERAKHIR ke pemohon dan menghitung versinya", () => {
    const h = latestHandover([
      ev("qc_submitted", "2026-11-01T01:00:00Z", { resultFileIds: ["a"] }),
      ev("delivery_recorded", "2026-11-02T01:00:00Z", { resultFileIds: ["a"] }),
      ev("delivery_recorded", "2026-11-04T01:00:00Z", { resultFileIds: ["b"], resultLinkIds: ["l1"] }, "Gilar"),
    ]);
    expect(h).toMatchObject({ to: "requester", version: 2, fileIds: ["b"], linkIds: ["l1"], actorName: "Gilar" });
  });

  it("belum pernah dikirim ke pemohon → pengajuan terakhir ke Manager", () => {
    const h = latestHandover([ev("qc_submitted", "2026-11-01T01:00:00Z", { resultFileIds: ["a"] }), ev("qc_submitted", "2026-11-03T01:00:00Z", {}, "Nuri", "https://x.example")]);
    expect(h).toMatchObject({ to: "manager", version: 2, fileIds: [], externalLink: "https://x.example" });
  });

  it("status mengikuti keadaan nyata pekerjaan", () => {
    expect(finalResultStatus({ status: "completed", qcStatus: "approved", requesterDecision: "approved" }).label).toBe("Selesai · disetujui pemohon");
    expect(finalResultStatus({ status: "awaiting_requester", qcStatus: "none", requesterDecision: "awaiting" }).label).toBe("Menunggu tanggapan pemohon");
    expect(finalResultStatus({ status: "internal_revision", qcStatus: "none", requesterDecision: "revision_requested" }).label).toBe("Pemohon meminta revisi");
    expect(finalResultStatus({ status: "pending_confirmation", qcStatus: "pending", requesterDecision: "none" }).label).toBe("Menunggu pemeriksaan Manager");
    expect(finalResultStatus({ status: "in_progress", qcStatus: "none", requesterDecision: "none" }).label).toBe("Belum ada hasil yang diserahkan");
  });
});
