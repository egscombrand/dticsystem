import "server-only";
import type { DirectUpload, FileStorage } from "@/lib/server/storage";

/** Supabase Storage via REST, memakai service-role key yang HANYA ada di server. */
export class SupabaseStorage implements FileStorage {
  readonly name = "supabase";
  private readonly base: string;
  readonly direct: DirectUpload;

  constructor(
    url: string,
    private readonly key: string,
    private readonly bucket: string,
  ) {
    this.base = `${url.replace(/\/+$/, "")}/storage/v1`;
    this.direct = {
      createUploadUrl: (path) => this.createUploadUrl(path),
      inspect: (path, bytes) => this.inspect(path, bytes),
      move: (from, to) => this.move(from, to),
    };
  }

  private encodedPath(path: string) {
    return `${encodeURIComponent(this.bucket)}/${path.split("/").map(encodeURIComponent).join("/")}`;
  }

  private async createUploadUrl(path: string) {
    const res = await fetch(`${this.base}/object/upload/sign/${this.encodedPath(path)}`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: "{}",
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`Membuat URL unggah gagal (HTTP ${res.status}).`);
    const data = (await res.json()) as { url?: unknown };
    if (typeof data.url !== "string" || !data.url.startsWith("/object/upload/sign/")) throw new Error("Respons URL unggah tidak dikenal.");
    return `${this.base}${data.url}`;
  }

  private async inspect(path: string, bytes: number) {
    const res = await fetch(this.objectUrl(path), { headers: this.headers({ Range: `bytes=0-${bytes - 1}` }), cache: "no-store" });
    if (res.status === 400 || res.status === 404) return null;
    if (!res.ok) throw new Error(`Memeriksa berkas gagal (HTTP ${res.status}).`);
    const body = new Uint8Array(await res.arrayBuffer());
    // 206: "bytes 0-15/12345" → ukuran total. 200 (Range diabaikan / tidak berlaku): seluruh isi terkirim = ukuran.
    const total = /\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1];
    const size = res.status === 206 ? Number(total) : body.byteLength;
    if (!Number.isFinite(size)) throw new Error("Ukuran berkas tidak terbaca.");
    return { size, head: body.subarray(0, bytes) };
  }

  private async move(from: string, to: string) {
    const res = await fetch(`${this.base}/object/move`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ bucketId: this.bucket, sourceKey: from, destinationKey: to }),
    });
    if (!res.ok) throw new Error(`Memindahkan berkas gagal (HTTP ${res.status}).`);
  }

  private headers(extra?: Record<string, string>) {
    return { Authorization: `Bearer ${this.key}`, apikey: this.key, ...extra };
  }

  private objectUrl(path: string) {
    return `${this.base}/object/${this.encodedPath(path)}`;
  }

  async put(path: string, data: Uint8Array, contentType: string) {
    const res = await fetch(this.objectUrl(path), {
      method: "POST",
      headers: this.headers({ "Content-Type": contentType, "x-upsert": "false", "Cache-Control": "no-store" }),
      body: data as BodyInit,
    });
    if (!res.ok) throw new Error(`Upload storage gagal (HTTP ${res.status}).`);
  }

  async get(path: string) {
    const res = await fetch(this.objectUrl(path), { headers: this.headers(), cache: "no-store" });
    if (res.status === 400 || res.status === 404) return null;
    if (!res.ok || !res.body) throw new Error(`Unduh storage gagal (HTTP ${res.status}).`);
    return res.body;
  }

  async remove(paths: string[]) {
    if (paths.length === 0) return;
    const res = await fetch(`${this.base}/object/${encodeURIComponent(this.bucket)}`, {
      method: "DELETE",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({ prefixes: paths }),
    });
    if (!res.ok) throw new Error(`Hapus storage gagal (HTTP ${res.status}).`);
  }
}
