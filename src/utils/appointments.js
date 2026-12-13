import { HOURS } from "../constants/data.js"

/** "$1.234" format */
export const fmt = (n) => `$${Math.round(n).toLocaleString("es-AR")}`

/** Composite key: profId + hour */
export const cellKey = (profId, hour) => `${profId}||${hour}`

/** Sum of all service prices in an appointment */
export const apptTotal = (a) => {
  if (a?.isBlocked) return 0
  return Array.isArray(a?.services) ? a.services.reduce((s, sv) => s + (sv?.price || 0), 0) : 0
}

/** Sum of all service durations in an appointment */
export const apptDur = (a) => {
  if (a?.manualDur) return a.manualDur
  return Array.isArray(a?.services) ? a.services.reduce((s, sv) => s + (sv?.duration || 0), 0) : 0
}

/** Actual income received for an appointment (sum of payments minus tip) */
export const apptPaidTotal = (a) => {
  if (!a?.paid) return apptTotal(a)
  if (a.paymentSplits?.length) {
    const sumPaid = a.paymentSplits.reduce((s, r) => s + (parseFloat(r.amount) || 0), 0)
    return Math.max(0, sumPaid - (a.tip || 0))
  }
  return Math.max(0, apptTotal(a) - (a.discount || 0))
}

/** Normaliza nombres de servicios para matching flexible (ignora mayúsculas, tildes y emojis) */
export const normServiceName = (str) => (str || "")
  .toLowerCase()
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/[^\p{L}\p{N}]/gu, "")
  .trim()

/** Busca el servicio correspondiente en la lista activa por ID o por nombre normalizado */
export const findActiveService = (sv, activeServices) => {
  if (!Array.isArray(activeServices) || !sv) return null
  const svIdStr = sv.id != null ? String(sv.id) : null
  const svNorm = normServiceName(sv.name)

  return activeServices.find(s => {
    if (svIdStr != null && s.id != null && String(s.id) === svIdStr) return true
    if (svNorm && s.name && normServiceName(s.name) === svNorm) return true
    return false
  }) || null
}

/** Determina si un servicio está excluido de comisión (no comisionable, ej. café, o marcado sin comisión) */
export const isServiceExcluido = (sv, activeServices = []) => {
  if (!sv) return false
  const liveSvc = findActiveService(sv, activeServices)
  if (Boolean(liveSvc?.excluidoComision || sv?.excluidoComision)) return true
  if (liveSvc?.comisionPct === 0 || sv?.comisionPct === 0) return true
  const normName = normServiceName(sv.name)
  if (normName === "cafe" || normName.startsWith("cafe") || normName.includes("cafeteria")) return true
  return false
}

/** Condiciones de comisión fijadas al cobrar; los pagos antiguos conservan su cálculo anterior. */
export const getCommissionSnapshot = a => a?.paid && a.commissionSnapshot?.version === 1
  && Number.isFinite(a.commissionSnapshot.defaultPct) && Array.isArray(a.commissionSnapshot.services)
  ? a.commissionSnapshot : null

export const commissionServicesFor = (a, activeServices = []) => getCommissionSnapshot(a)?.services || activeServices

const effectiveCommissionPct = (a, globalPct, dateExceptions, apptDate, professionals) => {
  const prof = professionals.find(p => String(p.id) === String(a?.profId))
  const profPct = prof?.comisionPct
  let pct = profPct !== undefined && profPct !== null && profPct !== "" ? Number(profPct) : Number(globalPct)
  if (apptDate && dateExceptions[apptDate] !== undefined) pct = Number(dateExceptions[apptDate])
  return Number.isFinite(pct) ? pct : 0
}

/** Crear una copia de las reglas aplicadas, sin modificar el turno ni el catálogo. */
export const createCommissionSnapshot = (a, globalPct, activeServices = [], dateExceptions = {}, apptDate = null, professionals = []) => {
  const existing = getCommissionSnapshot(a)
  if (existing) return existing
  const defaultPct = effectiveCommissionPct(a, globalPct, dateExceptions, apptDate, professionals)
  return {
    version: 1,
    defaultPct,
    services: (a?.services || []).map(sv => {
      const liveSvc = findActiveService(sv, activeServices)
      const pct = liveSvc?.comisionPct ?? sv.comisionPct ?? defaultPct
      return { id: sv.id, name: sv.name, comisionPct: Number(pct), excluidoComision: isServiceExcluido(sv, activeServices) }
    }),
  }
}

