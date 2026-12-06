import {DatabaseSync} from 'node:sqlite';
import {checkReplacement,copyCheckpoint} from './browser-checkpoint.mjs';

// Web checkpoint स्वरूपासाठी स्वतंत्र SQLite फाइल. जुना ledger येथे रूपांतरित होत नाही.
export class SqliteCheckpointPort {
  #db;

  constructor(path) {
    if(typeof path!=='string'||!path||path===':memory:'||path.startsWith('file:'))throw new RangeError('DURABLE_PATH');
    this.#db=new DatabaseSync(path);
    try {
      this.#db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; BEGIN IMMEDIATE');
      const version=this.#db.prepare('PRAGMA user_version').get().user_version;
      if(version===0){
        const used=this.#db.prepare("SELECT 1 FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1").get();
        if(used)throw new Error('UNKNOWN_SCHEMA');
        this.#db.exec(`CREATE TABLE checkpoints (
          owner TEXT NOT NULL, stream TEXT NOT NULL,
          revision INTEGER NOT NULL CHECK(revision BETWEEN 0 AND 2000),
          nonce BLOB NOT NULL CHECK(length(nonce)=12),
          ciphertext BLOB NOT NULL CHECK(length(ciphertext) BETWEEN 18 AND 8388624),
          PRIMARY KEY(owner,stream)
        ) STRICT;
        PRAGMA user_version=1`);
      }else if(version!==1)throw new Error('SCHEMA_VERSION');
      this.#db.prepare('SELECT owner,stream,revision,nonce,ciphertext FROM checkpoints LIMIT 0');
      this.#db.exec('COMMIT');
    } catch(error) {
      this.close();
      throw error;
    }
  }

  load(owner,stream) {
    const row=this.#db.prepare(`SELECT owner,stream,revision,nonce,ciphertext FROM checkpoints
      WHERE owner=? AND stream=? AND length(nonce)=12 AND length(ciphertext) BETWEEN 18 AND 8388624`).get(owner,stream);
    if(!row)throw new Error('CHECKPOINT_MISSING');
    return copyCheckpoint({version:1,...row});
  }

  initialize(row) {
    const empty=copyCheckpoint(row);
    if(empty.revision!==0)throw new Error('INITIAL_REVISION');
    const result=this.#db.prepare(`INSERT INTO checkpoints(owner,stream,revision,nonce,ciphertext)
      VALUES(?,?,0,?,?) ON CONFLICT(owner,stream) DO NOTHING`)
      .run(empty.owner,empty.stream,empty.nonce,empty.ciphertext);
    if(result.changes!==1)throw new Error('OWNER_EXISTS');
    return 0;
  }

  replace(previous,next) {
    const old=copyCheckpoint(previous),candidate=checkReplacement(old,next);
    // तुलना आणि बदल एकाच टिकाऊ SQL व्यवहारात होतात.
    const result=this.#db.prepare(`UPDATE checkpoints SET revision=?,nonce=?,ciphertext=?
      WHERE owner=? AND stream=? AND revision=? AND nonce=? AND ciphertext=?`)
      .run(candidate.revision,candidate.nonce,candidate.ciphertext,
        old.owner,old.stream,old.revision,old.nonce,old.ciphertext);
    if(result.changes!==1)throw new Error('CHECKPOINT_CONFLICT');
    return candidate.revision;
  }

  close() {
    if(this.#db){this.#db.close();this.#db=null;}
  }
}
