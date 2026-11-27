import { describe, expect, it } from "vitest";
import { composeHandoverMessage, composeReminderMessage, correctionTimeline, lastApprovalViaWhatsapp, purposeOfStage, reminderDue, replySource, versionLabel, workingDaysElapsed } from "@/lib/wa-correction";

const base = { requesterName: "Fajar", senderName: "Andra", title: "Poster Promo", orderNumber: "DTIC-2026-00039", fileNames: [], links: [], reviewUrl: "https://x.test/riwayat?order=DTIC-2026-00039&tab=files" };

describe("pesan WA kiriman", () => {
  it("draf minta koreksi: versi, pertanyaan, file, satu tautan, ajakan balas OK", () => {
    const m = composeHandoverMessage({ ...base, purpose: "correction", version: 2, question: "Warna logonya begini oke?", fileNames: ["poster-v2.png"] });
    expect(m).toContain("Halo Kak Fajar");
    expect(m).toContain("Saya Andra dari Tim DTIC");
    expect(m).toContain("*Draf v2*");
    expect(m).toContain("❓ Warna logonya begini oke?");
    expect(m).toContain("• poster-v2.png");
    expect(m).toContain(base.reviewUrl);
    expect(m).toMatch(/Balas \*OK\*/);
  });
  it("hasil final tanpa pertanyaan: tidak ada baris pertanyaan kosong", () => {
    const m = composeHandoverMessage({ ...base, purpose: "final", version: 3, question: "   " });
    expect(m).toContain("*Hasil final (v3)*");
    expect(m).not.toContain("❓");
  });
  it("tanpa nama pemohon tetap sopan", () => {
    expect(composeHandoverMessage({ ...base, requesterName: " ", purpose: "correction", version: 1, question: "" })).toContain("Halo Kak 👋");
  });
  it("pengingat menyebut versi yang ditunggu", () => {
    const m = composeReminderMessage({ ...base, purpose: "correction", version: 1 });
    expect(m).toContain("*Draf v1*");
    expect(m).toContain("menunggu tanggapan");
  });
  it("label versi & tahap", () => {
    expect(versionLabel("final", 2)).toBe("Hasil final (v2)");
    expect(purposeOfStage("final")).toBe("final");
    expect(purposeOfStage("revision")).toBe("correction");
    expect(purposeOfStage(null)).toBe("correction");
  });
});

describe("pengingat setelah 2 hari kerja (WIB, Senin–Jumat)", () => {
  // Senin 23 Nov 2026 10.00 WIB = 03.00 UTC
  const mon = new Date("2026-11-23T03:00:00Z");
  it("hari kerja yang SUDAH lewat penuh setelah hari pengiriman", () => {
    expect(workingDaysElapsed(mon, new Date("2026-11-23T10:00:00Z"))).toBe(0); // hari yang sama
    expect(workingDaysElapsed(mon, new Date("2026-11-24T03:00:00Z"))).toBe(0); // Selasa (belum selesai)
    expect(workingDaysElapsed(mon, new Date("2026-11-25T03:00:00Z"))).toBe(1); // Rabu: Selasa lewat
    expect(workingDaysElapsed(mon, new Date("2026-11-26T03:00:00Z"))).toBe(2); // Kamis: Selasa+Rabu
  });
  it("akhir pekan tidak dihitung", () => {
    const fri = new Date("2026-11-27T03:00:00Z");
    expect(workingDaysElapsed(fri, new Date("2026-11-30T03:00:00Z"))).toBe(0); // Senin: Sabtu+Minggu tidak dihitung
    expect(workingDaysElapsed(fri, new Date("2026-12-02T03:00:00Z"))).toBe(2); // Rabu: Senin+Selasa
  });
  it("batas WIB: kirim Senin 23.30 WIB (16.30 UTC) masih dihitung hari Senin", () => {
    const late = new Date("2026-11-23T16:30:00Z");
    expect(workingDaysElapsed(late, new Date("2026-11-25T17:30:00Z"))).toBe(2); // Kamis 00.30 WIB
  });
  it("reminderDue mengikuti ambang", () => {
    expect(reminderDue(mon, new Date("2026-11-25T03:00:00Z"))).toBe(false);
    expect(reminderDue(mon, new Date("2026-11-26T03:00:00Z"))).toBe(true);
    expect(reminderDue(mon, new Date("2026-11-23T02:00:00Z"))).toBe(false); // waktu mundur
  });
});