/** Determina si un turno contiene servicios comisionables (o si es turno manual sin servicios registrados) */
export const hasCommissionableServices = (a, activeServices = []) => {
  if (!a || a.isBlocked || a.isNote) return false
  const services = Array.isArray(a.services) ? a.services : []
  if (services.length === 0) return true
  return services.some(sv => !isServiceExcluido(sv, commissionServicesFor(a, activeServices)))
}

/** Total comisionable base for an appointment (excluding services marked as no commission, prorating discounts) */
export const apptComisionableTotal = (a, activeServices = []) => {
  if (a?.isBlocked || a?.isNote) return 0
  const services = Array.isArray(a?.services) ? a.services : []
  const totalSvc = services.reduce((s, sv) => s + (sv?.price || 0), 0)
  const paidTotal = apptPaidTotal(a)

  // Si no hay servicios asignados pero se registró un pago/monto (ej. servicio no registrado acordado en el momento)
  if (totalSvc === 0) {
    return paidTotal > 0 ? Math.round(paidTotal) : 0
  }
  
  const comiSvc = services.filter(sv => !isServiceExcluido(sv, commissionServicesFor(a, activeServices)))
    .reduce((s, sv) => s + (sv?.price || 0), 0)

  const ratio = totalSvc > 0 ? (paidTotal / totalSvc) : 1
  return Math.round(comiSvc * ratio)
}

export const apptComisionTotal = (a, globalComisionPct, activeServices = [], dateExceptions = {}, apptDate = null, professionals = []) => {
  if (a?.isBlocked || a?.isNote) return 0
  const snapshot = getCommissionSnapshot(a)
  if (snapshot) {
    return apptComisionTotal({ ...a, commissionSnapshot: undefined }, snapshot.defaultPct, snapshot.services)
  }
  const services = Array.isArray(a?.services) ? a.services : []
  const totalSvc = services.reduce((s, sv) => s + (sv?.price || 0), 0)

  // Professional specific commission percentage override if defined
  let basePct = globalComisionPct
  if (Array.isArray(professionals) && a?.profId) {
    const prof = professionals.find(p => String(p.id) === String(a.profId))
    if (prof && prof.comisionPct !== undefined && prof.comisionPct !== null && prof.comisionPct !== "") {
      const parsed = parseFloat(prof.comisionPct)
      if (!isNaN(parsed)) {
        basePct = parsed
      }
    }
  }

  // Check if there is a commission exception for this date
  let comisionPctToUse = basePct
  if (apptDate && dateExceptions && typeof dateExceptions === "object" && dateExceptions[apptDate] !== undefined) {
    comisionPctToUse = parseFloat(dateExceptions[apptDate])
  }

  const paidTotal = apptPaidTotal(a)

  // Si no hay servicios asignados o totalSvc es 0, pero hay un monto pagado/cobrado,
  // se comisiona directamente sobre ese monto con el porcentaje correspondiente
  if (totalSvc === 0) {
    if (paidTotal > 0 && typeof comisionPctToUse === "number" && !isNaN(comisionPctToUse)) {
      return paidTotal * (comisionPctToUse / 100)
    }
    return 0
  }

  const ratio = totalSvc > 0 ? (paidTotal / totalSvc) : 1

  return services.reduce((sum, sv) => {
    if (isServiceExcluido(sv, activeServices)) return sum

    const comisionableAmt = sv.price * ratio
    const liveSvc = findActiveService(sv, activeServices)
    const livePct = liveSvc?.comisionPct
    const pct = livePct !== undefined && livePct !== null ? livePct : (sv.comisionPct !== undefined && sv.comisionPct !== null ? sv.comisionPct : comisionPctToUse)
    return sum + (comisionableAmt * (pct / 100))
  }, 0)
}

/**
 * Fuente única de verdad para la duración de un turno en bloques (slots) de 30 minutos.
 * Prioridad:
 * El ajuste al hueco tiene prioridad mientras esté vigente.
 * 1. manualSlots: ajuste manual explícito del usuario (resize, modal o edición).
 * 2. naturalSlots: suma de la duración de los servicios asignados.
 * 3. originalSlots: slots previos si el turno fue truncado por un drag.
 * 4. apptDur(a) / 30 como fallback general.
 */
