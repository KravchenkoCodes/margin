// Reads an Anki .apkg/.colpkg into plain rows (src/anki.ts turns them into Recall cards).
// The file is untrusted: only fixed entry names are read, sizes are capped and only a temp copy is opened.
use rusqlite::{types::ValueRef, Connection, OpenFlags};
use serde_json::{json, Map, Value};
use std::io::{Cursor, Read};

const MAX: u64 = 1024 * 1024 * 1024;
const BAD: &str = "This is not an Anki deck file (.apkg or .colpkg).";

fn entry(zip: &mut zip::ZipArchive<Cursor<&[u8]>>, name: &str) -> Result<Option<Vec<u8>>, String> {
    let Ok(f) = zip.by_name(name) else { return Ok(None) };
    let mut out = Vec::new();
    f.take(MAX + 1).read_to_end(&mut out).map_err(|_| BAD.to_string())?;
    if out.len() as u64 > MAX {
        return Err("This Anki file is too large.".into());
    }
    Ok(Some(out))
}

/// Newer Anki stores note type settings as protobuf: {field number: value} is all we need.
fn proto(buf: &[u8]) -> Map<String, Value> {
    let mut out = Map::new();
    let mut p = 0;
    let varint = |p: &mut usize| -> Option<u64> {
        let mut v = 0u64;
        for shift in (0..64).step_by(7) {
            let b = *buf.get(*p)?;
            *p += 1;
            v |= ((b & 0x7f) as u64) << shift;
            if b & 0x80 == 0 {
                return Some(v);
            }
        }
        None
    };
    while p < buf.len() {
        let Some(tag) = varint(&mut p) else { break };
        let field = (tag >> 3).to_string();
        match tag & 7 {
            0 => match varint(&mut p) {
                Some(v) => { out.insert(field, v.into()); }
                None => break,
            },
            2 => {
                let Some(len) = varint(&mut p) else { break };
                let end = (p + len as usize).min(buf.len());
                out.insert(field, String::from_utf8_lossy(&buf[p..end]).into());
                p = end;
            }
            5 => p += 4,
            1 => p += 8,
            _ => break,
        }
    }
    out
}

fn rows(db: &Connection, sql: &str) -> Result<Vec<Map<String, Value>>, String> {
    let mut st = db.prepare(sql).map_err(|e| e.to_string())?;
    let names: Vec<String> = st.column_names().map(|s| s.to_string()).collect();
    let mut q = st.query([]).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    while let Some(r) = q.next().map_err(|e| e.to_string())? {
        let mut m = Map::new();
        for (i, n) in names.iter().enumerate() {
            let v = match r.get_ref(i).map_err(|e| e.to_string())? {
                ValueRef::Null => Value::Null,
                ValueRef::Integer(x) => x.into(),
                ValueRef::Real(x) => x.into(),
                ValueRef::Text(t) => String::from_utf8_lossy(t).into(),
                // Only protobuf config columns are blobs; keep the bytes for proto().
                ValueRef::Blob(b) => Value::Array(b.iter().map(|&x| x.into()).collect()),
            };
            m.insert(n.clone(), v);
        }
        out.push(m);
    }
    Ok(out)
}

fn bytes(v: &Value) -> Vec<u8> {
    v.as_array().map(|a| a.iter().filter_map(|x| x.as_u64()).map(|x| x as u8).collect()).unwrap_or_default()
}

fn by_ord(mut v: Vec<Map<String, Value>>) -> Vec<Map<String, Value>> {
    v.sort_by_key(|r| r.get("ord").and_then(Value::as_i64).unwrap_or(0));
    v
}

