import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { queryAtlas } from '../lib/src/db.js'

const db = new DatabaseSync(':memory:')
db.exec('CREATE TABLE t (id INTEGER, name TEXT)')
const insert = db.prepare('INSERT INTO t VALUES (?, ?)')
for (let i = 1; i <= 5; i += 1) insert.run(i, `row-${i}`)

const trailing = queryAtlas(db, 'SELECT id FROM t ORDER BY id LIMIT 2', 100)
assert.equal(trailing.rows.length, 2)
assert.deepEqual(trailing.columns, ['id'])

const capped = queryAtlas(db, 'SELECT id FROM t ORDER BY id', 3)
assert.equal(capped.rows.length, 3)
assert.equal(capped.truncated, true)

assert.throws(() => queryAtlas(db, 'DELETE FROM t', 10), /only SELECT/)
assert.throws(() => queryAtlas(db, 'SELECT 1; DELETE FROM t', 10), /modify/)

db.close()
console.log('QUERY SMOKE OK: trailing LIMIT, hard cap, write rejection')
