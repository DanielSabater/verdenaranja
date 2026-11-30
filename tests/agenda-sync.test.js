import test from 'node:test'
import assert from 'node:assert/strict'
import { acceptAgendaVersion, enqueueAutosave } from '../src/utils/agendaSync.js'

const monday = 'day:2026-11-30'

test('el guardado del lunes espera el envío en curso y conserva el último estado', async () => {
  const queue = { current: Promise.resolve() }
  let release
  const delayed = new Promise(resolve => { release = resolve })
  const writes = []
  const first = enqueueAutosave(queue, async () => {
    writes.push([monday, 'creado'])
    await delayed
  })
  const second = enqueueAutosave(queue, () => writes.push([monday, 'eliminado']))
  await Promise.resolve()
  assert.deepEqual(writes, [[monday, 'creado']])
  release()
  await Promise.all([first, second])
  assert.deepEqual(writes, [[monday, 'creado'], [monday, 'eliminado']])
})

test('una lectura atrasada del lunes no pisa una creación ni un borrado confirmado', () => {
  const versions = new Map()
  const original = '2026-11-30T13:00:00Z'
  const created = '2026-11-30T13:00:01Z'
  const deleted = '2026-11-30T13:00:02Z'
  assert.equal(acceptAgendaVersion(versions, monday, created), true)
  assert.equal(acceptAgendaVersion(versions, monday, original), false)
  assert.equal(acceptAgendaVersion(versions, monday, deleted), true)
  assert.equal(acceptAgendaVersion(versions, monday, created), false)
  assert.equal(acceptAgendaVersion(versions, monday, '2026-11-30T13:00:03Z'), true)
})

test('un error en el envío del lunes permite continuar con el siguiente guardado', async () => {
  const queue = { current: Promise.resolve() }
  const first = enqueueAutosave(queue, () => { throw new Error('Sin conexión') })
  const second = enqueueAutosave(queue, () => monday)
  await assert.rejects(first, /Sin conexión/)
  assert.equal(await second, monday)
})
