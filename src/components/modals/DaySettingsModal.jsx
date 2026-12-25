import { useState } from "react"
import { Overlay } from "../ui/index.jsx"
import { fmtDate } from "../../utils/dates.js"
import { applyDaySettings, closingTime, dayConflict, hoursForDay, maxAfter, maxBefore } from "../../utils/daySettings.js"
import "./DaySettingsModal.css"

function TimeControl({ label, time, value, limit, onChange }) {
  return <div className="day-time">
    <strong>{label}</strong>
    <div>
      <button type="button" aria-label={`Quitar media hora de ${label}`} disabled={!value} onClick={() => onChange(value - 1)}>−</button>
      <output>{time}</output>
      <button type="button" aria-label={`Agregar media hora de ${label}`} disabled={value >= limit} onClick={() => onChange(value + 1)}>+</button>
    </div>
  </div>
}

function Percentage({ name, value, fallback, onChange }) {
  return <label className="day-rate">
    <span>{name}</span>
    <span className="day-number">
      <input type="number" inputMode="decimal" aria-label={`Comisión de ${name}`} min="0" max="100" step="0.01"
        value={value} placeholder={fallback} onChange={event => onChange(event.target.value)} />
      <span aria-hidden="true">%</span>
    </span>
  </label>
}

const asNumber = value => value === "" ? "" : Number(value)

export function DaySettingsModal({ date, config, setConfig, appointments, onClose }) {
  const team = config.professionals.filter(p => !p.deletedAt || date < p.deletedAt)
  const [before, setBefore] = useState(config.dayHours?.[date]?.before ?? 0)
  const [after, setAfter] = useState(config.dayHours?.[date]?.after ?? 0)
  const [all, setAll] = useState(config.dateExceptions?.[date] ?? "")
  const [rates, setRates] = useState(() => Object.fromEntries(team.map(p => [p.id, p.commissionByDate?.[date] ?? ""])))
  const changed = Object.values(rates).filter(v => v !== "").length
  const [expanded, setExpanded] = useState(changed > 0)
  const hours = hoursForDay({ before, after })
  const settings = {
    before, after, all: asNumber(all),
    individual: Object.fromEntries(Object.entries(rates).map(([id, value]) => [id, asNumber(value)]))
  }
  const conflict = dayConflict(config, applyDaySettings(config, date, settings), date, appointments)
  const invalid = [all, ...Object.values(rates)].some(v => v !== "" && (!Number.isFinite(Number(v)) || v < 0 || v > 100))
  const error = invalid ? "Usá un porcentaje entre 0 y 100." : conflict
  const save = event => {
    event.preventDefault()
    if (error) return
    setConfig(previous => applyDaySettings(previous, date, settings))
    onClose()
  }
  const reset = () => {
    setBefore(0)
    setAfter(0)
    setAll("")
    setRates(Object.fromEntries(team.map(p => [p.id, ""])))
  }

  return <Overlay onClose={onClose}>
    <form className="day-settings" role="dialog" aria-modal="true" aria-labelledby="day-title" onSubmit={save}>
      <header>
        <div>
          <span>Configuración del día</span>
          <h2 id="day-title">{fmtDate(date)} · {date.slice(0, 4)}</h2>
        </div>
        <button type="button" aria-label="Cerrar configuración del día" onClick={onClose}>×</button>
      </header>
      <div className="day-body">
        <h3>Horario de atención</h3>
        <div className="day-hours">
          <TimeControl label="Apertura" time={hours[0]} value={before} limit={maxBefore} onChange={setBefore} />
          <TimeControl label="Cierre" time={closingTime(hours)} value={after} limit={maxAfter} onChange={setAfter} />
        </div>
        <p>Cada + agrega 30 minutos. Se respetan los horarios y bloqueos de cada profesional.</p>
        <h3>Comisión del día</h3>
        <div className="day-rates">
          <Percentage name="Todas" value={all} fallback={config.comisionPct} onChange={setAll} />
          <button type="button" className="day-expand" aria-expanded={expanded} aria-controls="day-team" onClick={() => setExpanded(!expanded)}>
            <span>Por profesional{changed > 0 && ` · ${changed}`}</span>
            <span aria-hidden="true">{expanded ? "−" : "+"}</span>
          </button>
          <div id="day-team" hidden={!expanded}>
            {team.map(p => <Percentage key={p.id} name={p.name} value={rates[p.id] ?? ""}
              fallback={all !== "" ? all : p.comisionPct === "" ? config.comisionPct : p.comisionPct ?? config.comisionPct}
              onChange={value => setRates(prev => ({ ...prev, [p.id]: value }))} />)}
          </div>
        </div>
        <p>El porcentaje individual tiene prioridad. Dejá los campos vacíos para usar los valores habituales. Se mantienen los cobros, las exclusiones y las comisiones propias de cada servicio.</p>
        <button type="button" className="day-reset" onClick={reset}>Restablecer valores habituales</button>
      </div>
      <footer>
        {error && <p role="alert">{error}</p>}
        <button type="button" onClick={onClose}>Cancelar</button>
        <button type="submit" disabled={Boolean(error)}>Guardar cambios</button>
      </footer>
    </form>
  </Overlay>
}
