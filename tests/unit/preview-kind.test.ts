import { describe, expect, it } from "vitest";
import { previewKind } from "@/lib/files";

describe("previewKind (ikon mata)", () => {
  it("gambar, PDF, dan teks dibuka langsung oleh browser", () => {
    for (const [mime, name] of [["image/jpeg", "a.jpg"], ["image/png", "a.png"], ["image/webp", "a.webp"], ["application/pdf", "a.pdf"], ["text/plain", "a.txt"]] as const) {
      expect(previewKind(mime, name)).toBe("native");
    }
  });

  it("Word, Excel, dan PowerPoint dipratinjau lewat konversi ke PDF (ditentukan dari ekstensi)", () => {
    for (const name of ["a.doc", "a.docx", "a.xls", "a.XLSX", "a.ppt", "a.pptx"]) {
      expect(previewKind("application/octet-stream", name)).toBe("converted");
    }
  });

  it("jenis lain (ZIP, PSD, AI) tidak punya pratinjau", () => {
    for (const [mime, name] of [["application/zip", "a.zip"], ["image/vnd.adobe.photoshop", "a.psd"], ["application/postscript", "a.ai"]] as const) {
      expect(previewKind(mime, name)).toBe("none");
    }
  });
});
