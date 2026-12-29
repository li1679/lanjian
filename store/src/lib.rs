//! The Android database stays here. JS sends keys and bounded pieces, never SQL
//! or paths. A replacement is built in the inactive slot; changing slots and
//! recording the recovery point are part of the same SQLite transaction.
use jni::{
    objects::{JObject, JString},
    sys::jstring,
    JNIEnv,
};
use rusqlite::{params, params_from_iter, types::Value as SqlValue, Connection};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::Mutex;
use std::time::Duration;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

#[derive(Serialize, Deserialize)]
struct Part {
    id: String,
    part: u32,
    value: String,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
enum Command {
    Open,
    Read {
        catalog: bool,
        ids: Option<Vec<String>>,
        after: Option<(String, i64)>,
    },
    Begin {
        replace: bool,
    },
    Write {
        rows: Vec<Part>,
        deletes: Vec<String>,
    },
    Finish,
    Abort,
    Revert,
}

struct Store {
    db: Connection,
    reader: Connection,
    pending: Option<i64>,
}

impl Store {
    fn open(path: &str) -> Result<Self> {
        let db = Connection::open(path)?;
        db.busy_timeout(Duration::from_secs(3))?;
        db.execute_batch(
            "PRAGMA journal_mode=WAL;
             PRAGMA synchronous=FULL;
             PRAGMA temp_store=MEMORY;
             CREATE TABLE IF NOT EXISTS records (
                slot INTEGER NOT NULL, id TEXT NOT NULL, part INTEGER NOT NULL,
                value TEXT NOT NULL, PRIMARY KEY (slot, id, part)
             ) WITHOUT ROWID;
             CREATE TABLE IF NOT EXISTS library (
                singleton INTEGER PRIMARY KEY CHECK(singleton=1),
                active INTEGER NOT NULL CHECK(active IN (0,1)),
                recovery INTEGER NOT NULL
             );
             INSERT OR IGNORE INTO library VALUES(1,0,0);",
        )?;
        let reader = Connection::open(path)?;
        reader.execute_batch("PRAGMA query_only=ON;")?;
        Ok(Self {
            db,
            reader,
            pending: None,
        })
    }

    fn read(
        &self,
        catalog: bool,
        ids: Option<Vec<String>>,
        after: Option<(String, i64)>,
    ) -> Result<Value> {
        // A second connection keeps concurrent prefetches away from partial writes.
        let (id, part) = after.unwrap_or_else(|| (String::new(), -1));
        let mut query = String::from(
            "SELECT id,part,value FROM records
             WHERE slot=(SELECT active FROM library) AND (id,part)>(?,?)",
        );
        let mut args = vec![SqlValue::Text(id), SqlValue::Integer(part)];
        if catalog {
            // Use two primary-key ranges. Neither the body pages nor embedded
            // images are visited when opening a shelf, even for a large collection.
            query = String::from(
                "SELECT id,part,value FROM records
                   WHERE slot=(SELECT active FROM library) AND id<'chapter:' AND (id,part)>(?1,?2)
                 UNION ALL
                 SELECT id,part,value FROM records
                   WHERE slot=(SELECT active FROM library) AND id>='cover;' AND id!='restorePoint'
                     AND (id,part)>(?1,?2)",
            );
        } else if let Some(keys) = ids {
            if keys.is_empty() || keys.len() > 500 {
                return Err("读取键数量无效".into());
            }
            query.push_str(" AND id IN (");
            query.push_str(&vec!["?"; keys.len()].join(","));
            query.push(')');
            args.extend(keys.into_iter().map(SqlValue::Text));
        }
        query.push_str(" ORDER BY id,part");
        let mut stmt = self.reader.prepare_cached(&query)?;
        let mut rows = stmt.query(params_from_iter(args))?;
        let mut data = Vec::new();
        let mut bytes = 0;
        let mut more = false;
        while let Some(row) = rows.next()? {
            if bytes >= 128 * 1024 || data.len() >= 512 {
                more = true;
                break;
            }
            let piece = Part {
                id: row.get(0)?,
                part: row.get(1)?,
                value: row.get(2)?,
            };
            bytes += piece.value.len() + piece.id.len();
            data.push(piece);
        }
        Ok(json!({ "rows": data, "more": more }))
    }

    fn rollback(&mut self) {
        self.pending = None;
        if !self.db.is_autocommit() {
            let _ = self.db.execute_batch("ROLLBACK");
        }
    }

