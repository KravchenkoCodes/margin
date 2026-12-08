// Reads an Anki .apkg/.colpkg into plain rows (src/anki.ts turns them into Recall cards). Main process only.
// The file is untrusted: only fixed entry names are read, sizes are capped and only a temp copy is opened.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { DatabaseSync } = require("node:sqlite");

const MAX = 1024 * 1024 * 1024;
const BAD = "This is not an Anki deck file (.apkg or .colpkg).";

function zipEntry(buf, wanted) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error(BAD);
  let p = buf.readUInt32LE(end + 16);
  for (let i = 0, n = buf.readUInt16LE(end + 10); i < n; i++) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20), nameLen = buf.readUInt16LE(p + 28);
    const local = buf.readUInt32LE(p + 42);
    if (buf.toString("utf8", p + 46, p + 46 + nameLen) === wanted) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + size);
      return method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: MAX });
    }
    p += 46 + nameLen + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return null;
}

// Newer Anki stores note type settings as protobuf: {field number: value} is all we need.
function proto(buf) {
  const out = {};
  let p = 0;
  const varint = () => {
    let v = 0, mult = 1, b;
    do { b = buf[p++]; v += (b & 0x7f) * mult; mult *= 128; } while (b & 0x80);
    return v;
  };
  while (p < buf.length) {
    const tag = varint(), type = tag & 7, field = Math.floor(tag / 8);
    if (type === 0) out[field] = varint();
    else if (type === 2) { const len = varint(); out[field] = Buffer.from(buf.subarray(p, p + len)).toString("utf8"); p += len; }
    else if (type === 5) p += 4;
    else if (type === 1) p += 8;
    else break;
  }
  return out;
}

const byOrd = (a, b) => a.ord - b.ord;

function noteTypes(db, col) {
  const models = {}, decks = {};
  const has = (t) => !!db.prepare("select 1 from sqlite_master where type = 'table' and name = ?").get(t);
  if (has("notetypes")) {
    const fields = db.prepare("select * from fields").all().sort(byOrd);
    const templates = db.prepare("select * from templates").all().sort(byOrd);
    for (const m of db.prepare("select * from notetypes").all()) {
      models[m.id] = {
        name: m.name,
        cloze: proto(m.config)[1] === 1,
        css: proto(m.config)[3] ?? "",
        fields: fields.filter((f) => f.ntid === m.id).map((f) => f.name),
        templates: templates.filter((t) => t.ntid === m.id).map((t) => { const c = proto(t.config); return { q: c[1] ?? "", a: c[2] ?? "" }; }),
      };
    }
    for (const d of db.prepare("select * from decks").all()) decks[d.id] = d.name.split("\x1f").join("::");
  } else {
    for (const m of Object.values(JSON.parse(col.models))) {
      models[m.id] = {
        name: m.name,
        cloze: m.type === 1,
        css: m.css ?? "",
        fields: [...m.flds].sort(byOrd).map((f) => f.name),
        templates: [...m.tmpls].sort(byOrd).map((t) => ({ q: t.qfmt, a: t.afmt })),
      };
    }
    for (const d of Object.values(JSON.parse(col.decks))) decks[d.id] = d.name;
  }
  return { models, decks };
}

// Anki sorts names with its own "unicase" collation, so plain SQLite refuses to read those tables.
// Swap it for the built-in one in our temp copy, then reopen so the schema is re-read.
function openCollection(file) {
  const fix = new DatabaseSync(file);
  fix.enableDefensive?.(false);
  fix.exec("pragma writable_schema = on; update sqlite_master set sql = replace(sql, 'unicase', 'nocase') where sql like '%unicase%'");
  fix.close();
  return new DatabaseSync(file, { readOnly: true });
}

function readApkg(bytes) {
  const zip = Buffer.from(bytes);
  // Newest format first: new files also carry a dummy collection.anki2 that only says "update Anki".
  let data = zipEntry(zip, "collection.anki21b");
  if (data) data = zlib.zstdDecompressSync(data, { maxOutputLength: MAX });
  else data = zipEntry(zip, "collection.anki21") ?? zipEntry(zip, "collection.anki2");
  if (!data) throw new Error(BAD);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "recall-anki-"));
  let db;
  try {
    const file = path.join(dir, "collection.db");
    fs.writeFileSync(file, data);
    db = openCollection(file);
    const col = db.prepare("select * from col").get();
    return {
      crt: col.crt,
      ...noteTypes(db, col),
      notes: db.prepare("select id, mid, tags, flds from notes").all(),
      cards: db.prepare("select id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid, flags, data from cards").all(),
      revlog: db.prepare("select id, cid, ease, time, type from revlog").all(),
    };
  } finally {
    db?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = { readApkg };