describe("linimasa koreksi", () => {
  const ev = (kind: string, at: string, extra: Record<string, unknown> = {}) => ({ kind, at, actorName: "Andra", stage: null, summary: null, needsRevision: null, detail: {}, ...extra });
  const events = [
    ev("feedback_recorded", "2026-11-25T03:00:00Z", { summary: "OK kak 👍", needsRevision: false, detail: { source: "whatsapp", evidenceFileIds: ["e1"] } }),
    ev("delivery_recorded", "2026-11-23T03:00:00Z", { stage: "draft", detail: { channel: "whatsapp", question: "Warna oke?", resultFileIds: ["f1"] } }),
    ev("whatsapp_opened", "2026-11-24T03:00:00Z", { detail: { template: "review_reminder" } }),
    ev("whatsapp_opened", "2026-11-24T04:00:00Z", { detail: { template: "progress" } }),
    ev("feedback_recorded", "2026-11-23T05:00:00Z", { actorName: "Pemohon (publik)", summary: "Logo dibesarkan", needsRevision: true, detail: {} }),
    ev("delivery_recorded", "2026-11-24T08:00:00Z", { stage: "final", detail: { channel: "whatsapp" } }),
  ];
  it("kronologis, versi bertambah, pengingat hanya template review_reminder", () => {
    const t = correctionTimeline(events);
    expect(t.map((i) => i.type)).toEqual(["sent", "reply", "reminder", "sent", "reply"]);
    expect(t[0]).toMatchObject({ type: "sent", version: 1, purpose: "correction", question: "Warna oke?", viaWhatsapp: true, fileIds: ["f1"] });
    expect(t[1]).toMatchObject({ type: "reply", via: "portal", approved: false, text: "Logo dibesarkan" });
    expect(t[3]).toMatchObject({ type: "sent", version: 2, purpose: "final", question: null });
    expect(t[4]).toMatchObject({ type: "reply", via: "whatsapp", approved: true, evidenceIds: ["e1"] });
  });
  it("persetujuan terakhir via WhatsApp terdeteksi; sumber lama tanpa detail → other/portal", () => {
    expect(lastApprovalViaWhatsapp(events)).toBe(true);
    expect(lastApprovalViaWhatsapp(events.slice(1))).toBe(false);
    expect(replySource({ actorName: "Andra", detail: {} })).toBe("other");
    expect(replySource({ actorName: "Pemohon (publik)", detail: {} })).toBe("portal");
  });
  it("tanpa kiriman → tidak ada item kirim", () => {
    expect(correctionTimeline([]).length).toBe(0);
  });
});

describe("kabari Manager via WA", () => {
  it("menyebut PIC, pekerjaan, catatan, dan tautan detail", async () => {
    const { composeManagerQcMessage } = await import("@/lib/wa-correction");
    const m = composeManagerQcMessage({ managerName: "Bu Sinta", senderName: "Andra", title: "Poster Promo", orderNumber: "DTIC-2026-00041", orderUrl: "https://x.test/dtic/orders/abc", note: "Mohon dicek warna" });
    expect(m).toContain("Halo Bu Sinta");
    expect(m).toContain("Saya Andra (PIC)");
    expect(m).toContain("*Poster Promo* (DTIC-2026-00041)");
    expect(m).toContain("Catatan: Mohon dicek warna");
    expect(m).toContain("https://x.test/dtic/orders/abc");
    expect(composeManagerQcMessage({ managerName: "", senderName: "A", title: "T", orderNumber: "N", orderUrl: "", note: "  " })).not.toContain("Catatan");
  });
});

describe("pesan tanpa file tidak menjanjikan file di tautan", () => {
  it("tanpa file/tautan: hasil dilampirkan di chat, tautan hanya untuk menanggapi", async () => {
    const { composeHandoverMessage } = await import("@/lib/wa-correction");
    const m = composeHandoverMessage({ requesterName: "Nurul", senderName: "Gus Dur", title: "Design halaman login", orderNumber: "DTIC-2026-00036", purpose: "correction", version: 1, question: "", fileNames: [], links: [], reviewUrl: "https://x.test/riwayat?order=DTIC-2026-00036&tab=files" });
    expect(m).toContain("lampirkan langsung di percakapan ini");
    expect(m).not.toContain("Lihat file");
    expect(m).toContain("Beri tanggapan (setuju/revisi) di: https://x.test/riwayat?order=DTIC-2026-00036&tab=files");
  });
});
