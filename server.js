import { catalogStore } from './catalog-store.js'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { planStore } from './plan-store.js'
import { currencyOf, possibleDuplicate, validate, amountError, dateKey } from './public/model.js'

const root = new URL('./public/', import.meta.url)
const types = {
  '/': 'text/html', '/style.css': 'text/css', '/mark.svg': 'image/svg+xml',
  '/schedules.js': 'text/javascript', '/payments.js': 'text/javascript', '/payments.css': 'text/css',
  '/app.js': 'text/javascript', '/landscape.js': 'text/javascript',
  '/model.js': 'text/javascript', '/icons.js': 'text/javascript', '/demo.js': 'text/javascript'
}

export function createApp(filename) {
  const db = new DatabaseSync(filename)
  db.exec(`CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL, title TEXT NOT NULL,
    cents INTEGER NOT NULL CHECK(cents > 0),
    category TEXT NOT NULL, method TEXT NOT NULL
  ) STRICT;
  CREATE INDEX IF NOT EXISTS expenses_date ON expenses(date DESC, id DESC);
  CREATE TABLE IF NOT EXISTS budgets (
    month TEXT PRIMARY KEY, cents INTEGER NOT NULL CHECK(cents > 0)
  ) STRICT;`)
  if (!db.prepare('PRAGMA table_info(expenses)').all().some(c=>c.name === 'currency')) {
    db.exec(`ALTER TABLE expenses ADD COLUMN currency TEXT NOT NULL DEFAULT 'ARS'
      CHECK(currency IN ('ARS','USD'))`)
  }
  const budgets = db.prepare('SELECT month, cents FROM budgets ORDER BY month')
  const saveBudget = db.prepare(`INSERT INTO budgets(month, cents) VALUES (?, ?)
    ON CONFLICT(month) DO UPDATE SET cents=excluded.cents`)
  const removeBudget = db.prepare('DELETE FROM budgets WHERE month=?')
  const list = db.prepare('SELECT * FROM expenses ORDER BY date DESC, id DESC')
  const existing = db.prepare('SELECT currency FROM expenses WHERE id=?')
  const createExpense = db.prepare('INSERT INTO expenses (date,title,cents,category,method,currency) VALUES (?,?,?,?,?,?)')
  const candidates = db.prepare(`SELECT * FROM expenses
    WHERE date=? AND cents=? AND currency='ARS' ORDER BY id DESC`)
  function checkedInsert(row,values) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const match = possibleDuplicate(candidates.all(row.date,row.cents),row)
      if (match && match.id!==row.confirmedDuplicateId) {
        db.exec('ROLLBACK')
        const {id,category,method} = match
        return [409,{duplicate:{id,category,method}}]
      }
      createExpense.run(...values)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return [200,list.all()]
  }
  const edit = db.prepare('UPDATE expenses SET date=?,title=?,cents=?,category=?,method=?,currency=? WHERE id=?')
  const remove = db.prepare('DELETE FROM expenses WHERE id=?')
  const catalog = catalogStore(db)
  const schedules = planStore(db,list,createExpense,catalog)
  const server = createServer(async (req, res) => {
    const host = '127.0.0.1:' + server.address().port
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'")
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }
    try {
      const { method, headers } = req
      if (headers.host !== host || (headers.origin && headers.origin !== 'http://' + host)
        || (headers['sec-fetch-site'] === 'cross-site' && headers['sec-fetch-mode'] !== 'navigate'))
        return send(403, 'Origen no permitido.')
      const path = req.url.split('?')[0]
      if (method === 'GET' && Object.hasOwn(types, path)) {
        const file = new URL(path === '/' ? 'index.html' : path.slice(1), root)
        const content = readFileSync(file)
        res.writeHead(200, { 'Content-Type': types[path] + '; charset=utf-8' })
        return res.end(content)
      }
      if (path === '/api/expenses' && method === 'GET') return send(200, list.all())
      if (path === '/api/budgets' && method === 'GET') return send(200, budgets.all())
      if (path === '/api/plans' && method === 'GET') return send(200,schedules.snapshot())
      if (path === '/api/catalog' && method === 'GET') return send(200,catalog.snapshot())
      const catalogWrite = path === '/api/catalog' && method === 'POST'
      const route = path.match(/^\/api\/plans(?:\/([1-9]\d{0,14})(\/pay)?)?$/)
      const planRequest = route && (route[1] && !route[2] ? ['PUT','DELETE'].includes(method) : method === 'POST')
      const period = path.match(/^\/api\/budgets\/((?:19|20)\d\d-(?:0[1-9]|1[0-2]))$/)?.[1]
      const match = path.match(/^\/api\/expenses\/(\d+)$/)
      if (!catalogWrite && !planRequest && !((match || period) && ['PUT', 'DELETE'].includes(method)) && !(path === '/api/expenses' && method === 'POST'))
        return send(404, 'Ruta desconocida.')
      if (headers.origin !== 'http://' + host || headers['content-type'] !== 'application/json')
        return send(403, 'Solicitud no permitida.')
      const id = match ? Number(match[1]) : null
      let result
      if (method === 'DELETE') {
        if (planRequest) return send(...schedules.transact(method,route))
        if (period) {
          removeBudget.run(period)
          return send(200, budgets.all())
        }
        result = remove.run(id)
      } else {
        let body = ''
        req.setEncoding('utf8')
        for await (const part of req) {
          body += part
          if (body.length > 4096) return send(413, 'El registro es demasiado largo.')
        }
        let row
        try { row = JSON.parse(body) } catch { return send(400, 'JSON inválido.') }
        if (catalogWrite) return send(...catalog.save(row ?? {}))
        if (planRequest) return send(...schedules.transact(method,route,row))
        if (period) {
          const error = amountError(row?.cents)
          if (error) return send(400, error)
          saveBudget.run(period, row.cents)
          return send(200, budgets.all())
        }
        // Older clients omit currency. An edit must not silently convert USD to ARS.
        if (match && row && typeof row === 'object' && row.currency === undefined)
          row.currency = existing.get(id)?.currency
        const error = validate(row,catalog.snapshot())
        if (error) return send(400, error)
        if (match && schedules.linked(id)) {
          if (currencyOf(row) !== 'ARS') return send(400,'Los pagos programados se registran en pesos.')
          if (row.date > dateKey()) return send(400,'La fecha de pago no puede ser futura.')
          const fixed = schedules.fixedAmount(id)
          if (fixed && row.cents !== fixed) return send(400,'El importe de una cuota es fijo.')
        }
        const values = [row.date, row.title.trim(), row.cents, row.category, row.method, currencyOf(row)]
        if (!match && row.checkDuplicate===true && currencyOf(row)==='ARS')
          return send(...checkedInsert(row,values))
        result = match ? edit.run(...values, id) : createExpense.run(...values)
      }
      if (!result.changes) return send(404, 'El gasto ya no existe. Actualizá la página.')
      send(200, list.all())
    } catch {
      send(500, 'No se pudo acceder a la base local. Volvé a intentar.')
    }
  })
  server.on('close', () => db.close())
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = new URL('./data/', import.meta.url)
  mkdirSync(data, { recursive: true })
  const server = createApp(fileURLToPath(new URL('kliknance.sqlite', data)))
  const url = 'http://127.0.0.1:4317'
  server.on('error', err => {
    console.error(err.code === 'EADDRINUSE' ? 'El puerto 4317 está en uso. Si Kliknance ya está abierto, visitá ' + url : err.message)
    process.exitCode = 1
  })
  server.listen(4317, '127.0.0.1', () => {
    console.log('Kliknance   ' + url + '\nCtrl+C para cerrar el servidor.')
  })
}
