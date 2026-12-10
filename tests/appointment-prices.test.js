import test from "node:test"
import assert from "node:assert/strict"
import { apptPaidTotal, apptTotal } from "../src/utils/appointments.js"
import { applyAppointmentPrices, changeServicePrice, getAppointmentPriceChanges } from "../src/utils/appointmentPrices.js"

const manicure = { id: 1, name: "Manicura", price: 1000, duration: 30 }
const pedicure = { id: 2, name: "Pedicura", price: 2000, duration: 60 }
const config = { services: [manicure, pedicure] }
const change = new Date("2026-12-11T02:59:59Z")
const nextChange = new Date("2026-12-11T03:00:00Z")

test("incluye todo el día del cambio en Buenos Aires y conserva el importe de fechas anteriores", () => {
  const appointment = { client: "Ana", hour: "09:00", services: [manicure, pedicure, manicure] }
  const day = { first: appointment }
  const agenda = { "2026-12-09": day, "2026-12-10": day, "2027-01-02": day }
  const updated = changeServicePrice(config, 1, 1500, change)
  const repriced = applyAppointmentPrices(agenda, getAppointmentPriceChanges(updated))

  assert.equal(updated.services[0].price, 1500)
  assert.strictEqual(repriced["2026-12-09"], day)
  for (const date of ["2026-12-10", "2027-01-02"]) {
    const result = repriced[date].first
    assert.equal(apptTotal(result), 5000)
    assert.strictEqual(result.services[1], pedicure)
    assert.equal(result.services[0].duration, 30)
  }
  assert.equal(apptTotal(appointment), 4000)
})

test("conserva cobros liquidados, montos manuales, anticipos y descuentos", () => {
  const paymentSplits = [{ methodId: "efectivo", amount: 300 }]
  const pending = { services: [manicure], paid: false, paymentSplits, discount: 150 }
  const settled = { ...pending, paid: true, tip: 100 }
  const manual = { services: [], paymentSplits, paid: true }
  const note = { services: [manicure], isNote: true }
  const day = { pending, settled, manual, note }
  const priceChanges = getAppointmentPriceChanges(changeServicePrice(config, 1, 1500, change))
  const result = applyAppointmentPrices({ "2026-12-10": day }, priceChanges)["2026-12-10"]

  assert.equal(apptTotal(result.pending), 1500)
  assert.strictEqual(result.pending.paymentSplits, paymentSplits)
  assert.equal(result.pending.discount, 150)
  assert.strictEqual(result.settled, settled)
  assert.strictEqual(result.manual, manual)
  assert.strictEqual(result.note, note)
  assert.equal(apptPaidTotal(result.settled), 200)
  assert.equal(apptPaidTotal(result.manual), 300)
})

test("mantiene la tarifa de cada fecha y encuentra servicios antiguos por nombre inequívoco", () => {
  const oldManicure = { name: "💅 MANÍCURA", price: 800 }
  const unknown = { id: 99, name: "Manicura", price: 600 }
  const day = { first: { services: [oldManicure, unknown, { ...manicure, id: "1" }] } }
  const first = changeServicePrice(config, 1, 1500, change)
  const sameDay = changeServicePrice(first, 1, 1600, change)
  const later = changeServicePrice(sameDay, 1, 0, nextChange)
  const result = applyAppointmentPrices({ "2026-12-10": day, "2026-12-11": day }, getAppointmentPriceChanges(later))

  assert.deepEqual(result["2026-12-10"].first.services.map(service => service.price), [1600, 600, 1600])
  assert.deepEqual(result["2026-12-11"].first.services.map(service => service.price), [0, 600, 0])
  assert.strictEqual(changeServicePrice(later, 1, 0, nextChange), later)
  const duplicate = changeServicePrice({ services: [manicure, { ...manicure, id: 3 }] }, 1, 2500, change)
  assert.strictEqual(applyAppointmentPrices({ "2026-12-10": { legacy: { services: [oldManicure] } } }, getAppointmentPriceChanges(duplicate))["2026-12-10"].legacy.services[0], oldManicure)
})

test("lee $43.000 del catálogo anterior sin historial y actualiza una reserva previa de $38.000", () => {
  const service = { id: 25, name: "Pedicuría", price: 43000 }
  const other = { id: 26, name: "Manicura", price: 21000 }
  const oldConfig = JSON.parse(JSON.stringify({ services: [service, other] }))
  const pending = { client: "Ana", services: [{ ...service, price: 38000 }] }
  const paid = { ...pending, paid: true, paymentSplits: [{ amount: 38000 }] }
  const combined = { ...pending, services: [...pending.services, { ...other, price: 19000 }] }
  const day = { pending, paid, combined }
  const agenda = { "2026-12-09": day, "2026-12-10": day, "2026-12-11": day }

  const result = applyAppointmentPrices(agenda, getAppointmentPriceChanges(oldConfig))
  assert.equal(apptTotal(result["2026-12-09"].pending), 38000)
  assert.equal(apptTotal(result["2026-12-10"].pending), 43000)
  assert.equal(apptTotal(result["2026-12-11"].pending), 43000)
  assert.strictEqual(result["2026-12-11"].paid, paid)
  assert.equal(apptTotal(result["2026-12-09"].combined), 57000)
  assert.equal(apptTotal(result["2026-12-11"].combined), 64000)

  const updated = changeServicePrice(oldConfig, 25, 45000, nextChange)
  const reloaded = JSON.parse(JSON.stringify(updated))
  const after = applyAppointmentPrices(agenda, getAppointmentPriceChanges(reloaded))
  assert.equal(apptTotal(after["2026-12-10"].pending), 43000)
  assert.equal(apptTotal(after["2026-12-11"].pending), 45000)
})
