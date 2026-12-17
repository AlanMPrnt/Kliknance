import { backup, DatabaseSync } from 'node:sqlite'
import { chmodSync, mkdirSync, mkdtempSync, renameSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const sourceFile = fileURLToPath(new URL('./data/kliknance.sqlite', import.meta.url))
const defaultFolder = join(homedir(), 'Kliknance-respaldos')

function verify(file) {
  const copy = new DatabaseSync(file)
  try {
    // Keep the snapshot portable as one file, even if the source uses WAL.
    if (copy.prepare('PRAGMA journal_mode = DELETE').get().journal_mode !== 'delete')
      throw new Error('No se pudo generar una copia independiente.')
    const checks = copy.prepare('PRAGMA integrity_check').all()
    if (checks.length !== 1 || checks[0].integrity_check !== 'ok' ||
        copy.prepare('PRAGMA foreign_key_check').get())
      throw new Error('La copia no pasó la verificación de integridad.')
    // Older versions may have only the original expenses table.
    copy.prepare('SELECT id, date, title, cents, category, method FROM expenses LIMIT 0').all()
  } finally {
    copy.close()
  }
}

export async function createBackup(source, destination) {
  const db = new DatabaseSync(source, { readOnly:true, timeout:5000 })
  let folder
  try {
    mkdirSync(destination, { recursive:true, mode:0o700 })
    const stamp = new Date().toISOString().replaceAll(':','-')
    folder = mkdtempSync(join(destination, stamp+'-'))
    const temp = join(folder, 'kliknance.sqlite.partial')
    const file = join(folder, 'kliknance.sqlite')
    await backup(db,temp)
    chmodSync(temp,0o600)
    verify(temp)
    renameSync(temp,file)
    return file
  } catch (error) {
    // Only remove the private directory allocated for this attempt.
    if (folder) rmSync(folder,{recursive:true,force:true})
    throw error
  } finally {
    db.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length > 3) throw new Error('Indicá una sola carpeta de destino.')
    const file = await createBackup(sourceFile, resolve(process.argv[2] || defaultFolder))
    console.log('Respaldo verificado. Guardalo en un lugar privado.\n'+file)
  } catch (error) {
    process.exitCode = 1
    console.error('No se pudo completar el respaldo.')
    console.error(error.errcode === 14 ? 'Verificá que hayas iniciado Kliknance y que tengas acceso a la base y al destino.' :
      error.code === 'ERR_SQLITE_ERROR' ? 'Revisá que la base sea de Kliknance y esté en buen estado.' : error.message)
  }
}
