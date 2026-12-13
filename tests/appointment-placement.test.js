import test from "node:test"
import assert from "node:assert/strict"
import { applyAppointmentPlacement, apptDur, apptTotal, getApptSlots, getAppointmentPlacement } from "../src/utils/appointments.js"

test("permite mover Pedicuría de una hora a media hora y restaura el espacio cuando vuelve a caber", () => {
  const pedicure = { services: [{ name: "Pedicuría", duration: 60, price: 43000 }] }
  const placement = getAppointmentPlacement(pedicure, "10:00", hour => hour === "10:30")
  assert.deepEqual(placement, { canDrop: true, availableSlots: 1, requestedSlots: 2, willTruncate: true, durationMins: 30 })
  const adjusted = JSON.parse(JSON.stringify(applyAppointmentPlacement(pedicure, placement)))
  assert.equal(getApptSlots(adjusted), 1)
  assert.equal(apptDur(adjusted), 60)
  assert.equal(apptTotal(adjusted), 43000)
  assert.deepEqual(applyAppointmentPlacement(adjusted, getAppointmentPlacement(adjusted, "11:00", () => false)), pedicure)
})

test("rechaza un destino ocupado y conserva la duración manual al liberar el ajuste", () => {
  const appointment = { services: [{ duration: 90 }], manualSlots: 2, manualDur: 60 }
  assert.equal(getAppointmentPlacement(appointment, "10:00", () => true).canDrop, false)
  const adjusted = applyAppointmentPlacement(appointment, getAppointmentPlacement(appointment, "10:00", hour => hour === "10:30"))
  assert.equal(getApptSlots(adjusted), 1)
  assert.deepEqual(applyAppointmentPlacement(adjusted, getAppointmentPlacement(adjusted, "11:00", () => false)), appointment)
})
