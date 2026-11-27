/** Telusuri jalur folder Drive dengan cache (murni, tanpa ketergantungan server — agar dapat diuji). */
/** Cache jangka pendek hasil pencarian folder (HANYA yang ditemukan): satu putaran sinkronisasi menelusuri 4 kategori yang
 *  berbagi 5 dari 6 segmen jalur, sehingga tanpa ini folder yang sama dicari 4 kali berturut-turut ke Google. */
const FOLDER_CACHE_TTL_MS = 3 * 60_000;
export type FolderLookupCache = Map<string, { expiresAt: number; promise: Promise<{ id: string } | null> }>;

/**
 * Telusuri jalur folder dari akar, segmen demi segmen. Pencarian per (induk, nama) memakai `cache` dengan
 * deduplikasi permintaan yang sedang berjalan — pemanggil paralel yang berbagi awalan jalur hanya memicu SATU
 * panggilan Drive per segmen. Hasil "tidak ada"/gagal tidak disimpan (folder bisa dibuat sesaat kemudian).
 */
export async function resolveFolderChain(
  find: (parentId: string, name: string) => Promise<{ id: string } | null>,
  rootId: string,
  segments: string[],
  cache: FolderLookupCache,
  now: () => number = Date.now,
): Promise<string | null> {
  let parent = rootId;
  for (const segment of segments) {
    const key = `${parent}\u0000${segment}`;
    let entry = cache.get(key);
    if (!entry || entry.expiresAt <= now()) {
      const promise = find(parent, segment);
      entry = { expiresAt: now() + FOLDER_CACHE_TTL_MS, promise };
      cache.set(key, entry);
      promise.then((found) => { if (!found && cache.get(key) === entry) cache.delete(key); }, () => { if (cache.get(key) === entry) cache.delete(key); });
    }
    const found = await entry.promise;
    if (!found) return null;
    parent = found.id;
  }
  return parent;
}
