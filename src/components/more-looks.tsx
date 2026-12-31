import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { OutfitPoster } from "@/components/outfit-card";
import { Icon } from "@/components/site/icons";
import { alike } from "@/lib/alike";
import { repository } from "@/lib/data";
import type { OutfitPost } from "@/lib/data/types";

const SHOWN = 4;
/** One Gallery page of candidates: enough to choose from without reading everything. */
const POOL = 24;

/**
 * Where to go after a look: others of its race, those sharing its pieces first. A race with
 * too few looks gets the newest of any race instead, under a title that does not call them alike.
 */
export async function MoreLooks({ post }: { post: OutfitPost }) {
  const pool = (race: string | null) =>
    repository.listOutfits({ sort: "newest", captured: true, race, pageSize: POOL }).then((r) => alike(post, r.posts, SHOWN));
  let looks: OutfitPost[];
  let similar: boolean;
  try {
    looks = post.race ? await pool(post.race) : [];
    similar = looks.length === SHOWN;
    if (!similar) looks = await pool(null);
  } catch (e) {
    // An extra under the look: a failure here leaves it out, not the page.
    console.error("More looks failed:", e);
    return null;
  }
  if (!looks.length) return null;
  const t = await getTranslations("moreLooks");
  return (
    <section aria-labelledby="more-heading" className="mt-14 border-t border-line pt-10">
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <h2 id="more-heading" className="text-2xl leading-tight">{similar ? t("alike") : t("more")}</h2>
        <Link href={similar ? `/community-gallery?race=${encodeURIComponent(post.race!)}` : "/community-gallery"} className="btn btn--ghost btn--sm">
          <span>{t("all")}</span><Icon id="i-arrow" />
        </Link>
      </div>
      <div className="featured">
        {looks.map((look) => <OutfitPoster key={look.id} post={look} />)}
      </div>
    </section>
  );
}