export const getApptSlots = (a) => {
  if (!a) return 1
  if (a.adjustedSlots > 0) return a.adjustedSlots
  if (a.manualSlots != null && a.manualSlots > 0) {
    return a.manualSlots
  }
  const svcDur = Array.isArray(a.services) && a.services.length > 0
    ? a.services.reduce((s, sv) => s + (sv?.duration || 0), 0)
    : 0
  if (svcDur > 0) {
    return Math.max(1, Math.ceil(svcDur / 30))
  }
  if (a.originalSlots != null && a.originalSlots > 0) {
    return a.originalSlots
  }
  return Math.max(1, Math.ceil(apptDur(a) / 30))
}

/** Calcula cuánto espacio consecutivo puede ocupar un turno en su destino. */
export function getAppointmentPlacement(appointment, startHour, isUnavailable) {
  const start = HOURS.indexOf(startHour)
  if (!appointment || start < 0) return { canDrop: false }

  const requestedSlots = appointment.originalSlots ?? getApptSlots(appointment)
  let availableSlots = 0
  while (availableSlots < requestedSlots) {
    const hour = HOURS[start + availableSlots]
    if (!hour || isUnavailable(hour)) break
    availableSlots++
  }

  const willTruncate = availableSlots < requestedSlots
  return {
    canDrop: availableSlots > 0 && (!appointment.isBlocked || !willTruncate),
    willTruncate,
    availableSlots,
    requestedSlots,
    durationMins: availableSlots * 30,
  }
}

export function applyAppointmentPlacement(appointment, placement) {
  const result = { ...appointment }
  if (placement.willTruncate) {
    result.adjustedSlots = placement.availableSlots
    result.originalSlots = placement.requestedSlots
    result.isTruncatedInSlot = true
  } else {
    delete result.adjustedSlots
    delete result.originalSlots
    delete result.isTruncatedInSlot
  }
  return result
}

/** Prepara una copia sin servicios ni duración heredada del turno original. */
export function appointmentWithoutServices(appointment) {
  const copy = { ...appointment, services: [] }
  delete copy.adjustedSlots
  delete copy.manualSlots
  delete copy.manualDur
  delete copy.originalSlots
  delete copy.isTruncatedInSlot
  return copy
}

export const SCHEDULE_DAYS = ["Do", "Lu", "Ma", "Mi", "Ju", "Vi", "Sá"]

export const WORK_DAYS_META = [
  { id: "Lu", label: "Lunes", short: "Lun" },
  { id: "Ma", label: "Martes", short: "Mar" },
  { id: "Mi", label: "Miércoles", short: "Mié" },
  { id: "Ju", label: "Jueves", short: "Jue" },
  { id: "Vi", label: "Viernes", short: "Vie" },
  { id: "Sá", label: "Sábado", short: "Sáb" },
]

/**
 * Determina si un objeto de día tiene al menos un turno real (excluye bloqueos de horario, notas y metadatos).
 */
export const hasRealAppointments = (dayObj) => {
  if (!dayObj || typeof dayObj !== "object") return false
  return Object.values(dayObj).some(
    a => a && typeof a === "object" && !a.isBlocked && !a.isNote && !a.isUnblockOverride && Boolean(a.client)
  )
}

/**
 * Obtiene la configuración de horario de una profesional para una fecha dada ("YYYY-MM-DD").
 */
export const getProfDaySchedule = (prof, dateStr) => {
  if (!prof?.schedule) return null
  const d = dateStr ? new Date(dateStr + "T12:00:00") : new Date()
  const dayName = SCHEDULE_DAYS[d.getDay()]
  return prof.schedule[dayName] || null
}

/**
 * Determina si una hora ("HH:MM") está fuera del horario laboral de la profesional en la fecha dada.
 */
export const isHourOutsideSchedule = (prof, hour, dateStr, dayAppointments = null) => {
  if (!prof?.schedule) return false
  if (dayAppointments && dayAppointments[`unblock||${prof.id}||${hour}`]) return false
  const daySchedule = getProfDaySchedule(prof, dateStr)
  if (!daySchedule) return false
  if (daySchedule.active === false) return true
  const from = daySchedule.from || "09:00"
  const to = daySchedule.to || "20:00"
  if (hour < from || hour >= to) return true
  if (daySchedule.breakActive && daySchedule.breakFrom && daySchedule.breakTo) {
    if (hour >= daySchedule.breakFrom && hour < daySchedule.breakTo) return true
  }
  return false
}

