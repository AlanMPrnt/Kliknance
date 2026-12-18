import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { planStore } from './plan-store.js'
import { validate, amountError, dateKey } from './public/model.js'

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
  const budgets = db.prepare('SELECT month, cents FROM budgets ORDER BY month')
  const saveBudget = db.prepare(`INSERT INTO budgets(month, cents) VALUES (?, ?)
    ON CONFLICT(month) DO UPDATE SET cents=excluded.cents`)
  const removeBudget = db.prepare('DELETE FROM budgets WHERE month=?')
  const list = db.prepare('SELECT * FROM expenses ORDER BY date DESC, id DESC')
  const add = db.prepare('INSERT INTO expenses (date,title,cents,category,method) VALUES (?,?,?,?,?)')
  // Compare the original fields in the write itself. A separate read would race another writer.
  // Older clients don't send a snapshot, so they retain the original ID-only behavior.
  const update = 'UPDATE expenses SET date=?,title=?,cents=?,category=?,method=? WHERE id=?'
  const remove = 'DELETE FROM expenses WHERE id=?'
  const unchanged = ' AND (date,title,cents,category,method)=(?,?,?,?,?)'
  const editById = db.prepare(update)
  const deleteById = db.prepare(remove)
  const editIfUnchanged = db.prepare(update + unchanged)
  const deleteIfUnchanged = db.prepare(remove + unchanged)
  const exists = db.prepare('SELECT 1 FROM expenses WHERE id=?')
  const schedules = planStore(db,list,add)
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
      if (method === 'DELETE' && planRequest) return send(...schedules.transact(method,route))
      if (method === 'DELETE' && period) {
        removeBudget.run(period)
        return send(200, budgets.all())
      }

      let body = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        body += part
        if (body.length > 4096) return send(413, 'El registro es demasiado largo.')
      }
      let row
      if (body || method !== 'DELETE') {
        try { row = JSON.parse(body) } catch { return send(400, 'JSON inválido.') }
      }
      const original = match ? row?.original : undefined
      const guarded = original !== undefined || (method === 'DELETE' && body.length > 0)
      if (guarded && (original?.id !== id || validate(original)))
        return send(400,'Revisá los datos originales del gasto.')
      const target = guarded
        ? [id,original.date,original.title,original.cents,original.category,original.method]
        : [id]
      let result
      if (method === 'DELETE') {
        result = (guarded ? deleteIfUnchanged : deleteById).run(...target)
      } else {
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
        const edit = guarded ? editIfUnchanged : editById
        result = match ? edit.run(...values, ...target) : add.run(...values)
      }
      if (!result.changes && original && exists.get(id))
        return send(409, 'Este gasto cambió en otra pestaña. No se aplicaron tus cambios. Recargá la página y revisalo.')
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
