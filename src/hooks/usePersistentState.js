import { useState, useEffect, useMemo, useRef } from "react"
import { createClient } from "@supabase/supabase-js"
import { CONFIG_DEFAULT } from "../constants/data.js"
import { applyAppointmentPrices, changeServicePrice, getAppointmentPriceChanges } from "../utils/appointmentPrices.js"
import { applyAppointmentPlacement, appointmentWithoutServices, cellKey } from "../utils/appointments.js"
import { acceptAgendaVersion, enqueueAutosave } from "../utils/agendaSync.js"

const SUPABASE_URL  = import.meta.env?.VITE_SUPABASE_URL || ""
const SUPABASE_ANON = import.meta.env?.VITE_SUPABASE_ANON_KEY || ""
const TABLE         = "perlaverde_data"

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON)

// ── localStorage helpers ──────────────────────────────────────────────────────
const LS_KEYS = {
  config:    "pv:config",
  clientes:  "pv:clientes",
  gastos:    "pv:gastos",
  sueldos:   "pv:sueldos",
  todoTasks:   "pv:todo_tasks",
  todoHistory: "pv:todo_history",
}

function lsRead(key) {
  try {
    const v = localStorage.getItem(`pv:${key}`)
    return v ? JSON.parse(v) : null
  } catch { return null }
}

function lsWrite(key, data) {
  try { localStorage.setItem(`pv:${key}`, JSON.stringify(data)) } catch {}
}

export function mergeDayAppointments(localDay = {}, remoteDay = {}, dateKey = null, deletedCellsMap = null) {
  const merged = { ...remoteDay }

  // 1. Descartar celdas que fueron eliminadas o trasladadas localmente hace menos de 45 segundos
  if (dateKey && deletedCellsMap) {
    const now = Date.now()
    Object.keys(remoteDay || {}).forEach(cellKey => {
      const fullKey = `${dateKey}:${cellKey}`
      const delTime = deletedCellsMap.get(fullKey)
      if (delTime && (now - delTime) < 45000) {
        delete merged[cellKey]
      }
    })
  }

  // 2. Si un turno con ID explícito se trasladó a otra celda en localDay,
  // eliminar la celda vieja en remoteDay para evitar que resucite duplicado
  const localIds = new Map()
  Object.entries(localDay || {}).forEach(([locKey, locAppt]) => {
    if (locAppt?.id) {
      localIds.set(String(locAppt.id), locKey)
    }
  })

  if (localIds.size > 0) {
    Object.entries(remoteDay || {}).forEach(([remKey, remAppt]) => {
      if (remAppt?.id && localIds.has(String(remAppt.id))) {
        const locKey = localIds.get(String(remAppt.id))
        if (remKey !== locKey) {
          delete merged[remKey]
        }
      }
    })
  }

  // 3. Fusionar turnos locales
  Object.entries(localDay || {}).forEach(([key, localAppt]) => {
    if (!localAppt) return
    const remoteAppt = merged[key]

    if (!remoteAppt) {
      // Turno creado localmente mientras no había conexión: se conserva
      merged[key] = localAppt
      return
    }

    const localClient = (localAppt.client || "").trim().toLowerCase()
    const remoteClient = (remoteAppt.client || "").trim().toLowerCase()
    const isSameClient = localClient && remoteClient && localClient === remoteClient

    if (isSameClient || !remoteClient || !localClient) {
      // Mismo cliente o turno editado: si el local está pago y el remoto no, gana el cobro local
      if (localAppt.paid && !remoteAppt.paid) {
        merged[key] = { ...remoteAppt, ...localAppt, paid: true }
      } else if (!localAppt.paid && remoteAppt.paid) {
        merged[key] = { ...localAppt, ...remoteAppt, paid: true }
      } else {
        merged[key] = { ...remoteAppt, ...localAppt }
      }
    } else {
      // Superposición horaria: clientes distintos asignados en la misma celda
      if (localAppt.paid && !remoteAppt.paid) {
        const note = ` [⚠️ Superposición al reconectar: También agendado para ${remoteAppt.client || "Cliente"} (${(remoteAppt.services || []).map(s => s.name).join(", ")})]`
        merged[key] = {
          ...localAppt,
          notes: (localAppt.notes || "") + note
        }
      } else if (!localAppt.paid && remoteAppt.paid) {
        const note = ` [⚠️ Superposición al reconectar: También agendado en local para ${localAppt.client || "Cliente"} (${(localAppt.services || []).map(s => s.name).join(", ")})]`
        merged[key] = {
          ...remoteAppt,
          notes: (remoteAppt.notes || "") + note
        }
      } else {
        const note = ` [⚠️ Superposición al reconectar: También agendado desde otro dispositivo para ${remoteAppt.client || "Cliente"} a las ${remoteAppt.hour || ""}]`
        merged[key] = {
          ...localAppt,
          notes: (localAppt.notes || "") + note
        }
      }
    }
  })

  return merged
}

