import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

// The weekly post's most copied looks, proved on a real Postgres with the tables cut to
// the columns the functions read. A copy has no date, so a week is what came since the mark.
const MIGRATION = readFileSync(join(process.cwd(), "supabase/migrations/20261231090000_most_copied.sql"), "utf8");
const SCHEMA = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema private;
  grant usage on schema public to anon, authenticated, service_role;
  alter default privileges in schema public grant all on functions to anon, authenticated;
  create table public.profiles (id uuid primary key, display_name text);
  create table public.outfits (
    id uuid primary key, title text not null, author_id uuid references public.profiles (id), discord_name text,
    is_private boolean not null default false, copies integer not null default 0, created_at timestamptz not null default now()
  );
`;
const KIRA = "00000000-0000-0000-0000-000000000001";
const id = (n: number) => `10000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

let db: PGlite;
const look = (n: number, copies: number, o: { mine?: boolean; hidden?: boolean } = {}) =>
  db.query("insert into public.outfits (id, title, author_id, discord_name, is_private, copies) values ($1, $2, $3, $4, $5, $6)",
    [id(n), `Look ${n}`, o.mine ? KIRA : null, o.mine ? null : "Edvin", o.hidden ?? false, copies]);
const copy = (n: number, times: number) => db.query("update public.outfits set copies = copies + $2 where id = $1", [id(n), times]);
const top = async () => (await db.query<{ title: string; author: string; copies: number }>("select title, author, copies from public.most_copied()")).rows;
const mark = () => db.query("select public.mark_copies()");

beforeEach(async () => {
  db = new PGlite();
  await db.exec(SCHEMA);
  await db.query("insert into public.profiles values ($1, 'Kira')", [KIRA]);
});

describe("the most copied looks of a week", () => {
  it("counts from the day it began, not from copies made before", async () => {
    await look(1, 28);
    await db.exec(MIGRATION);
    expect(await top()).toEqual([]);
    await copy(1, 4);
    expect(await top()).toEqual([{ title: "Look 1", author: "Edvin", copies: 4 }]);
  });

  it("ranks the three most copied, by account name or Discord name, and leaves out small counts", async () => {
    await db.exec(MIGRATION);
    await look(1, 5);
    await look(2, 9, { mine: true });
    await look(3, 2);
    await look(4, 7);
    await look(5, 3);
    expect(await top()).toEqual([
      { title: "Look 2", author: "Kira", copies: 9 },
      { title: "Look 4", author: "Edvin", copies: 7 },
      { title: "Look 1", author: "Edvin", copies: 5 },
    ]);
  });

  it("never names a private look", async () => {
    await db.exec(MIGRATION);
    await look(1, 50, { hidden: true });
    expect(await top()).toEqual([]);
  });

  it("starts again after each mark", async () => {
    await db.exec(MIGRATION);
    await look(1, 6);
    await mark();
    expect(await top()).toEqual([]);
    await copy(1, 3);
    expect((await top())[0].copies).toBe(3);
    await mark();
    await mark();
    expect(await top()).toEqual([]);
  });

  it("lets a deleted look go", async () => {
    await look(1, 6);
    await db.exec(MIGRATION);
    await db.query("delete from public.outfits where id = $1", [id(1)]);
    expect((await db.query("select * from private.copy_marks")).rows).toEqual([]);
  });

  it("answers only the site's own server", async () => {
    await db.exec(MIGRATION);
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      await expect(top()).rejects.toMatchObject({ code: "42501" });
      await expect(mark()).rejects.toMatchObject({ code: "42501" });
      await db.exec("reset role");
    }
    await db.exec("set role service_role");
    expect(await top()).toEqual([]);
    await mark();
  });
});