fn note_types(db: &Connection, col: &Map<String, Value>) -> Result<(Value, Value), String> {
    let mut models = Map::new();
    let mut decks = Map::new();
    let has: bool = db
        .query_row("select count(*) from sqlite_master where type = 'table' and name = 'notetypes'", [], |r| r.get::<_, i64>(0))
        .map_err(|e| e.to_string())?
        > 0;
    if has {
        let fields = by_ord(rows(db, "select * from fields")?);
        let templates = by_ord(rows(db, "select * from templates")?);
        for m in rows(db, "select * from notetypes")? {
            let id = &m["id"];
            let c = proto(&bytes(&m["config"]));
            models.insert(id.to_string(), json!({
                "name": m["name"],
                "cloze": c.get("1").and_then(Value::as_u64) == Some(1),
                "css": c.get("3").cloned().unwrap_or("".into()),
                "fields": fields.iter().filter(|f| &f["ntid"] == id).map(|f| f["name"].clone()).collect::<Vec<_>>(),
                "templates": templates.iter().filter(|t| &t["ntid"] == id).map(|t| {
                    let c = proto(&bytes(&t["config"]));
                    json!({ "q": c.get("1").cloned().unwrap_or("".into()), "a": c.get("2").cloned().unwrap_or("".into()) })
                }).collect::<Vec<_>>(),
            }));
        }
        for d in rows(db, "select id, name from decks")? {
            decks.insert(d["id"].to_string(), d["name"].as_str().unwrap_or("").replace('\x1f', "::").into());
        }
    } else {
        let parse = |k: &str| -> Result<Map<String, Value>, String> {
            serde_json::from_str(col.get(k).and_then(Value::as_str).unwrap_or("{}")).map_err(|_| BAD.to_string())
        };
        let ord = |v: &Value| -> Vec<Value> {
            let mut a = v.as_array().cloned().unwrap_or_default();
            a.sort_by_key(|x| x["ord"].as_i64().unwrap_or(0));
            a
        };
        for m in parse("models")?.values() {
            models.insert(m["id"].to_string().trim_matches('"').to_string(), json!({
                "name": m["name"],
                "cloze": m["type"].as_i64() == Some(1),
                "css": m.get("css").cloned().unwrap_or("".into()),
                "fields": ord(&m["flds"]).iter().map(|f| f["name"].clone()).collect::<Vec<_>>(),
                "templates": ord(&m["tmpls"]).iter().map(|t| json!({ "q": t["qfmt"], "a": t["afmt"] })).collect::<Vec<_>>(),
            }));
        }
        for d in parse("decks")?.values() {
            decks.insert(d["id"].to_string().trim_matches('"').to_string(), d["name"].clone());
        }
    }
    Ok((models.into(), decks.into()))
}