export function usePersistentState(currentDate) {
  const [loaded,     setLoaded]     = useState(false)
  const [saveStatus, setSaveStatus] = useState("idle")
  const [connStatus, setConnStatus] = useState("connecting") // online, offline, connecting
  
  const [allData,    setAllData]    = useState(() => {
    const initial = {}
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && key.startsWith("pv:20")) {
          const date = key.replace("pv:", "")
          const val = localStorage.getItem(key)
          if (val) initial[date] = JSON.parse(val)
        }
      }
    } catch (e) {
      console.warn("Failed to pre-populate allData from localStorage:", e)
    }
    return initial
  })
  const [allArqueos, setAllArqueos] = useState(() => {
    const initial = {}
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i)
        if (key && key.startsWith("vn_arqueo_")) {
          const date = key.replace("vn_arqueo_", "")
          const val = localStorage.getItem(key)
          if (val) {
            initial[date] = JSON.parse(val)
          }
        }
      }
    } catch (e) {
      console.warn("Failed to pre-populate arqueos from localStorage:", e)
    }
    return initial
  })
  const [config,     setConfig]     = useState(() => lsRead("config") || CONFIG_DEFAULT)
  const priceChanges = useMemo(() => getAppointmentPriceChanges(config), [config])
  const pricedAgenda = useMemo(() => applyAppointmentPrices(allData, priceChanges), [allData, priceChanges])
  const [clientes,   setClientes]   = useState(() => lsRead("clientes") || [])
  const [gastos,     setGastos]     = useState(() => lsRead("gastos") || [])
  const [sueldos,    setSueldos]    = useState(() => lsRead("sueldos") || {})
  const [stock, setStock] = useState(() => lsRead("stock") || [])
  const [todoTasks,  setTodoTasks]  = useState(() => lsRead("todo_tasks") || [])
  const [todoHistory, setTodoHistory] = useState(() => lsRead("todo_history") || [])

  const [remoteEdits, setRemoteEdits] = useState({}) 
  const sessionId   = useRef(Math.random().toString(36).substring(7))
  const channelRef  = useRef(null)
  
  const lastSaved   = useRef({})
  const agendaVersions = useRef(new Map())
  const saveQueue = useRef(Promise.resolve())
  const dirtyKeys   = useRef(new Set())
  const deletedCellsRef = useRef(new Map())
  const lastFetchTime = useRef(0)
  const fetchedDates = useRef(new Set())

  // Referencia al estado más reciente para validar dirtyKeys tras peticiones asíncronas
  const latestStateRef = useRef({})
  latestStateRef.current = { allData, allArqueos, config, clientes, gastos, sueldos, stock, todoTasks, todoHistory }

  // ── 1. Initial Load & Realtime Subscription ────────────────────────────────
  useEffect(() => {
    const loadStatic = async () => {
      try {
        const { data, error } = await supabase.from(TABLE).select("id, data, updated_at")
        if (error || !data) {
          console.error("Failed to load initial data from Supabase, retrying in 5s...", error)
          setTimeout(loadStatic, 5000)
          return
        }
        
        const updates = {}
        const arqueoUpdates = {}
        const legacy = data.find(r => r.id === "allData")?.data || {}
        
        data.forEach(row => {
          const isDay = row.id.startsWith("day:")
          if (isDay && !acceptAgendaVersion(agendaVersions.current, row.id, row.updated_at)) return
          const str = JSON.stringify(row.data)
          if (!isDay || !dirtyKeys.current.has(row.id)) lastSaved.current[row.id] = str
          
          // Solo actualizamos el estado si no tiene modificaciones locales sin guardar
          if (!dirtyKeys.current.has(row.id)) {
            if (row.id === "config")   setConfig(row.data)
            if (row.id === "clientes") setClientes(row.data)
            if (row.id === "gastos")   setGastos(row.data)
            if (row.id === "sueldos")  setSueldos(row.data)
            if (row.id === "stock") setStock(row.data)
            if (row.id === "todo_tasks") setTodoTasks(row.data)
            if (row.id === "todo_history") setTodoHistory(row.data)
          }
          if (row.id.startsWith("day:")) {
            const dateKey = row.id.replace("day:", "")
            updates[dateKey] = row.data
            fetchedDates.current.add(dateKey)
          }
          if (row.id.startsWith("arqueo:")) {
            const dateKey = row.id.replace("arqueo:", "")
            arqueoUpdates[dateKey] = row.data
            fetchedDates.current.add(dateKey)
          }
        })

        // Detect local-only arqueos to sync
        try {
          for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i)
            if (key && key.startsWith("vn_arqueo_")) {
              const dateKey = key.replace("vn_arqueo_", "")
              const id = `arqueo:${dateKey}`
              if (!arqueoUpdates[dateKey]) {
                console.log(`[usePersistentState] Arqueo local detectado para ${dateKey} no existente en Supabase, marcando para subir.`)
                dirtyKeys.current.add(id)
              }
            }
          }
        } catch (e) {
          console.warn("Error detecting local-only arqueos:", e)
        }

        setAllData(prev => {
          // Fusionamos prev y updates respetando dirtyKeys
          const next = { ...legacy, ...prev }
          Object.keys(updates).forEach(dateKey => {
            const id = `day:${dateKey}`
            if (dirtyKeys.current.has(id)) {
              // Fusión inteligente: combinamos turnos remotos con los cobros/cambios locales sin pisar
              next[dateKey] = mergeDayAppointments(prev[dateKey] || {}, updates[dateKey] || {}, dateKey, deletedCellsRef.current)
            } else {
              next[dateKey] = updates[dateKey]
            }
          })
          return next
        })

        setAllArqueos(prev => {
          const next = { ...prev }
          Object.keys(arqueoUpdates).forEach(dateKey => {
            const id = `arqueo:${dateKey}`
            if (!dirtyKeys.current.has(id)) {
              next[dateKey] = arqueoUpdates[dateKey]
            }
          })
          return next
        })
        
        lastFetchTime.current = Date.now()
        setLoaded(true)
      } catch (err) {
        console.error("Unexpected error in loadStatic, retrying in 5s...", err)
        setTimeout(loadStatic, 5000)
      }
    }

    loadStatic()

    const channel = supabase.channel("perlaverde_realtime", {
      config: { broadcast: { ack: true } }
    })
    
    channel
      .on("postgres_changes", { event: "*", schema: "public", table: TABLE }, payload => {
        const row = payload.new || payload.old
        if (!row?.id) return
        if (row.id.startsWith("day:") && !acceptAgendaVersion(agendaVersions.current, row.id, row.updated_at)) return
        
        // Si tenemos cambios locales pendientes para un día, fusionamos el cambio entrante en lugar de ignorarlo o pisarlo
        if (dirtyKeys.current.has(row.id)) {
          if (row.id.startsWith("day:")) {
            const dateKey = row.id.replace("day:", "")
            setAllData(prev => ({
              ...prev,
              [dateKey]: mergeDayAppointments(prev[dateKey] || {}, row.data || {}, dateKey, deletedCellsRef.current)
            }))
          }
          return
        }

        const str = JSON.stringify(row.data)
        if (lastSaved.current[row.id] !== str) {
          lastSaved.current[row.id] = str
          if (row.id === "config")   setConfig(row.data)
          if (row.id === "clientes") setClientes(row.data)
          if (row.id === "gastos")   setGastos(row.data)
          if (row.id === "sueldos")  setSueldos(row.data)
            if (row.id === "stock") setStock(row.data)
          if (row.id === "todo_tasks") setTodoTasks(row.data)
          if (row.id === "todo_history") setTodoHistory(row.data)
          if (row.id.startsWith("day:")) {
            const dateKey = row.id.replace("day:", "")
            setAllData(prev => ({ ...prev, [dateKey]: row.data }))
          }
          if (row.id.startsWith("arqueo:")) {
            const dateKey = row.id.replace("arqueo:", "")
            setAllArqueos(prev => ({ ...prev, [dateKey]: row.data }))
          }
        }
      })
      .on("broadcast", { event: "editing" }, ({ payload }) => {
        if (payload.sessionId === sessionId.current) return
        setRemoteEdits(prev => {
          const next = { ...prev }
          if (payload.isEditing) {
            next[payload.cellKey] = { timestamp: Date.now(), sessionId: payload.sessionId }
          } else {
            delete next[payload.cellKey]
          }
          return next
        })
      })
      .subscribe((status) => {
        setConnStatus(status === "SUBSCRIBED" ? "online" : "offline")
      })

    channelRef.current = channel

    const cleanup = setInterval(() => {
      setRemoteEdits(prev => {
        const now = Date.now()
        const next = { ...prev }
        let changed = false
        Object.entries(next).forEach(([k, v]) => {
          if (now - v.timestamp > 15000) { delete next[k]; changed = true }
        })
        return changed ? next : prev
      })
    }, 10000)

     const handleReconnect = () => {
      try {
        const state = supabase?.realtime?.connection?.state
        if (state && state !== "connected") {
          supabase.realtime.connect()
        } else if (supabase?.realtime && typeof supabase.realtime.connect === "function") {
          supabase.realtime.connect()
        }
      } catch (err) {
        console.warn("No se pudo verificar el estado de realtime:", err)
      }
      const now = Date.now()
      if (now - lastFetchTime.current > 30000) {
        lastFetchTime.current = now
        loadStatic()
      }
    }
    window.addEventListener("focus", handleReconnect)
    document.addEventListener("visibilitychange", handleReconnect)
    window.addEventListener("online", handleReconnect)

    // Detector de suspensión de la CPU (Salto de tiempo)
    let lastTime = Date.now()
    const checkSleep = setInterval(() => {
      const currentTime = Date.now()
      // Si el reloj interno salta más de 10 segundos, significa que la CPU estuvo suspendida
      if (currentTime - lastTime > 10000) {
        console.log("[usePersistentState] Waking up from suspension, triggering refetch...")
        handleReconnect()
      }
      lastTime = currentTime
    }, 2000)

    return () => { 
      supabase.removeChannel(channel)
      clearInterval(cleanup)
      clearInterval(checkSleep)
      window.removeEventListener("focus", handleReconnect)
      document.removeEventListener("visibilitychange", handleReconnect)
      window.removeEventListener("online", handleReconnect)
    }
  }, [])

  // ── 2. Load Specific Day ────────────────────────────────────────────────────
  useEffect(() => {
    if (!currentDate || !loaded) return
    if (fetchedDates.current.has(currentDate)) return

    const loadDayAndArqueo = async () => {
      const dateToFetch = currentDate
      fetchedDates.current.add(dateToFetch)

      const id = `day:${dateToFetch}`
      const arqueoId = `arqueo:${dateToFetch}`

      try {
        const [dayRes, arqueoRes] = await Promise.all([
          supabase.from(TABLE).select("data, updated_at").eq("id", id).maybeSingle(),
          supabase.from(TABLE).select("data").eq("id", arqueoId).maybeSingle()
        ])

        if (dayRes.data && acceptAgendaVersion(agendaVersions.current, id, dayRes.data.updated_at)) {
          if (dirtyKeys.current.has(id)) {
            setAllData(prev => ({
              ...prev,
              [dateToFetch]: mergeDayAppointments(prev[dateToFetch] || {}, dayRes.data.data || {}, dateToFetch, deletedCellsRef.current)
            }))
          } else {
            lastSaved.current[id] = JSON.stringify(dayRes.data.data)
            setAllData(prev => ({ ...prev, [dateToFetch]: dayRes.data.data }))
          }
        }
        if (arqueoRes.data && !dirtyKeys.current.has(arqueoId)) {
          lastSaved.current[arqueoId] = JSON.stringify(arqueoRes.data.data)
          setAllArqueos(prev => ({ ...prev, [dateToFetch]: arqueoRes.data.data }))
        }
      } catch (err) {
        console.error(`Failed to load data for date ${dateToFetch}:`, err)
        fetchedDates.current.delete(dateToFetch)
      }
    }

    loadDayAndArqueo()
  }, [currentDate, loaded])

  // ── 3. Auto-Save Engine ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!loaded) return
    let cancelled = false
    const save = async () => {
      if (cancelled) return
      const tasks = []
      const check = (id, currentVal) => {
        // 1. Solo procesamos si el campo fue marcado como modificado por el usuario
        if (!dirtyKeys.current.has(id)) return

        const str = JSON.stringify(currentVal)
        
        // Si el estado local coincide con lo guardado, lo sacamos de la lista sucia
        if (lastSaved.current[id] === str) {
          dirtyKeys.current.delete(id)
          return
        }

        const lastValStr = lastSaved.current[id]

        // 2. Filtro Antivaciado (Salvaguarda de Sobreescritura)
        if (lastValStr) {
          try {
            const lastVal = JSON.parse(lastValStr)

            // Configuración
            if (id === "config") {
              const oldProfs = lastVal.professionals || []
              const newProfs = currentVal.professionals || []
              if (oldProfs.length > 0 && newProfs.length === 0) {
                console.error("[Filtro Antivaciado] Sincronización de configuración bloqueada: profesionales vacíos.")
                alert("Error de seguridad: Se detectó un intento de vaciar la configuración de profesionales. Para proteger tus datos, el guardado automático fue bloqueado. Por favor, recarga la página.")
                return
              }
            }

            // Clientes
            if (id === "clientes") {
              if (lastVal.length > 0 && (currentVal || []).length === 0) {
                console.error("[Filtro Antivaciado] Sincronización de clientes bloqueada: clientes vacíos.")
                alert("Error de seguridad: Se detectó un intento de vaciar la lista de clientes. El guardado automático fue bloqueado. Por favor, recarga la página.")
                return
              }
            }

            // Turnos diarios
            if (id.startsWith("day:")) {
              const oldApptsCount = Object.keys(lastVal || {}).length
              const newApptsCount = Object.keys(currentVal || {}).length

              if (oldApptsCount > 2 && newApptsCount === 0) {
                const confirmed = window.confirm(
                  `Atención: Se detectó que se eliminarán todos los turnos (${oldApptsCount}) agendados para este día. ¿Confirmas esta acción? (Si esto es un error de conexión, cancelá y recargá la página)`
                )
                if (!confirmed) {
                  // Restauramos la referencia de guardado para evitar bucles
                  lastSaved.current[id] = lastValStr
                  return
                }
              }
            }
          } catch (e) {
            console.error("Safeguard validation error:", e)
          }
        }

        if (lastSaved.current[id] !== str) {
          if (id.startsWith("arqueo:")) {
            const date = id.replace("arqueo:", "")
            try { localStorage.setItem(`vn_arqueo_${date}`, str) } catch {}
          } else {
            lsWrite(id.replace("day:", ""), currentVal)
          }
          tasks.push({ id, data: currentVal, updated_at: new Date().toISOString() })
        }
      }

      check("config", config)
      check("clientes", clientes)
      check("gastos", gastos)
      check("sueldos", sueldos)
      check("stock", stock)
      check("todo_tasks", todoTasks)
      check("todo_history", todoHistory)
      Object.keys(allData).forEach(date => check(`day:${date}`, allData[date]))
      Object.keys(allArqueos).forEach(date => check(`arqueo:${date}`, allArqueos[date]))

      if (tasks.length > 0) {
        setSaveStatus("saving")
        // Registramos una copia de lo que enviamos en esta petición exacta
        const inFlight = tasks.map(task => ({ ...task, sentJson: JSON.stringify(task.data) }))

        const { error } = await supabase.from(TABLE).upsert(tasks)
        if (error) {
          setSaveStatus("error")
        } else {
          // Confirmamos lastSaved y limpiamos de dirtyKeys SOLO porque Supabase guardó exitosamente
          inFlight.forEach(({ id, updated_at, sentJson }) => {
            if (id.startsWith("day:")) acceptAgendaVersion(agendaVersions.current, id, updated_at)
            lastSaved.current[id] = sentJson

            let currentLocalVal = null
            const latest = latestStateRef.current
            if (id === "config") currentLocalVal = latest.config
            else if (id === "clientes") currentLocalVal = latest.clientes
            else if (id === "gastos") currentLocalVal = latest.gastos
            else if (id === "sueldos") currentLocalVal = latest.sueldos
            else if (id === "stock") currentLocalVal = latest.stock
            else if (id === "todo_tasks") currentLocalVal = latest.todoTasks
            else if (id === "todo_history") currentLocalVal = latest.todoHistory
            else if (id.startsWith("day:")) {
              const d = id.replace("day:", "")
              currentLocalVal = latest.allData?.[d]
            } else if (id.startsWith("arqueo:")) {
              const d = id.replace("arqueo:", "")
              currentLocalVal = latest.allArqueos?.[d]
            }

            // Solo desmarcamos si el estado en pantalla sigue siendo idéntico a lo que se guardó
            if (currentLocalVal && JSON.stringify(currentLocalVal) === sentJson) {
              dirtyKeys.current.delete(id)
            }
          })
          if (!dirtyKeys.current.size) {
            setSaveStatus("saved")
            setTimeout(() => setSaveStatus(status => status === "saved" ? "idle" : status), 1500)
          }
        }
      }
    }
    const saveTimer = setTimeout(() => {
      enqueueAutosave(saveQueue, save).catch(() => setSaveStatus("error"))
    }, 400)
    return () => {
      cancelled = true
      clearTimeout(saveTimer)
    }
  }, [allData, allArqueos, config, clientes, gastos, sueldos, stock, todoTasks, todoHistory, loaded])

  // ── 4. Exposed Setters ─────────────────────────────────────────────────────
  const setAppointments = (updater) => {
    dirtyKeys.current.add(`day:${currentDate}`)
    setAllData(prev => {
      const stored = prev[currentDate] || {}
      // Al cobrar, se guarda la tarifa vigente junto con el cobro.
      const current = applyAppointmentPrices({ [currentDate]: stored }, priceChanges)[currentDate]
      const next = typeof updater === "function" ? updater(current) : updater
      Object.keys(current).forEach(k => {
        if (!next[k]) {
          deletedCellsRef.current.set(`${currentDate}:${k}`, Date.now())
        }
      })
      const updated = { ...next }
      for (const key of Object.keys(updated)) {
        if (updated[key] === current[key] && Object.hasOwn(stored, key)) updated[key] = stored[key]
      }
      return { ...prev, [currentDate]: updated }
    })
  }

  const rescheduleAppointment = ({ fromDate, fromKey, toDate, toProfId, toHour, placement }) => {
    dirtyKeys.current.add(`day:${fromDate}`)
    dirtyKeys.current.add(`day:${toDate}`)
    deletedCellsRef.current.set(`${fromDate}:${fromKey}`, Date.now())

    let movedAppt = null

    setAllData(prev => {
      const fromDay = { ...(prev[fromDate] || {}) }
      const toDay = fromDate === toDate ? fromDay : { ...(prev[toDate] || {}) }

      movedAppt = fromDay[fromKey]
      if (!movedAppt) {
        console.warn(`[rescheduleAppointment] Turno ${fromKey} no encontrado en ${fromDate}`)
        return prev
      }

      delete fromDay[fromKey]

      const toKey = cellKey(toProfId, toHour)
      const updatedAppt = {
        ...(placement ? applyAppointmentPlacement(movedAppt, placement) : movedAppt),
        id: movedAppt.id || (Date.now().toString() + Math.random().toString(36).substring(2, 7)),
        profId: toProfId,
        hour: toHour,
      }

      toDay[toKey] = updatedAppt

      if (fromDate === toDate) {
        return { ...prev, [fromDate]: fromDay }
      } else {
        return {
          ...prev,
          [fromDate]: fromDay,
          [toDate]: toDay,
        }
      }
    })

    return movedAppt
  }

  const copyAppointment = ({ fromDate, fromKey, toDate, toProfId, toHour, withoutServices = false }) => {
    dirtyKeys.current.add(`day:${toDate}`)

    let copiedAppt = null

    setAllData(prev => {
      const fromDay = prev[fromDate] || {}
      const original = fromDay[fromKey]
      if (!original) {
        console.warn(`[copyAppointment] Turno ${fromKey} no encontrado en ${fromDate}`)
        return prev
      }

      const toDay = { ...(prev[toDate] || {}) }
      const toKey = cellKey(toProfId, toHour)

      const source = withoutServices ? appointmentWithoutServices(original) : original
      copiedAppt = {
        ...source,
        id: Date.now().toString(),
        profId: toProfId,
        hour: toHour,
        services: Array.isArray(source.services) ? source.services.map(s => ({ ...s })) : (source.services || []),
        paid: false,
        payMethod: null,
        payGroupId: null,
        paymentSplits: [],
        tip: 0,
        discount: 0,
        arrived: false
      }

      toDay[toKey] = copiedAppt

      return {
        ...prev,
        [toDate]: toDay
      }
    })

    return copiedAppt
  }

  const deleteAppointment = (date, key) => {
    dirtyKeys.current.add(`day:${date}`)
    deletedCellsRef.current.set(`${date}:${key}`, Date.now())
    setAllData(prev => {
      const dayData = { ...(prev[date] || {}) }
      delete dayData[key]
      return { ...prev, [date]: dayData }
    })
  }

  const restoreAppointment = (date, key, appointment) => {
    dirtyKeys.current.add(`day:${date}`)
    deletedCellsRef.current.delete(`${date}:${key}`)
    setAllData(prev => {
      const dayData = { ...(prev[date] || {}) }
      dayData[key] = appointment
      return { ...prev, [date]: dayData }
    })
  }

  const setArqueo = (updater) => {
    dirtyKeys.current.add(`arqueo:${currentDate}`)
    setAllArqueos(prev => {
      const current = prev[currentDate] || { 100: 0, 200: 0, 500: 0, 1000: 0, 2000: 0, 10000: 0, 20000: 0 }
      const next = typeof updater === "function" ? updater(current) : updater
      return { ...prev, [currentDate]: next }
    })
  }

  // Renombra de forma segura el nombre de una clienta en todos sus turnos históricos de allData
  const updateClientNameInAppointments = (oldNames, newName) => {
    if (!oldNames || !newName) return
    const namesArray = (Array.isArray(oldNames) ? oldNames : [oldNames])
      .map(n => String(n || "").trim().toLowerCase())
      .filter(Boolean)
    if (!namesArray.length) return
    const cleanNewName = String(newName).trim()

    setAllData(prev => {
      let changed = false
      const next = { ...prev }

      Object.entries(prev || {}).forEach(([dateKey, dayAppointments]) => {
        if (!dayAppointments || typeof dayAppointments !== "object") return
        let dayChanged = false
        const nextDay = { ...dayAppointments }

        Object.entries(dayAppointments).forEach(([slotId, appt]) => {
          if (appt && typeof appt === "object") {
            const currentClientNorm = String(appt.client || "").trim().toLowerCase()
            if (namesArray.includes(currentClientNorm)) {
              nextDay[slotId] = { ...appt, client: cleanNewName }
              dayChanged = true
            }
          }
        })

        if (dayChanged) {
          next[dateKey] = nextDay
          dirtyKeys.current.add(`day:${dateKey}`)
          changed = true
        }
      })

      return changed ? next : prev
    })
  }

  // Setters envolventes para componentes (registran el cambio del usuario en dirtyKeys)
  const setConfigUser = (updater) => {
    dirtyKeys.current.add("config")
    setConfig(updater)
  }

  const updateServicePrice = (id, price) => {
    const changedAt = new Date()
    setConfigUser(previous => changeServicePrice(previous, id, price, changedAt))
  }

  const setClientesUser = (updater) => {
    dirtyKeys.current.add("clientes")
    setClientes(updater)
  }

  const setGastosUser = (updater) => {
    dirtyKeys.current.add("gastos")
    setGastos(updater)
  }

  const setSueldosUser = (updater) => {
    dirtyKeys.current.add("sueldos")
    setSueldos(updater)
  }

  const setStockUser = (updater) => { dirtyKeys.current.add("stock"); setStock(updater) }

  const setTodoTasksUser = (updater) => {
    dirtyKeys.current.add("todo_tasks")
    setTodoTasks(updater)
  }

  const setTodoHistoryUser = (updater) => {
    dirtyKeys.current.add("todo_history")
    setTodoHistory(updater)
  }

  const broadcastEditing = (cellKey, isEditing) => {
    if (channelRef.current) {
      channelRef.current.send({
        type: "broadcast",
        event: "editing",
        payload: { cellKey, isEditing, sessionId: sessionId.current }
      })
    }
  }

  const restoreBackup = async (backupData) => {
    if (!backupData || typeof backupData !== "object" || (!backupData.allData && !backupData.config)) {
      throw new Error("Archivo de backup inválido: debe contener datos de turnos o configuración.")
    }

    setSaveStatus("saving")
    const tasks = []

    if (backupData.config) {
      tasks.push({ id: "config", data: backupData.config, updated_at: new Date().toISOString() })
      setConfig(backupData.config)
      lsWrite("config", backupData.config)
    }
    if (backupData.clientes && Array.isArray(backupData.clientes)) {
      tasks.push({ id: "clientes", data: backupData.clientes, updated_at: new Date().toISOString() })
      setClientes(backupData.clientes)
      lsWrite("clientes", backupData.clientes)
    }
    if (backupData.gastos && Array.isArray(backupData.gastos)) {
      tasks.push({ id: "gastos", data: backupData.gastos, updated_at: new Date().toISOString() })
      setGastos(backupData.gastos)
      lsWrite("gastos", backupData.gastos)
    }
    if (backupData.sueldos && typeof backupData.sueldos === "object") {
      tasks.push({ id: "sueldos", data: backupData.sueldos, updated_at: new Date().toISOString() })
      setSueldos(backupData.sueldos)
      lsWrite("sueldos", backupData.sueldos)
    }
    if (Array.isArray(backupData.stock)) {
      tasks.push({ id: "stock", data: backupData.stock, updated_at: new Date().toISOString() })
      setStock(backupData.stock)
      lsWrite("stock", backupData.stock)
    }
    if (backupData.todoTasks && Array.isArray(backupData.todoTasks)) {
      tasks.push({ id: "todo_tasks", data: backupData.todoTasks, updated_at: new Date().toISOString() })
      setTodoTasks(backupData.todoTasks)
      lsWrite("todo_tasks", backupData.todoTasks)
    }
    if (backupData.todoHistory && Array.isArray(backupData.todoHistory)) {
      tasks.push({ id: "todo_history", data: backupData.todoHistory, updated_at: new Date().toISOString() })
      setTodoHistory(backupData.todoHistory)
      lsWrite("todo_history", backupData.todoHistory)
    }

    if (backupData.allData && typeof backupData.allData === "object") {
      setAllData(backupData.allData)
      Object.entries(backupData.allData).forEach(([dateKey, dayData]) => {
        tasks.push({ id: `day:${dateKey}`, data: dayData, updated_at: new Date().toISOString() })
        lsWrite(dateKey, dayData)
      })
    }

    if (backupData.allArqueos && typeof backupData.allArqueos === "object") {
      setAllArqueos(backupData.allArqueos)
      Object.entries(backupData.allArqueos).forEach(([dateKey, arqData]) => {
        tasks.push({ id: `arqueo:${dateKey}`, data: arqData, updated_at: new Date().toISOString() })
        try { localStorage.setItem(`vn_arqueo_${dateKey}`, JSON.stringify(arqData)) } catch {}
      })
    }

    // Enviamos a Supabase en bloques de 50 registros para evitar límites de payload
    const CHUNK_SIZE = 50
    for (let i = 0; i < tasks.length; i += CHUNK_SIZE) {
      const chunk = tasks.slice(i, i + CHUNK_SIZE)
      const { error } = await supabase.from(TABLE).upsert(chunk)
      if (error) {
        setSaveStatus("error")
        throw error
      }
    }

    tasks.forEach(t => {
      lastSaved.current[t.id] = JSON.stringify(t.data)
      dirtyKeys.current.delete(t.id)
    })

    setSaveStatus("saved")
    return true
  }

  return {
    loaded, saveStatus, connStatus,
    allData: pricedAgenda, setAppointments, rescheduleAppointment, copyAppointment, deleteAppointment, restoreAppointment,
    updateClientNameInAppointments,
    allArqueos, setArqueo,
    config, setConfig: setConfigUser, updateServicePrice,
    clientes,  setClientes: setClientesUser,
    gastos,    setGastos: setGastosUser,
    sueldos,   setSueldos: setSueldosUser,
    stock, setStock: setStockUser,
    todoTasks, setTodoTasks: setTodoTasksUser,
    todoHistory, setTodoHistory: setTodoHistoryUser,
    remoteEdits, broadcastEditing,
    restoreBackup
  }
}