/**
 * Determina si una hora fuera de horario debe mostrarse bloqueada en la grilla.
 */
export const isHourScheduleBlocked = (prof, hour, dateStr, dayAppointments = null) => {
  if (!prof?.schedule) return false
  if (prof.blockNonWorking === false) return false
  const daySchedule = getProfDaySchedule(prof, dateStr)
  if (!daySchedule || daySchedule.blockNonWorking === false) return false
  return isHourOutsideSchedule(prof, hour, dateStr, dayAppointments)
}

/**
 * Comprueba si un horario/slot específico está ocupado por otro turno o bloqueo en ese día.
 */
export const isSlotOccupied = (dayAppointments = {}, profId, hour, ignoreKey = null, prof = null, dateStr = null) => {
  if (prof && isHourScheduleBlocked(prof, hour, dateStr, dayAppointments)) {
    const directAppt = dayAppointments?.[cellKey(profId, hour)]
    if (!directAppt) return true
  }
  if (!dayAppointments) return false
  const directKey = cellKey(profId, hour)
  if (dayAppointments[directKey] && directKey !== ignoreKey) return true

  for (const [k, a] of Object.entries(dayAppointments)) {
    if (k === ignoreKey || !a || typeof a !== "object" || a.isUnblockOverride) continue
    const [pid, h] = k.split("||")
    if (String(pid) !== String(profId)) continue

    const startIdx = HOURS.indexOf(h)
    if (startIdx < 0) continue
    const requestedSlots = getApptSlots(a)

    let actualSlots = requestedSlots
    for (let s = 1; s < requestedSlots; s++) {
      const checkHour = HOURS[startIdx + s]
      if (!checkHour) { actualSlots = s; break }
      const checkKey = cellKey(profId, checkHour)
      if (dayAppointments[checkKey]) {
        actualSlots = s
        break
      }
    }

    const targetIdx = HOURS.indexOf(hour)
    if (targetIdx > startIdx && targetIdx < startIdx + actualSlots) {
      return true
    }
  }
  return false
}

/**
 * Comprueba si un rango de horarios (a partir de startHour) está completamente libre para la duración en slots requerida.
 */
export const checkSlotAvailability = (dayAppointments = {}, profId, startHour, neededSlots = 1, ignoreKey = null, prof = null, dateStr = null) => {
  const startIdx = HOURS.indexOf(startHour)
  if (startIdx < 0) return { available: false, reason: "Horario inválido" }
  if (startIdx + neededSlots > HOURS.length) return { available: false, reason: "Excede horario de cierre" }

  for (let s = 0; s < neededSlots; s++) {
    const checkHour = HOURS[startIdx + s]
    if (prof && isHourOutsideSchedule(prof, checkHour, dateStr, dayAppointments) && !dayAppointments?.[cellKey(profId, checkHour)]) {
      const daySched = getProfDaySchedule(prof, dateStr)
      const label = daySched?.active === false ? "No trabaja este día" : "Fuera de horario"
      return { available: false, reason: label, conflictHour: checkHour }
    }
    if (isSlotOccupied(dayAppointments, profId, checkHour, ignoreKey)) {
      const occupyingAppt = dayAppointments[cellKey(profId, checkHour)]
      const label = occupyingAppt?.isBlocked ? "Horario bloqueado" : (occupyingAppt?.client ? `Ocupado (${occupyingAppt.client})` : "Ocupado")
      return { available: false, reason: label, conflictHour: checkHour }
    }
  }

  return { available: true }
}

/**
 * Obtiene la lista completa de horarios del día con su estado de disponibilidad para la duración requerida.
 */
export const getAvailableHoursForDay = (dayAppointments = {}, profId, neededSlots = 1, ignoreKey = null, prof = null, dateStr = null) => {
  return HOURS.map(hour => {
    const check = checkSlotAvailability(dayAppointments, profId, hour, neededSlots, ignoreKey, prof, dateStr)
    return {
      hour,
      available: check.available,
      reason: check.reason || null,
      conflictHour: check.conflictHour || null
    }
  })
}