    fn apply(&mut self, command: Command) -> Result<Value> {
        match command {
            Command::Open => {
                self.rollback();
                let can_revert: bool =
                    self.db
                        .query_row("SELECT recovery FROM library", [], |r| r.get(0))?;
                return Ok(json!({ "canRevert": can_revert }));
            }
            Command::Read {
                catalog,
                ids,
                after,
            } => return self.read(catalog, ids, after),
            Command::Begin { replace } => {
                if self.pending.is_some() {
                    return Err("已有未完成的写入".into());
                }
                self.db.execute_batch("BEGIN IMMEDIATE")?;
                let slot: i64 = self
                    .db
                    .query_row("SELECT active FROM library", [], |r| r.get(0))?;
                self.pending = Some(if replace { 1 - slot } else { slot });
                if replace {
                    self.db
                        .execute("DELETE FROM records WHERE slot=?", [1 - slot])?;
                    self.db
                        .execute("UPDATE library SET active=?, recovery=1", [1 - slot])?;
                }
            }
            Command::Write { rows, deletes } => {
                let slot = self.pending.ok_or("缺少写入事务")?;
                let mut drop = self
                    .db
                    .prepare_cached("DELETE FROM records WHERE slot=? AND id=?")?;
                let mut insert = self
                    .db
                    .prepare_cached("INSERT INTO records(slot,id,part,value) VALUES(?,?,?,?)")?;
                for id in deletes {
                    drop.execute(params![slot, id])?;
                }
                for row in rows {
                    if row.part == 0 {
                        drop.execute(params![slot, row.id])?;
                    }
                    insert.execute(params![slot, row.id, row.part, row.value])?;
                }
            }
            Command::Finish => {
                if self.pending.is_none() {
                    return Err("写入事务已失效".into());
                }
                self.db.execute_batch("COMMIT")?;
                self.pending = None;
            }
            Command::Abort => self.rollback(),
            Command::Revert => {
                let tx = self.db.transaction()?;
                if tx.execute("UPDATE library SET active=1-active WHERE recovery=1", [])? != 1 {
                    return Err("没有可用的恢复点".into());
                }
                tx.commit()?;
            }
        }
        Ok(json!({}))
    }
}

static CURRENT: Mutex<Option<Store>> = Mutex::new(None);

fn dispatch(path: &str, message: &str) -> Result<Value> {
    let mut guard = CURRENT.lock().map_err(|_| "书库暂不可用")?;
    if guard.is_none() {
        *guard = Some(Store::open(path)?);
    }
    let store = guard.as_mut().ok_or("书库打开失败")?;
    let command = serde_json::from_str(message)?;
    let result = store.apply(command);
    if result.is_err() {
        store.rollback();
    }
    result
}

#[no_mangle]
pub extern "system" fn Java_com_localediting_app_LibraryPlugin_request(
    mut env: JNIEnv,
    _obj: JObject,
    path: JString,
    message: JString,
) -> jstring {
    let mut call = || -> Result<Value> {
        let path: String = env.get_string(&path)?.into();
        let message: String = env.get_string(&message)?.into();
        dispatch(&path, &message)
    };
    let response = call().unwrap_or_else(|e| json!({ "error": e.to_string() }));
    match env.new_string(response.to_string()) {
        Ok(s) => s.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn atomic_save_and_reversible_restore() -> Result<()> {
        let path = std::env::temp_dir().join(format!("lanjian-{}.sqlite3", std::process::id()));
        {
            let mut store = Store::open(path.to_str().unwrap())?;
            let write = |s: &mut Store, name: &str, replace: bool| -> Result<()> {
                s.apply(Command::Begin { replace })?;
                s.apply(Command::Write {
                    rows: vec![
                        Part {
                            id: "book:1".into(),
                            part: 0,
                            value: name.into(),
                        },
                        Part {
                            id: "cover:1".into(),
                            part: 0,
                            value: "独立封面".into(),
                        },
                        Part {
                            id: "chapter:a".into(),
                            part: 0,
                            value: "长篇".into(),
                        },
                        Part {
                            id: "chapter;0:a".into(),
                            part: 0,
                            value: "🌊".repeat(32768),
                        },
                        Part {
                            id: "chapter;0:a".into(),
                            part: 1,
                            value: "完".into(),
                        },
                    ],
                    deletes: vec![],
                })?;
                Ok(())
            };
            let title = |s: &Store| -> Result<Value> {
                let data = s.read(true, None, None)?;
                assert_eq!(data["rows"].as_array().unwrap().len(), 1);
                Ok(data["rows"][0]["value"].clone())
            };
            write(&mut store, "澜笺", false)?;
            store.apply(Command::Finish)?;
            let page = store.read(false, Some(vec!["chapter;0:a".into()]), None)?;
            assert_eq!(page["more"], true);
            let next = store.read(
                false,
                Some(vec!["chapter;0:a".into()]),
                Some(("chapter;0:a".into(), 0)),
            )?;
            assert_eq!(next["rows"][0]["value"], "完");
            write(&mut store, "未提交", true)?;
            assert_eq!(title(&store)?, "澜笺");
            store.apply(Command::Abort)?;
            assert_eq!(title(&store)?, "澜笺");
            write(&mut store, "新书库", true)?;
            store.apply(Command::Finish)?;
            assert_eq!(title(&store)?, "新书库");
            store.apply(Command::Revert)?;
            assert_eq!(title(&store)?, "澜笺");
            store.apply(Command::Revert)?;
            assert_eq!(title(&store)?, "新书库");
        }
        std::fs::remove_file(path)?;
        Ok(())
    }
}
