import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
// The DLL buttons wait on GitHub; the section is read here with their fallback.
vi.mock("@/lib/releases", () => ({ dllReleases: async () => [] }));

const { Download } = await import("./landing");

// The support dialog no longer greets a first visit: it opens once, right after a
// visitor's first download, which it finds by the data-download mark on the links.
describe("the Download section's links", () => {
  const html = renderToStaticMarkup(createElement(Download));
  const marked = [...html.matchAll(/<a [^>]*data-download[^>]*>/g)].map(([a]) => a);

  it("marks the zip and the DLL as downloads, so thanks can follow them", () => {
    expect(marked.some((a) => a.includes('target="_blank"'))).toBe(true);
    expect(marked.some((a) => a.includes("dinput8.dll"))).toBe(true);
  });

  it("names every file in the packs folder as it is called there", () => {
    for (const file of ["Eclipse.zip", "Split Archive", "1 - Base.zip", "2 - New.rar"]) expect(html).toContain(file);
    expect(html).not.toContain("Eclipse.rar");
  });

  it("sends players to one Drive folder that holds the packs, not to a single file", () => {
    const drive = marked.filter((a) => a.includes("drive.google.com"));
    expect(drive).toHaveLength(1);
    expect(drive[0]).toMatch(/href="https:\/\/drive\.google\.com\/drive\/folders\/[\w-]{20,}/);
  });

  it("marks nothing that only scrolls to the section", () => {
    expect(marked.filter((a) => a.includes('href="#'))).toEqual([]);
  });
});
