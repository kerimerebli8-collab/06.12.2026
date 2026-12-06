// Finite migration task (never run at server startup): applies server/*.sql in name order,
// once each, and records applied names in `__migrations`. Development and the published app
// share the managed database, so every migration must be additive and idempotent.
//   node server/migrate.mjs
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import mysql from 'mysql2/promise'

const url = process.env.DATABASE_URL
if (!url) throw new Error('DATABASE_URL is required')
const dir = fileURLToPath(new URL('./', import.meta.url))
const files = readdirSync(dir).filter(name => /^\d{4}_.+\.sql$/.test(name)).sort()
const conn = await mysql.createConnection(url)
try {
  await conn.query('CREATE TABLE IF NOT EXISTS `__migrations` (`name` varchar(255) NOT NULL PRIMARY KEY, `appliedAt` timestamp NOT NULL DEFAULT (now()))')
  const [rows] = await conn.query('SELECT `name` FROM `__migrations`')
  const applied = new Set(rows.map(row => row.name))
  for (const name of files) {
    if (applied.has(name)) {
      console.log(`migrate: ${name} already applied`)
      continue
    }
    const statements = readFileSync(`${dir}${name}`, 'utf8').split(/;\s*(?:\n|$)/).map(s => s.trim()).filter(Boolean)
    for (const sql of statements) await conn.query(sql)
    await conn.query('INSERT INTO `__migrations` (`name`) VALUES (?)', [name])
    console.log(`migrate: ${name} applied`)
  }
} finally {
  await conn.end()
}
