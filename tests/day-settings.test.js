import test from "node:test"
import assert from "node:assert/strict"
import { applyDaySettings, dayConflict, hoursForDay, closingTime, hasDaySettings } from "../src/utils/daySettings.js"
import { apptComisionTotal, createCommissionSnapshot, getAvailableHoursForDay } from "../src/utils/appointments.js"

const date = "2026-12-21"
const base = { comisionPct: 40, professionals: [{id: "a", comisionPct: 45}, {id: "b"}], services: [], dateExceptions: {"2026-12-22": 47} }
const special = applyDaySettings(base, date, { before: 1, after: 1, all: 55, individual: { a: 0 } })
const turn = { profId: "a", services: [{ name: "Manos", price: 1000 }] }
const args = (c, d = date) => [c.comisionPct, c.services, c.dateExceptions, d, c.professionals]

test("La excepción individual admite cero y se limita al día elegido", () => {
  assert.equal(apptComisionTotal(turn, ...args(special)), 0)
  assert.equal(apptComisionTotal({...turn, profId:"b"}, ...args(special)), 550)
  assert.equal(apptComisionTotal(turn, ...args(special, "2026-12-22")), 470)
  assert.equal(apptComisionTotal(turn, ...args(base)), 450)
  const reset = applyDaySettings(special, date, {before:0, after:0, all:"", individual:{a:""}})
  assert.equal(hasDaySettings(reset, date), false)
  assert.equal(apptComisionTotal(turn, ...args(reset)), 450)
})

test("Comisiones por servicio, exclusiones y cobros previos se mantienen", () => {
  const mixed = {...turn, services:[...turn.services, {name:"Pies", price:1000, comisionPct:30}, {name:"Extra",price:1000,excluidoComision:true}]}
  assert.equal(apptComisionTotal(mixed, ...args(special)), 300)
  const paid = {...turn, paid:true, commissionSnapshot:createCommissionSnapshot(turn, ...args(base))}
  assert.equal(apptComisionTotal(paid, ...args(special)), 450)
  assert.equal(dayConflict(base,special,date,{"a||09:00":paid}), "")
  assert.match(dayConflict(base,special,date,{"a||09:00":{...turn,paid:true}}), /cobro antiguo/)
})

test("La disponibilidad contempla las dos extensiones y el fin del turno", () => {
  const hours = hoursForDay(special.dayHours[date])
  assert.equal(hours[0],"08:30")
  assert.equal(closingTime(hours),"20:30")
  const options = getAvailableHoursForDay({"a||08:30":{manualSlots:2}}, "a", 2, null, null, date, hours)
  assert.equal(options[1].available,false)
  assert.equal(options.at(-2).available,true)
  assert.equal(options.at(-1).available,false)
})

test("Quitar filas protege anotaciones, bloqueos y turnos que cruzan el cierre", () => {
  for (const entry of [{isNote:true},{isBlocked:true},turn]) {
    assert.match(dayConflict(special,base,date,{"a||08:30":entry}), /08:30/)
  }
  assert.match(dayConflict(special,base,date,{"a||19:30":{...turn,manualSlots:2}}), /20:00/)
  assert.equal(dayConflict(special,base,date,{"a||19:30":turn}), "")
})
