import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

// Remove, under the bot's reply to a showcase post. Proved on a real Postgres, with Supabase's
// roles and the two tables the migration reads stubbed.
const MIGRATION = readFileSync(join(process.cwd(), "supabase/migrations/20261230090000_discord_remove_look.sql"), "utf8");

const SUPABASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create table public.outfits (id uuid primary key, gallery text[] not null default '{}');
  create table public.discord_looks (
    outfit_id uuid primary key references public.outfits (id) on delete cascade,
    discord_id text not null
  );
`;

const PLAYER = "354266414397390858";
const STRANGER = "708022303841058907";
const LOOK = "10000000-0000-0000-0000-000000000001";
const FROM_SITE = "10000000-0000-0000-0000-000000000002";
const SHOT = `discord/${LOOK}/aaaaaaaa-0000-0000-0000-000000000001.avif`;

let db: PGlite;
const remove = async (player: string, look: string, moderates: boolean | null = false) =>
  (await db.query<{ shots: string[] | null }>("select public.discord_remove_look($1, $2, $3) as shots", [player, look, moderates])).rows[0].shots;
const looks = async () => (await db.query<{ id: string }>("select id from public.outfits order by id")).rows.map((r) => r.id);
const refused = async (work: Promise<unknown>) => (await work.then(() => null, (e: { code?: string }) => e))?.code;

beforeEach(async () => {
  db = new PGlite();
  await db.exec(SUPABASE);
  await db.exec(MIGRATION);
  await db.query("insert into public.outfits values ($1, array[$2]), ($3, '{}')", [LOOK, SHOT, FROM_SITE]);
  await db.query("insert into public.discord_looks values ($1, $2)", [LOOK, PLAYER]);
});

describe("removing a look the bot added", () => {
  it("is its player's to do, once, and hands back its screenshots", async () => {
    expect(await remove(PLAYER, LOOK)).toEqual([SHOT]);
    expect(await looks()).toEqual([FROM_SITE]);
    expect(await remove(PLAYER, LOOK)).toBeNull();
  });

  it("is a moderator's too, and nobody else's", async () => {
    for (const moderates of [false, null]) expect(await refused(remove(STRANGER, LOOK, moderates))).toBe("42501");
    expect(await looks()).toEqual([LOOK, FROM_SITE]);
    expect(await remove(STRANGER, LOOK, true)).toEqual([SHOT]);
  });

  it("never reaches a look published on the site", async () => {
    expect(await remove(PLAYER, FROM_SITE, true)).toBeNull();
    expect(await looks()).toEqual([LOOK, FROM_SITE]);
  });

  it("is out of reach of visitors, signed in or not", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      expect(await refused(remove(PLAYER, LOOK, true))).toBe("42501");
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    expect(await remove(PLAYER, LOOK)).toEqual([SHOT]);
    await db.exec("reset role");
  });
});
