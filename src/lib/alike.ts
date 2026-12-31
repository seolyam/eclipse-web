import { decodeOutfit } from "@/lib/codec/outfit";
import type { OutfitPost } from "@/lib/data/types";

const worn = (code: string) => {
  const decoded = decodeOutfit(code);
  // Slots set to hide a piece hold 0, which says nothing about what a look is made of.
  return new Set(decoded.ok ? Object.values(decoded.outfit.slots).filter((item) => item !== 0) : []);
};

/**
 * The looks in `pool` most like this one: those sharing the most pieces first. The rest,
 * and any tie, follow the pool's own order starting after this look, so going from look to
 * look keeps reaching new ones instead of the same few on every page.
 */
export function alike(post: OutfitPost, pool: OutfitPost[], count: number): OutfitPost[] {
  const at = pool.findIndex((p) => p.id === post.id);
  const others = [...pool.slice(at + 1), ...pool.slice(0, Math.max(0, at))];
  const mine = worn(post.code);
  return others
    .map((look) => ({ look, shared: [...worn(look.code)].filter((item) => mine.has(item)).length }))
    .sort((a, b) => b.shared - a.shared)
    .slice(0, count)
    .map(({ look }) => look);
}
