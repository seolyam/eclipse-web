import type { Metadata } from "next";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { CHANGELOG } from "@/lib/changelog";
import { localPageMetadata } from "@/lib/seo";

export function generateMetadata(): Promise<Metadata> {
  return localPageMetadata("/changelog");
}

export default function ChangelogPage() {
  const t = useTranslations("changelog");
  return (
    <main id="main" className="wrap flex max-w-[calc(40rem+2*var(--gutter))] flex-col gap-10 py-12 [&_.max-w-prose]:max-w-none [&_.text-sm]:text-[0.95rem]">
      <div>
        <h1 className="text-[length:var(--t-xl)] leading-[1.02]">{t("title")}</h1>
        <p className="mt-3 text-base text-ink-dim">
          {t.rich("lead", {
            download: (c) => <Link href="/#download" className="text-amber underline underline-offset-2 transition-[color,text-underline-offset] hover:text-ink hover:underline-offset-4">{c}</Link>,
          })}
        </p>
      </div>

      {CHANGELOG.map(({ version, key, sections }) => (
        <section key={version} aria-labelledby={key} className="flex flex-col gap-6">
          <h2 id={key} className="border-b border-line pb-3 text-2xl">Eclipse {version}</h2>
          {sections.map(([id, points]) => {
            const at = `releases.${key}.${id}`;
            return (
              <div key={id}>
                <h3 className="text-lg leading-snug">{t(`${at}.title` as never)}</h3>
                {t.has(`${at}.intro` as never) && <p className="mt-1 max-w-prose text-sm text-ink-dim">{t(`${at}.intro` as never)}</p>}
                <ul className="mt-2 flex max-w-prose list-disc flex-col gap-1.5 pl-5 text-sm text-ink-dim">
                  {Array.from({ length: points }, (_, i) => (
                    <li key={i}>{t(`${at}.points.p${i + 1}` as never)}</li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      ))}
    </main>
  );
}
