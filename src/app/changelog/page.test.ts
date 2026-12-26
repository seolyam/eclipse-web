import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import en from "@/i18n/messages/en.json";
import ru from "@/i18n/messages/ru.json";
import { CHANGELOG } from "@/lib/changelog";

vi.mock("server-only", () => ({}));

const { default: ChangelogPage } = await import("./page");

type Sections = Record<string, { title: string; intro?: string; points: Record<string, string> }>;
const written = (messages: { changelog: { releases: Record<string, unknown> } }, key: string) => messages.changelog.releases[key] as Sections;

describe("the changelog", () => {
  const html = renderToStaticMarkup(createElement(ChangelogPage));

  it("lists the newest version first, each by the number its DLL reports", () => {
    const shown = [...html.matchAll(/Eclipse (\d+\.\d+\.\d+)/g)].map((m) => m[1]);
    expect(shown).toEqual(CHANGELOG.map((r) => r.version));
  });

  it("shows every point that was written, so none is lost to a wrong count", () => {
    for (const release of CHANGELOG) {
      for (const messages of [en, ru]) {
        const sections = written(messages, release.key);
        expect(Object.keys(sections)).toEqual(release.sections.map(([id]) => id));
        for (const [id, points] of release.sections) expect(Object.keys(sections[id].points), id).toHaveLength(points);
      }
      for (const { title, intro, points } of Object.values(written(en, release.key))) {
        for (const text of [title, ...(intro ? [intro] : []), ...Object.values(points)]) {
          expect(html).toContain(text.replaceAll("&", "&amp;").replaceAll("'", "&#x27;"));
        }
      }
    }
  });
});
