import { normServiceName } from "./appointments.js"

// Los precios del catálogo anterior se incorporan con la fecha efectiva confirmada.
const legacyEffectiveDate = "2026-12-10"
const businessDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" })

export function changeServicePrice(config, serviceId, price, changedAt = new Date()) {
  const service = config.services.find(item => item.id === serviceId)
  if (!service || Number(service.price) === price || !Number.isSafeInteger(price) || price < 0) return config

  const effectiveDate = businessDate.format(changedAt)
  const legacyName = uniqueCatalogName(service, config.services)
  return {
    ...config,
    services: config.services.map(item => item === service ? { ...item, price } : item),
    servicePriceChanges: {
      ...config.servicePriceChanges,
      [serviceId]: {
        ...config.servicePriceChanges?.[serviceId],
        [effectiveDate]: { price, legacyName, previousPrice: config.servicePriceChanges?.[serviceId]?.[effectiveDate]?.previousPrice ?? Number(service.price) },
      },
    },
  }
}

function uniqueCatalogName(service, catalog) {
  const name = normServiceName(service.name)
  return name && catalog.filter(item => normServiceName(item.name) === name).length === 1 ? name : null
}

export function getAppointmentPriceChanges(config) {
  const history = config.servicePriceChanges || {}
  const changes = Object.entries(history).flatMap(([id, dates]) =>
    Object.entries(dates).map(([date, change]) => ({ id, date, ...change }))
  )
  const catalog = config.services || []
  for (const service of catalog) {
    if (service.id == null) continue
    const id = String(service.id)
    const firstDate = Object.keys(history[id] || {}).sort()[0]
    if (firstDate && firstDate <= legacyEffectiveDate) continue

    // Si la primera edición es posterior, la tarifa previa cubre el tramo inicial.
    const price = firstDate ? history[id][firstDate].previousPrice : Number(service.price)
    if (!Number.isFinite(price)) continue
    const legacyName = uniqueCatalogName(service, catalog)
    changes.push({ id, date: legacyEffectiveDate, price, legacyName })
  }
  return changes.sort((a, b) => a.date.localeCompare(b.date))
}

export function applyAppointmentPrices(agenda, changes) {
  if (!changes.length) return agenda

  let updatedAgenda = agenda
  for (const [date, day] of Object.entries(agenda)) {
    if (!day || date < changes[0].date) continue

    const pricesById = new Map()
    const idsByName = new Map()
    for (const change of changes) {
      if (change.date > date) break
      pricesById.set(change.id, change.price)
      if (change.legacyName) {
        const ids = idsByName.get(change.legacyName) || new Set()
        ids.add(change.id)
        idsByName.set(change.legacyName, ids)
      }
    }

    let updatedDay = day
    for (const [key, appointment] of Object.entries(day)) {
      if (appointment?.paid || appointment?.isBlocked || appointment?.isNote || appointment?.isUnblockOverride || !Array.isArray(appointment?.services)) continue
      const services = appointment.services.map(service => {
        if (!service) return service
        const legacyIds = service.id == null ? idsByName.get(normServiceName(service.name)) : null
        const id = service.id != null ? String(service.id) : legacyIds?.size === 1 ? legacyIds.values().next().value : null
        const price = pricesById.get(id)
        return price === undefined || price === service.price ? service : { ...service, price }
      })
      if (services.some((service, index) => service !== appointment.services[index])) {
        if (updatedDay === day) updatedDay = { ...day }
        updatedDay[key] = { ...appointment, services }
      }
    }
    if (updatedDay !== day) {
      if (updatedAgenda === agenda) updatedAgenda = { ...agenda }
      updatedAgenda[date] = updatedDay
    }
  }
  return updatedAgenda
}
