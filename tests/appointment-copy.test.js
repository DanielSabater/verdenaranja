import test from "node:test"
import assert from "node:assert/strict"
import { appointmentWithoutServices, getApptSlots } from "../src/utils/appointments.js"

test("copiar sin servicios conserva la clienta y deja un solo bloque disponible", () => {
  const services = [{ id: 1, price: 43000, duration: 60 }]
  const original = {
    client: "Clienta de prueba",
    clientPhone: "1140000000",
    notes: "Observación",
    services,
    manualSlots: 3,
    manualDur: 90,
    originalSlots: 4,
    isTruncatedInSlot: true,
  }

  const copy = appointmentWithoutServices(original)
  assert.deepEqual(copy, {
    client: original.client,
    clientPhone: original.clientPhone,
    notes: original.notes,
    services: [],
  })
  assert.equal(getApptSlots(copy), 1)
  assert.equal(getApptSlots(original), 3)
  assert.strictEqual(original.services, services)
})
