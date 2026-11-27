import { describe, expect, it } from "vitest";
import { avatarColor, filterRoster, initialsOf, sortRoster } from "@/lib/calendar-roster";

const rows = [
  { name: "Fathin Maqbulloh Sawiji", position: "Desainer", active: 3, overdue: 0 },
  { name: "Gilar Dwi Rahayu", position: "Videografer", active: 5, overdue: 2 },
  { name: "Nuri Khusnaini", position: "Desainer", active: 5, overdue: 0 },
];

describe("daftar PIC kalender", () => {
  it("filterRoster: kata kunci tanpa peduli huruf besar/kecil, urutan kata, dan jabatan", () => {
    expect(filterRoster(rows, "")).toHaveLength(3);
    expect(filterRoster(rows, "gilar").map((r) => r.name)).toEqual(["Gilar Dwi Rahayu"]);
    expect(filterRoster(rows, "RAHAYU gilar").map((r) => r.name)).toEqual(["Gilar Dwi Rahayu"]);
    expect(filterRoster(rows, "desainer")).toHaveLength(2);
    expect(filterRoster(rows, "tidak ada")).toEqual([]);
  });

  it("sortRoster: terlambat dulu, lalu tugas aktif terbanyak, lalu nama", () => {
    expect(sortRoster(rows).map((r) => r.name)).toEqual(["Gilar Dwi Rahayu", "Nuri Khusnaini", "Fathin Maqbulloh Sawiji"]);
  });

  it("initialsOf & avatarColor stabil", () => {
    expect(initialsOf("Fathin Maqbulloh Sawiji")).toBe("FS");
    expect(initialsOf("Nuri")).toBe("NU");
    expect(initialsOf("  ")).toBe("?");
    expect(avatarColor("Nuri")).toBe(avatarColor("Nuri"));
  });
});
