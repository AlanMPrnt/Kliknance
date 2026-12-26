import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { planStore } from './plan-store.js'
import { validate, amountError, dateKey } from './public/model.js'

const requestKey = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const root = new URL('./public/', import.meta.url)
const types = {
  '/': 'text/html', '/style.css': 'text/css', '/mark.svg': 'image/svg+xml',
  '/schedules.js': 'text/javascript', '/payments.js': 'text/javascript', '/payments.css': 'text/css',
  '/app.js': 'text/javascript', '/landscape.js': 'text/javascript',
  '/model.js': 'text/javascript', '/icons.js': 'text/javascript', '/demo.js': 'text/javascript'
}

// A lost HTTP response must not turn a retry into a second expense.
// Keep only the request key after deletion so a late retry cannot restore the expense.
function expenseRecorder(db, add) {
  db.exec(`CREATE TABLE IF NOT EXISTS expense_requests (
    requestId TEXT PRIMARY KEY,
    expenseId INTEGER UNIQUE REFERENCES expenses(id) ON DELETE SET NULL
  ) STRICT;`)
  const lookup = db.prepare(`SELECT (e.date,e.title,e.cents,e.category,e.method) = (?,?,?,?,?) AS unchanged
    FROM expense_requests r LEFT JOIN expenses e ON e.id=r.expenseId WHERE r.requestId=?`)
  const remember = db.prepare('INSERT INTO expense_requests (requestId,expenseId) VALUES (?,?)')
  return (requestId, values) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const previous = lookup.get(...values,requestId)
      if (!previous) {
        const expense = add.run(...values)
        remember.run(requestId,expense.lastInsertRowid)
      }
      db.exec('COMMIT')
      return !previous || !!previous.unchanged
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }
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
  const budgets = db.prepare('SELECT month, cents FROM budgets ORDER BY month')
  const saveBudget = db.prepare(`INSERT INTO budgets(month, cents) VALUES (?, ?)
    ON CONFLICT(month) DO UPDATE SET cents=excluded.cents`)
  const removeBudget = db.prepare('DELETE FROM budgets WHERE month=?')
  const list = db.prepare('SELECT * FROM expenses ORDER BY date DESC, id DESC')
  const add = db.prepare('INSERT INTO expenses (date,title,cents,category,method) VALUES (?,?,?,?,?)')
  const edit = db.prepare('UPDATE expenses SET date=?,title=?,cents=?,category=?,method=? WHERE id=?')
  const remove = db.prepare('DELETE FROM expenses WHERE id=?')
  const schedules = planStore(db,list,add)
  const recordOnce = expenseRecorder(db,add)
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
      const route = path.match(/^\/api\/plans(?:\/([1-9]\d{0,14})(\/pay)?)?$/)
      const planRequest = route && (route[1] && !route[2] ? ['PUT','DELETE'].includes(method) : method === 'POST')
      const period = path.match(/^\/api\/budgets\/((?:19|20)\d\d-(?:0[1-9]|1[0-2]))$/)?.[1]
      const match = path.match(/^\/api\/expenses\/(\d+)$/)
      if (!planRequest && !((match || period) && ['PUT', 'DELETE'].includes(method)) && !(path === '/api/expenses' && method === 'POST'))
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
        if (planRequest) return send(...schedules.transact(method,route,row))
        if (period) {
          const error = amountError(row?.cents)
          if (error) return send(400, error)
          saveBudget.run(period, row.cents)
          return send(200, budgets.all())
        }
        const error = validate(row)
        if (error) return send(400, error)
        if (match && schedules.linked(id)) {
          if (row.date > dateKey()) return send(400,'La fecha de pago no puede ser futura.')
          const fixed = schedules.fixedAmount(id)
          if (fixed && row.cents !== fixed) return send(400,'El importe de una cuota es fijo.')
        }
        const values = [row.date, row.title.trim(), row.cents, row.category, row.method]
        if (method === 'POST' && row.requestId !== undefined) {
          if (typeof row.requestId !== 'string' || !requestKey.test(row.requestId))
            return send(400,'El identificador de la solicitud no es válido.')
          if (!recordOnce(row.requestId,values))
            return send(409,'Este envío ya se procesó y los datos cambiaron. Recargá la página y revisá tus gastos.')
          return send(200,list.all())
        }
        result = match ? edit.run(...values, id) : add.run(...values)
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
