import { describe, expect, it } from "vitest";
import { userCreateSchema, userUpdateSchema } from "@/lib/validation/users";

describe("nomor WhatsApp akun", () => {
  it("dinormalisasi ke 628…; kosong = null (hapus)", () => {
    expect(userUpdateSchema.parse({ whatsapp: "0812-3456-7890" }).whatsapp).toBe("6281234567890");
    expect(userUpdateSchema.parse({ whatsapp: "+62 812 3456 7890" }).whatsapp).toBe("6281234567890");
    expect(userUpdateSchema.parse({ whatsapp: "" }).whatsapp).toBeNull();
    expect(userUpdateSchema.parse({ whatsapp: null }).whatsapp).toBeNull();
  });
  it("nomor tidak valid ditolak dengan pesan jelas", () => {
    const r = userUpdateSchema.safeParse({ whatsapp: "12345" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].message).toMatch(/Nomor tidak valid/);
  });
  it("opsional saat membuat akun", () => {
    const base = { fullName: "Bu Sinta", email: "sinta@dtic.example", role: "manager", password: "RahasiaKuat2026" };
    expect(userCreateSchema.parse(base).whatsapp).toBeNull();
    expect(userCreateSchema.parse({ ...base, whatsapp: "081234567890" }).whatsapp).toBe("6281234567890");
  });
});
