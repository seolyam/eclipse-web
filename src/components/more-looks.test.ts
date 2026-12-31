import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import type { OutfitFilters, OutfitPost } from "@/lib/data/types";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/app/actions", () => ({ voteOutfit: vi.fn(), votedLooks: vi.fn(), copiedLook: vi.fn() }));
let all: OutfitPost[] = [];
let down = false;
const asked: OutfitFilters[] = [];
vi.mock("@/lib/data", () => ({
  repository: {
    live: true,
    listOutfits: async (f: OutfitFilters) => {
      asked.push(f);
      if (down) throw new Error("no database");
      const posts = all.filter((p) => !f.race || p.race === f.race);
      return { posts, total: posts.length };
    },
  },
}));

const { MoreLooks } = await import("./more-looks");
const { dressedCode } = await import("@/lib/dressing-room");

const look = (id: string, race: string | null): OutfitPost => ({
  id, race, title: `Look ${id}`, author: "Kira", authorId: null, sharedOnDiscord: true, authorVerified: false,
  code: dressedCode({ 0: 1339122 }, null)!, className: null, armor: null, categories: [], tags: [], upvotes: 0,
  createdAt: null, gallery: ["https://example.test/a.avif"],
});
const render = async (post: OutfitPost) => {
  const el = await MoreLooks({ post });
  return el ? renderToStaticMarkup(el) : "";
};

beforeEach(() => {
  all = [];
  down = false;
  asked.length = 0;
});

it("shows four others of its race and leads on to the rest of them", async () => {
  all = [...["1", "2", "3", "4", "5"].map((id) => look(id, "human")), look("orc", "orc")];
  const html = await render(all[0]);
  expect(html).toContain("More looks like this");
  expect(html).toContain('href="/community-gallery?race=human"');
  for (const id of ["2", "3", "4", "5"]) expect(html).toContain(`href="/community-gallery/${id}"`);
  expect(html).not.toContain('href="/community-gallery/1"');
  expect(html).not.toContain('href="/community-gallery/orc"');
  expect(asked.every((f) => f.captured && !f.includePrivate)).toBe(true);
});

it("does not call looks of another race alike", async () => {
  all = [look("1", "dwarf"), look("2", "human"), look("3", "orc")];
  const html = await render(all[0]);
  expect(html).toContain("More from the Community Gallery");
  expect(html).not.toContain("More looks like this");
  expect(html).toContain('href="/community-gallery/2"');
});

it("leaves the section out when there is nothing else, or the list fails", async () => {
  all = [look("1", "dwarf")];
  expect(await render(all[0])).toBe("");
  vi.spyOn(console, "error").mockImplementation(() => {});
  down = true;
  expect(await render(all[0])).toBe("");
});
