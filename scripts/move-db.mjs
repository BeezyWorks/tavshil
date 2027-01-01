// Copies the live D1 database into another (empty) one, e.g. to put it in a different region. Reads only from the
// source. Run it with edits paused (READ_ONLY=1, see worker/env.ts) for the real move; any time for a rehearsal.
//
//   node scripts/move-db.mjs <target-name> <target-id>
//
// D1 cannot export a database that has virtual tables, so the schema comes from the migrations, the rows from a
// per-table export, and the search index is rebuilt. Ends by comparing every table's row count and contents.
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

const [name, id] = process.argv.slice(2)
if (!name || !/^[0-9a-f-]{36}$/.test(id ?? '')) {
  console.error('usage: node scripts/move-db.mjs <target-name> <target-id>')
  process.exit(1)
}
const root = resolve(import.meta.dirname, '..')
const source = /"database_id":\s*"([^"]+)"/.exec(
  readFileSync(join(root, 'wrangler.jsonc'), 'utf8'),
)[1]
if (source === id) {
  console.error('The target is the database the app uses now. Nothing done.')
  process.exit(1)
}
const dir = mkdtempSync(join(tmpdir(), 'tavshil-move-'))
const config = (db, file) => {
  const path = join(dir, file)
  const d1_databases = [{ binding: 'DB', ...db, migrations_dir: join(root, 'migrations') }]
  writeFileSync(
    path,
    JSON.stringify({ name: 'move', compatibility_date: '2026-08-22', d1_databases }),
  )
  return path
}
const from = {
  name: 'source',
  config: config({ database_name: 'source', database_id: source }, 'from.json'),
}
const to = { name, config: config({ database_name: name, database_id: id }, 'to.json') }

const run = promisify(execFile)
const wrangler = async (db, ...args) =>
  (
    await run('npx', ['wrangler', ...args, '--remote', '--config', db.config], {
      cwd: root,
      maxBuffer: 1 << 28,
      env: { ...process.env, CI: '1' },
    })
  ).stdout
/** Runs every statement in one call and gives each one's rows. */
const queries = async (db, sqls) =>
  JSON.parse(
    await wrangler(db, 'd1', 'execute', db.name, '--json', '--command', sqls.join('; ')),
  ).map((r) => r.results)
const query = async (db, sql) => (await queries(db, [sql]))[0]
const step = (text) => console.log(`${new Date().toISOString().slice(11, 19)}  ${text}`)

const tablesOf = async (db) =>
  (
    await query(
      db,
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_cf%' ESCAPE '\\' AND name NOT LIKE '%\\_fts%' ESCAPE '\\' AND name <> 'd1_migrations' ORDER BY name",
    )
  ).map((r) => r.name)

/** Tables in an order where the rows another table points at are already there. */
async function parentsFirst(db, tables) {
  const links = await queries(
    db,
    tables.map((t) => `PRAGMA foreign_key_list("${t}")`),
  )
  const refs = tables.flatMap((child, i) => links[i].map((l) => ({ child, parent: l.table })))
  const out = []
  const add = (t, above = []) => {
    if (out.includes(t) || above.includes(t)) return
    for (const r of refs) if (r.child === t && r.parent !== t) add(r.parent, [...above, t])
    out.push(t)
  }
  tables.forEach((t) => add(t))
  return out
}

/** Every row of every table, hashed in a fixed order, and the size of the search index, so the copies can be compared. */
async function fingerprint(db, tables) {
  const all = await queries(db, [
    ...tables.map((t) => `SELECT * FROM "${t}"`),
    'SELECT count(*) AS n FROM recipe_fts',
  ])
  const prints = tables.map((t, i) => {
    const rows = all[i].map((r) =>
      JSON.stringify(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1))),
    )
    const hash = createHash('sha256').update(rows.sort().join('\n')).digest('hex')
    return [t, `${rows.length} rows ${hash.slice(0, 16)}`]
  })
  return { ...Object.fromEntries(prints), 'search index': `${all.at(-1)[0].n} rows` }
}

try {
  step('Preparing the target')
  const [tables] = await Promise.all([
    tablesOf(from),
    wrangler(to, 'd1', 'migrations', 'apply', name),
  ])
  const have = await tablesOf(to)
  const missing = tables.filter((t) => !have.includes(t))
  if (missing.length) throw new Error(`The target lacks: ${missing.join(', ')}`)
  const some = await queries(
    to,
    tables.map((t) => `SELECT 1 FROM "${t}" LIMIT 1`),
  )
  const filled = tables.filter((_t, i) => some[i].length)
  if (filled.includes('households'))
    throw new Error('The target already holds households. Use a fresh database.')

  step(`Copying ${tables.length} tables`)
  const dump = join(dir, 'rows.sql')
  const pick = tables.flatMap((t) => ['--table', t])
  const [order] = await Promise.all([
    parentsFirst(from, tables),
    wrangler(from, 'd1', 'export', 'source', '--no-schema', ...pick, '--output', dump),
  ])
  // D1 loads a file in several transactions and the export is in no useful order, so sort it: parents first.
  const rows = readFileSync(dump, 'utf8').split(/^(?=INSERT INTO ")/m)
  const tableOf = (row) => order.indexOf(/^INSERT INTO "([^"]+)"/.exec(row)?.[1])
  writeFileSync(dump, rows.sort((x, y) => tableOf(x) - tableOf(y)).join(''))
  // With no households, what is there are the built-in rows the migrations add. The source has them too.
  if (filled.length)
    await queries(
      to,
      filled.map((t) => `DELETE FROM "${t}"`),
    )
  await wrangler(to, 'd1', 'execute', name, '--yes', '--file', dump)

  step('Rebuilding the search index')
  const fts = readFileSync(join(root, 'migrations/0010_fts_tags.sql'), 'utf8')
  const fill = /^INSERT INTO recipe_fts[\s\S]*?;/m.exec(fts)[0]
  const rebuild = join(dir, 'fts.sql')
  writeFileSync(rebuild, `DELETE FROM recipe_fts;\n${fill}\n`)
  await wrangler(to, 'd1', 'execute', name, '--yes', '--file', rebuild)

  step('Comparing')
  const [a, b] = await Promise.all([fingerprint(from, tables), fingerprint(to, tables)])
  const wrong = Object.keys(a).filter((t) => a[t] !== b[t])
  for (const t of wrong) console.log(`  ${t}: source ${a[t]}, target ${b[t]}`)
  if (wrong.length) throw new Error(`${wrong.length} tables differ`)
  step(`Done: all ${tables.length} tables and the search index match`)
} catch (e) {
  console.error(e.stderr || e.stdout || e.message)
  process.exitCode = 1
} finally {
  // The dump holds the household's data.
  rmSync(dir, { recursive: true, force: true })
}
