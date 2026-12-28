import { categories, methods, catalogError } from './public/model.js'

export function catalogStore(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS catalog (
    kind TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(kind,name)
  ) STRICT`)
  const insert = db.prepare('INSERT INTO catalog(kind,name) VALUES (?,?)')
  const names = db.prepare('SELECT name FROM catalog WHERE kind=? ORDER BY rowid')
  const list = kind => names.all(kind).map(r=>r.name)
  const snapshot = () => ({category:list('category'),method:list('method')})
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const [kind,defaults] of Object.entries({category:categories,method:methods})) {
      if (!list(kind).length) for (const name of defaults) insert.run(kind,name)
    }
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }

  function save({kind,previous,name} = {}) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const error = catalogError(snapshot(),kind,previous,name)
      if (error) {
        db.exec('ROLLBACK')
        return [400,error]
      }
      if (previous === undefined) insert.run(kind,name)
      else {
        db.prepare('UPDATE catalog SET name=? WHERE kind=? AND name=?').run(name,kind,previous)
        // Both identifiers come from fixed lists, never from a user-entered name.
        const column = kind === 'category' ? 'category' : 'method'
        for (const table of ['expenses','plans']) {
          db.prepare(`UPDATE ${table} SET ${column}=? WHERE ${column}=?`).run(name,previous)
        }
      }
      const result = snapshot()
      db.exec('COMMIT')
      return [200,result]
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
  return {snapshot,save}
}