pub fn read(file: &[u8]) -> Result<Value, String> {
    let mut zip = zip::ZipArchive::new(Cursor::new(file)).map_err(|_| BAD.to_string())?;
    // Newest format first: new files also carry a dummy collection.anki2 that only says "update Anki".
    let data = match entry(&mut zip, "collection.anki21b")? {
        Some(z) => {
            let mut out = Vec::new();
            zstd::Decoder::new(&z[..]).map_err(|_| BAD.to_string())?.take(MAX + 1).read_to_end(&mut out).map_err(|_| BAD.to_string())?;
            if out.len() as u64 > MAX {
                return Err("This Anki file is too large.".into());
            }
            out
        }
        None => match entry(&mut zip, "collection.anki21")? {
            Some(d) => d,
            None => entry(&mut zip, "collection.anki2")?.ok_or(BAD)?,
        },
    };
    let dir = std::env::temp_dir().join(format!("recall-anki-{}-{}", std::process::id(), crate::nanos()));
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let result = (|| {
        let path = dir.join("collection.db");
        std::fs::write(&path, &data).map_err(|e| e.to_string())?;
        let db = Connection::open_with_flags(&path, OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(|_| BAD.to_string())?;
        // Anki sorts names with its own "unicase" collation; SQLite won't read those tables without one.
        db.create_collation("unicase", |a, b| a.to_lowercase().cmp(&b.to_lowercase())).map_err(|e| e.to_string())?;
        let col = rows(&db, "select * from col").map_err(|_| BAD.to_string())?.into_iter().next().ok_or(BAD)?;
        let (models, decks) = note_types(&db, &col)?;
        let out = json!({
            "crt": col["crt"],
            "models": models,
            "decks": decks,
            "notes": rows(&db, "select id, mid, tags, flds from notes")?,
            "cards": rows(&db, "select id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid, flags, data from cards")?,
            "revlog": rows(&db, "select id, cid, ease, time, type from revlog")?,
        });
        Ok(out)
    })();
    let _ = std::fs::remove_dir_all(&dir);
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn pb(fields: &[(u8, &str)]) -> Vec<u8> {
        let mut v = Vec::new();
        for (f, s) in fields {
            v.extend([(f << 3) | 2, s.len() as u8]);
            v.extend(s.as_bytes());
        }
        v
    }

    fn apkg(name: &str, db: &[u8]) -> Vec<u8> {
        let mut buf = Cursor::new(Vec::new());
        let mut z = zip::ZipWriter::new(&mut buf);
        let o = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        if name != "collection.anki2" {
            z.start_file("collection.anki2", o).unwrap();
            z.write_all(b"dummy: please update Anki").unwrap();
        }
        z.start_file(name, o).unwrap();
        z.write_all(db).unwrap();
        z.finish().unwrap();
        buf.into_inner()
    }

    /// Current Anki format: zstd collection, protobuf note types, "unicase" tables.
    #[test]
    fn reads_new_format() {
        let path = std::env::temp_dir().join(format!("recall-anki-test-{}.db", crate::nanos()));
        {
            let db = Connection::open(&path).unwrap();
            db.create_collation("unicase", |a, b| a.to_lowercase().cmp(&b.to_lowercase())).unwrap();
            db.execute_batch(
                "create table col (crt integer, models text, decks text);
                 insert into col values (1700000000, '', '');
                 create table notetypes (id integer primary key, name text collate unicase, config blob);
                 create table fields (ntid integer, ord integer, name text collate unicase, config blob);
                 create table templates (ntid integer, ord integer, name text collate unicase, config blob);
                 create table decks (id integer primary key, name text collate unicase);
                 insert into decks values (1, 'Physics' || char(31) || 'Waves');
                 insert into fields values (7, 1, 'Back', x''), (7, 0, 'Front', x'');
                 create table notes (id integer, mid integer, tags text, flds text);
                 insert into notes values (10, 7, ' hw ', 'What is c?' || char(31) || '3e8 m/s');
                 create table cards (id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid, flags, data);
                 insert into cards values (20, 10, 1, 0, 2, 2, 100, 5, 2500, 3, 0, 0, 0, 1, '{}');
                 create table revlog (id, cid, ease, time, type);
                 insert into revlog values (1700000000000, 20, 3, 4000, 1);",
            )
            .unwrap();
            db.execute("insert into notetypes values (7, 'Basic', ?)", [pb(&[(3, ".card{color:red}")])]).unwrap();
            db.execute("insert into templates values (7, 0, 'Card 1', ?)", [pb(&[(1, "{{Front}}"), (2, "{{Back}}")])]).unwrap();
        }
        let raw = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        let out = read(&apkg("collection.anki21b", &zstd::encode_all(&raw[..], 3).unwrap())).unwrap();
        assert_eq!(out["decks"]["1"], "Physics::Waves");
        assert_eq!(out["models"]["7"], json!({"name": "Basic", "cloze": false, "css": ".card{color:red}",
            "fields": ["Front", "Back"], "templates": [{"q": "{{Front}}", "a": "{{Back}}"}]}));
        assert_eq!(out["notes"][0]["flds"], "What is c?\x1f3e8 m/s");
        assert_eq!(out["cards"][0]["ivl"], 5);
        assert_eq!(out["revlog"][0]["id"], 1700000000000i64);
        assert_eq!(out["crt"], 1700000000);
    }

    /// Older Anki: deflated collection.anki2, note types and decks as JSON in `col`.
    #[test]
    fn reads_legacy_format() {
        let path = std::env::temp_dir().join(format!("recall-anki-test-{}.db", crate::nanos()));
        {
            let db = Connection::open(&path).unwrap();
            let models = json!({"10": {"id": 10, "name": "Cloze", "type": 1, "css": "",
                "flds": [{"name": "Extra", "ord": 1}, {"name": "Text", "ord": 0}],
                "tmpls": [{"ord": 0, "qfmt": "{{cloze:Text}}", "afmt": "{{cloze:Text}}"}]}});
            db.execute_batch(
                "create table col (crt, models, decks);
                 create table notes (id, mid, tags, flds);
                 create table cards (id, nid, did, ord, type, queue, due, ivl, factor, reps, lapses, odue, odid, flags, data);
                 create table revlog (id, cid, ease, time, type);
                 insert into notes values (1, 10, '', '{{c1::Volts}}' || char(31) || '');
                 insert into cards values (101, 1, 1, 0, 0, 0, 3, 0, 0, 0, 0, 0, 0, 0, '');",
            )
            .unwrap();
            db.execute("insert into col values (1700000000, ?, ?)",
                [models.to_string(), json!({"1": {"id": 1, "name": "Physics::Circuits"}}).to_string()]).unwrap();
        }
        let raw = std::fs::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();
        let out = read(&apkg("collection.anki2", &raw)).unwrap();
        assert_eq!(out["models"]["10"], json!({"name": "Cloze", "cloze": true, "css": "",
            "fields": ["Text", "Extra"], "templates": [{"q": "{{cloze:Text}}", "a": "{{cloze:Text}}"}]}));
        assert_eq!(out["decks"]["1"], "Physics::Circuits");
        assert_eq!(out["cards"][0]["id"], 101);
        assert_eq!(out["revlog"], json!([]));
    }

    #[test]
    fn rejects_other_files() {
        assert_eq!(read(b"not a zip").unwrap_err(), BAD);
        assert_eq!(read(&apkg("other.txt", b"x")).unwrap_err(), BAD);
    }
}
