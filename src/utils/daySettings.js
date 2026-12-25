import { HOURS } from "../constants/data.js"
import { getApptSlots, getCommissionSnapshot, apptComisionTotal } from "./appointments.js"

export const minutesOf = hour => {
  const [h, m] = hour.split(":").map(Number)
  return h * 60 + m
}
const clock = minutes => [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, "0")).join(":")
export const closingTime = hours => clock(minutesOf(hours.at(-1)) + 30)
const opening = minutesOf(HOURS[0])
export const maxBefore = opening / 30
export const maxAfter = (1440 - minutesOf(closingTime(HOURS))) / 30

export function hoursForDay({ before = 0, after = 0 } = {}) {
  if (!before && !after) return HOURS
  return Array.from({ length: HOURS.length + before + after }, (_, i) => clock(opening + (i - before) * 30))
}

export function hasDaySettings(config, date) {
  return Boolean(config.dayHours?.[date] || config.dateExceptions?.[date] != null ||
    config.professionals?.some(p => p.commissionByDate?.[date] != null))
}

function withDate(values, date, value) {
  const next = { ...values }
  if (value == null || value === "") delete next[date]
  else next[date] = value
  return next
}

export function applyDaySettings(config, date, { before, after, all, individual }) {
  const professionals = config.professionals.map(p => {
    if (!Object.hasOwn(individual, p.id)) return p
    const pct = individual[p.id]
    if ((p.commissionByDate?.[date] ?? "") === pct) return p
    return { ...p, commissionByDate: withDate(p.commissionByDate, date, pct) }
  })
  return {
    ...config, professionals,
    dayHours: withDate(config.dayHours, date, before || after ? { before, after } : null),
    dateExceptions: withDate(config.dateExceptions, date, all),
  }
}

export function dayConflict(config, next, date, appointments) {
  const previous = hoursForDay(config.dayHours?.[date])
  const hours = hoursForDay(next.dayHours?.[date])
  const removed = new Set(previous.filter(hour => !hours.includes(hour)))
  for (const [key, appt] of Object.entries(appointments)) {
    if (!appt || typeof appt !== "object" || appt.isUnblockOverride) continue
    const [id, hour] = key.split("||")
    const start = previous.indexOf(hour)
    if (start < 0) continue
    for (let i = start; i < start + getApptSlots(appt) && i < previous.length; i++) {
      if (i > start && appointments[id + "||" + previous[i]]) break
      if (removed.has(previous[i])) return `Hay un turno, anotación o bloqueo que ocupa las ${previous[i]}. Movelo antes de quitar esa fila.`
    }
    // Los cobros antiguos sin reglas guardadas no deben cambiar al editar el día.
    if (appt.paid && !getCommissionSnapshot(appt)) {
      const amount = c => apptComisionTotal(appt, c.comisionPct, c.services, c.dateExceptions, date, c.professionals)
      if (amount(config) !== amount(next)) return "El cambio modificaría un cobro antiguo sin comisión guardada. Conservá su porcentaje."
    }
  }
  return ""
}
