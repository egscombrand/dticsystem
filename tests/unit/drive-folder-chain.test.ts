import { describe, expect, it } from "vitest";
import { resolveFolderChain, type FolderLookupCache } from "@/lib/drive-folder-chain";

function fakeDrive(tree: Record<string, string>) {
  const calls: string[] = [];
  const find = async (parent: string, name: string) => {
    calls.push(`${parent}/${name}`);
    const id = tree[`${parent}/${name}`];
    return id ? { id } : null;
  };
  return { find, calls };
}

describe("resolveFolderChain", () => {
  const tree = { "root/a": "A", "A/b": "B", "B/c1": "C1", "B/c2": "C2" };

  it("menelusuri jalur segmen demi segmen; bernilai null bila ada segmen yang tidak ada", async () => {
    const d = fakeDrive(tree);
    expect(await resolveFolderChain(d.find, "root", ["a", "b", "c1"], new Map())).toBe("C1");
    expect(await resolveFolderChain(d.find, "root", ["a", "x", "c1"], new Map())).toBeNull();
  });

  it("empat kategori paralel yang berbagi awalan jalur hanya mencari tiap segmen bersama SATU kali", async () => {
    const d = fakeDrive({ ...tree, "B/c3": "C3", "B/c4": "C4" });
    const cache: FolderLookupCache = new Map();
    const out = await Promise.all(["c1", "c2", "c3", "c4"].map((c) => resolveFolderChain(d.find, "root", ["a", "b", c], cache)));
    expect(out).toEqual(["C1", "C2", "C3", "C4"]);
    expect(d.calls.filter((c) => c === "root/a")).toHaveLength(1);
    expect(d.calls.filter((c) => c === "A/b")).toHaveLength(1);
    expect(d.calls).toHaveLength(6); // 2 bersama + 4 daun, bukan 12
  });

  it("pemanggilan berikutnya memakai cache, sampai kedaluwarsa", async () => {
    const d = fakeDrive(tree);
    const cache: FolderLookupCache = new Map();
    const t = 1_000;
    await resolveFolderChain(d.find, "root", ["a", "b"], cache, () => t);
    await resolveFolderChain(d.find, "root", ["a", "b"], cache, () => t + 1_000);
    expect(d.calls).toHaveLength(2);
    await resolveFolderChain(d.find, "root", ["a", "b"], cache, () => t + 10 * 60_000);
    expect(d.calls).toHaveLength(4);
  });

  it("hasil 'tidak ada' tidak disimpan: folder yang baru dibuat langsung ditemukan", async () => {
    const tr: Record<string, string> = {};
    const d = fakeDrive(tr);
    const cache: FolderLookupCache = new Map();
    expect(await resolveFolderChain(d.find, "root", ["a"], cache)).toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    tr["root/a"] = "A";
    expect(await resolveFolderChain(d.find, "root", ["a"], cache)).toBe("A");
  });
});
