import { createRequire } from "node:module";
import { deflateRawSync, zstdCompressSync } from "node:zlib";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { cloze, fillCloze, fromAnki, toText } from "./anki";
import { instantiate } from "./engine";

const require = createRequire(import.meta.url);
const { readApkg } = require("../electron/anki.cjs");
const { DatabaseSync } = require("node:sqlite");

/** Smallest valid zip: local headers, central directory, end record (no CRC check on read). */
function zip(files: [string, Buffer, boolean?][]) {
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const [name, raw, deflate] of files) {
    const data = deflate ? deflateRawSync(raw) : raw;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(name.length, 26);
    const dir = Buffer.alloc(46);
    dir.writeUInt32LE(0x02014b50, 0);
    dir.writeUInt16LE(deflate ? 8 : 0, 10);
    dir.writeUInt32LE(data.length, 20);
    dir.writeUInt16LE(name.length, 28);
    dir.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), data);
    central.push(dir, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

function database(sql: string, rows: [string, unknown[]][]) {
  const dir = mkdtempSync(join(tmpdir(), "anki-test-"));
  const file = join(dir, "c.db");
  const db = new DatabaseSync(file);
  db.exec(`create table col (crt, models, decks);
    create table notes (id, mid, tags, flds);
    create table cards (id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid, flags, data);
    create table revlog (id, cid, ease, time, type); ${sql}`);
  for (const [q, v] of rows) db.prepare(q).run(...v);
  // Anki's real files name a collation ("unicase") that only Anki has; fake it by editing the schema.
  db.enableDefensive?.(false);
  db.exec("pragma writable_schema = on; update sqlite_master set sql = replace(sql, 'collate nocase', 'collate unicase') where sql like '%collate nocase%'");
  db.close();
  const buf = readFileSync(file);
  rmSync(dir, { recursive: true });
  return buf;
}

const CRT = 1_700_000_000;
const card = (id: number, nid: number, o: Partial<Record<"ord" | "type" | "queue" | "due" | "ivl" | "flags", number>> & { data?: string } = {}) =>
  ["insert into cards values (?,?,1,?,?,?,?,?,2500,3,1,0,0,?,?)", [id, nid, o.ord ?? 0, o.type ?? 0, o.queue ?? 0, o.due ?? 1, o.ivl ?? 0, o.flags ?? 0, o.data ?? ""]] as [string, unknown[]];

const legacy = () => {
  const models = {
    10: { id: 10, name: "Basic (reversed)", type: 0, flds: [{ name: "Front", ord: 0 }, { name: "Back", ord: 1 }], tmpls: [
      { ord: 0, qfmt: "{{Front}}", afmt: "{{FrontSide}}<hr id=answer>{{Back}}" },
      { ord: 1, qfmt: "{{#Back}}{{Back}}{{/Back}}", afmt: "{{FrontSide}}<hr id=answer>{{Front}}" },
    ] },
    11: { id: 11, name: "Cloze", type: 1, flds: [{ name: "Text", ord: 0 }], tmpls: [{ ord: 0, qfmt: "{{cloze:Text}}", afmt: "{{cloze:Text}}" }] },
  };
  return database("", [
    ["insert into col values (?,?,?)", [CRT, JSON.stringify(models), JSON.stringify({ 1: { id: 1, name: "Physics::Circuits" } })]],
    ["insert into notes values (1, 10, ' ohm marked ', ?)", ["<b>Ohm</b>'s law?\x1fV = IR"]],
    ["insert into notes values (2, 11, '', ?)", ["{{c1::Volts}} = {{c2::amps::unit}} × ohms"]],
    card(101, 1, { type: 2, queue: 2, due: 100, ivl: 30, flags: 1, data: '{"s":42.5,"d":6.1}' }),
    card(102, 1, { ord: 1, queue: -1, due: 2 }),
    card(103, 2, { due: 3 }),
    card(104, 2, { ord: 1, due: 4 }),
    ["insert into revlog values (?, 101, 3, 4000, 0)", [CRT * 1000 + 5]],
    ["insert into revlog values (?, 101, 4, 2000, 1)", [CRT * 1000 + 9]],
  ]);
};

describe("Anki import", () => {
  it("reads a legacy .apkg with decks, templates, cloze, scheduling and history", () => {
    const r = fromAnki(readApkg(zip([["collection.anki2", legacy(), true]])));
    expect(r.skipped).toBe(0);
    const by = Object.fromEntries(r.cards.map((c) => [c.id, c]));
    const v = (id: string) => by[id].template.variants[0];
    expect(v("anki-101")).toMatchObject({ question: "**Ohm**'s law?", answer: "V = IR" });
    expect(v("anki-102")).toMatchObject({ question: "V = IR", answer: "**Ohm**'s law?" });
    expect(v("anki-103")).toMatchObject({ question: "[...] = amps × ohms", answer: "**Volts** = amps × ohms" });
    expect(v("anki-104").question).toBe("Volts = [unit] × ohms");
    expect(by["anki-101"]).toMatchObject({ deck: "Physics::Circuits", tags: ["ohm", "marked"], flag: 1 });
    expect(by["anki-101"].srs).toMatchObject({ state: 2, stability: 42.5, difficulty: 6.1, scheduled_days: 30, reps: 3, lapses: 1 });
    expect(+by["anki-101"].srs.due).toBe(CRT * 1000 + 100 * 86400000);
    expect(+by["anki-101"].srs.last_review!).toBe(CRT * 1000 + 9);
    expect(by["anki-102"]).toMatchObject({ suspended: true, srs: { state: 0 } });
    expect(r.logs.map((l) => [l.rating, l.wasNew, l.state])).toEqual([[3, true, 0], [4, false, 2]]);
  });

  it("prefers the new zstd format with protobuf note types over the dummy file", () => {
    const field = (n: number, s: string) => Buffer.concat([Buffer.from([(n << 3) | 2, s.length]), Buffer.from(s)]);
    const db = database(
      `create table notetypes (id, name, config);
       create table fields (ntid integer, ord integer, name text collate nocase, primary key (ntid, ord)) without rowid;
       create unique index idx_fields_name on fields (name, ntid);
       create table templates (ntid integer, ord integer, name text collate nocase, config, primary key (ntid, ord)) without rowid;
       create unique index idx_templates_name on templates (name, ntid);
       create table decks (id, name);`,
      [
        ["insert into col values (?, '', '')", [CRT]],
        ["insert into notetypes values (10, 'Basic', ?)", [Buffer.from([])]],
        ["insert into fields values (10, 1, 'Back')", []],
        ["insert into fields values (10, 0, 'Front')", []],
        ["insert into templates values (10, 0, 'Card 1', ?)", [Buffer.concat([field(1, "{{Front}}"), field(2, "{{Back}}")])]],
        ["insert into decks values (1, ?)", ["Maths\x1fAlgebra"]],
        ["insert into notes values (1, 10, '', ?)", ["q\x1fa"]],
        card(1, 1),
      ],
    );
    const dummy = database("", [["insert into col values (0, '{}', '{}')", []]]);
    const r = fromAnki(readApkg(zip([["collection.anki2", dummy], ["collection.anki21b", zstdCompressSync(db)]])));
    expect(r.cards).toHaveLength(1);
    expect(r.cards[0].deck).toBe("Maths::Algebra");
    expect(r.cards[0].template.variants[0]).toMatchObject({ question: "q", answer: "a" });
  });

  it("refuses files that are not Anki decks", () => {
    expect(() => readApkg(Buffer.from("hello"))).toThrow(/not an Anki deck/);
    expect(() => readApkg(zip([["notes.txt", Buffer.from("x")]]))).toThrow(/not an Anki deck/);
  });

  it("keeps maths, money and double braces intact through the card engine", () => {
    const text = toText("<div>Costs $5 &amp; \\(x^{{2}}\\)</div>[$]\\frac{a}{b}[/$] <img src=\"x.png\">");
    expect(text).toContain("Costs \\$5 & \\(x^{ {2}}\\)");
    expect(text).toContain("\\(\\frac{a}{b}\\)");
    expect(text).toContain("[image]");
    const t = { vars: [], constraints: [], variants: [{ question: text, answer: "", solution: "" }] };
    expect(instantiate(t).question).toBe(text);
  });

  it("fills cloze blanks into the question, keeping extra text separate", () => {
    expect(fillCloze("k = [...].", "k = **EA/L**.")).toEqual({ filled: "k = **EA/L**.", extra: "" });
    expect(fillCloze("[unit] × [...] (V)", "**Volts** × **ohms** (V)\nOhm's law")).toEqual({ filled: "**Volts** × **ohms** (V)", extra: "Ohm's law" });
    expect(fillCloze("What is [x]?", "A variable")).toBeNull();
    expect(fillCloze("Solve \\[x\\]", "Solve \\[x\\]")).toBeNull();
  });

  it("handles nested clozes", () => {
    const s = "{{c1::a {{c2::b}} c}}";
    expect(cloze(s, 1, false)).toBe("[...]");
    expect(cloze(s, 2, false)).toBe("a [...] c");
  });
});
