import { describe, expect, it } from "vitest";
import { alike } from "@/lib/alike";
import { dressedCode } from "@/lib/dressing-room";
import type { OutfitPost } from "@/lib/data/types";

const look = (id: string, slots: Record<number, number>) => ({ id, code: dressedCode(slots, null) ?? "" }) as OutfitPost;
const ids = (looks: OutfitPost[]) => looks.map((l) => l.id);

describe("the looks most like another", () => {
  const pool = [
    look("a", { 0: 11 }),
    look("b", { 0: 1339122, 2: 22 }),
    look("me", { 0: 1339122, 4: 44 }),
    look("c", { 0: 33 }),
    look("d", { 0: 1339122, 4: 44 }),
  ];

  it("puts shared pieces first, then what follows it in the list, and never itself", () => {
    expect(ids(alike(pool[2], pool, 4))).toEqual(["d", "b", "c", "a"]);
  });

  it("leads on through every look when none share a piece", () => {
    const plain = ["1", "2", "3", "4", "5", "6"].map((id) => look(id, { 0: Number(id) }));
    const seen = new Set<string>();
    let at = plain[0];
    for (let i = 0; i < plain.length; i++) {
      seen.add(at.id);
      at = alike(at, plain, 2)[0];
    }
    expect(seen.size).toBe(plain.length);
  });

  it("offers a look missing from the list the whole list in order", () => {
    expect(ids(alike(look("new", { 0: 99 }), pool, 3))).toEqual(["a", "b", "me"]);
  });

  it("does not count hidden slots or unreadable codes as shared", () => {
    const hidden = look("hidden", { 0: 0, 1: 0 });
    const broken = { id: "broken", code: "nope" } as OutfitPost;
    expect(ids(alike(hidden, [look("x", { 0: 5 }), look("y", { 0: 0, 1: 0 }), broken], 3))).toEqual(["x", "y", "broken"]);
  });
});
