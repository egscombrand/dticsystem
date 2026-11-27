import { describe, expect, it } from "vitest";
import { driveConnectionMode } from "@/lib/drive";

describe("jenis koneksi Google Drive", () => {
  it("Drive bersama → permanen (tidak kedaluwarsa), walau OAuth pernah terhubung", () => {
    expect(driveConnectionMode({ configOk: true, sharedDrive: true, oauthConnected: true }).mode).toBe("permanent");
    expect(driveConnectionMode({ configOk: true, sharedDrive: true, oauthConnected: false }).mode).toBe("permanent");
  });

  it("tanpa Drive bersama tetapi OAuth terhubung → bisa terputus tiap 7 hari", () => {
    const m = driveConnectionMode({ configOk: true, sharedDrive: false, oauthConnected: true });
    expect(m.mode).toBe("oauth_expiring");
    expect(m.detail).toMatch(/7 hari/);
  });

  it("OAuth dari aplikasi yang sudah dipublikasikan → permanen", () => {
    expect(driveConnectionMode({ configOk: true, sharedDrive: false, oauthConnected: true, oauthPublished: true }).mode).toBe("permanent");
    expect(driveConnectionMode({ configOk: true, sharedDrive: false, oauthConnected: true, oauthPublished: false }).mode).toBe("oauth_expiring");
  });

  it("akun layanan tanpa Drive bersama dan tanpa OAuth → tidak bisa mengunggah isi file", () => {
    expect(driveConnectionMode({ configOk: true, sharedDrive: false, oauthConnected: false }).mode).toBe("service_account_my_drive");
  });

  it("belum dikonfigurasi → off", () => {
    expect(driveConnectionMode({ configOk: false, sharedDrive: true, oauthConnected: true }).mode).toBe("off");
  });
});
