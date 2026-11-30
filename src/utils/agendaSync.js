export function acceptAgendaVersion(versions, id, updatedAt) {
  const timestamp = Date.parse(updatedAt)
  if (!Number.isFinite(timestamp)) return !versions.has(id)
  if (timestamp <= (versions.get(id) ?? -Infinity)) return false
  versions.set(id, timestamp)
  return true
}

export function enqueueAutosave(queue, save) {
  const scheduled = queue.current.then(save)
  queue.current = scheduled.catch(() => {})
  return scheduled
}
