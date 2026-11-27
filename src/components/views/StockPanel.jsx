import React, { useMemo, useState } from "react"
import { C } from "../../constants/colors.js"
import { Overlay } from "../ui/index.jsx"
import { formatWaNumber, openWhatsAppLink } from "../../utils/whatsapp.js"

const empty = { nombre: "", detalle: "", color: "", cantidad: "0", carpeta: "", enUso: true }
const field = { width: "100%", boxSizing: "border-box", border: "1px solid #d9e5d9", borderRadius: 10, padding: "10px 12px", fontSize: 14, background: "white" }
const selectField = { ...field, appearance: "none", paddingRight: 38, backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='m4 6 4 4 4-4' fill='none' stroke='%234c7154' stroke-width='1.5' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")`, backgroundRepeat: "no-repeat", backgroundPosition: "right 12px center", backgroundSize: "14px"  }
const button = { border: "1px solid #d7e5d8", background: "white", borderRadius: 9, padding: "8px 12px", cursor: "pointer", color: "#315f3b", fontWeight: 600 }
const quantityButton = { ...button, width: 44, height: 44, padding: 0, fontSize: 20 }
const dialogStyle = { width: "100%", maxWidth: 560, maxHeight: "min(85dvh, 700px)", overflowY: "auto", margin: 0, padding: 22, boxSizing: "border-box", boxShadow: "0 18px 55px rgba(20,40,24,.25)" }
const compareNames = (a, b) => a.localeCompare(b, "es", { sensitivity: "base" })
const opiFolder = "OPI Infinite Shine"
const folderFor = item => item.carpeta ?? (/^Esmalte OPI Infinite Shine(?:\s*·|$)/i.test(item.detalle || "") ? opiFolder : "")
// Los tonos importados que nunca tuvieron stock empiezan como catálogo.
const isInUse = item => item.enUso ?? (!String(item.id).startsWith("opi-ar-nl-") || item.cantidad > 0)

function QuantityField({ id, label, value, onChange }) {
  return (
  <div style={{ display: "grid", gap: 5, alignContent: "start" }}>
    <label htmlFor={id}>{label}</label>
    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <button type="button" aria-label="Restar una unidad" disabled={Number(value) === 0}
        style={{ ...quantityButton, opacity: Number(value) === 0 ? 0.45 : 1 }}
        onClick={() => onChange(String(Math.max(0, Number(value) - 1)))}>−</button>
      <input id={id} type="text" inputMode="numeric" required value={value}
        style={{ ...field, width: 60, height: 44, padding: "8px 4px", textAlign: "center" }}
        onChange={e => {
          const value = e.target.value
          if (/^\d*$/.test(value) && Number.isSafeInteger(Number(value))) onChange(value)
        }} />
      <button type="button" aria-label="Sumar una unidad" disabled={Number(value) >= Number.MAX_SAFE_INTEGER}
        style={quantityButton}
        onClick={() => onChange(String(Math.min(Number.MAX_SAFE_INTEGER, Number(value) + 1)))}>+</button>
    </div>
  </div>
  )
}

function colorKey(hex) {
  if (!/^#[0-9a-f]{6}$/i.test(hex || "")) return [2, 0, 0]
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
  const high = Math.max(r, g, b), low = Math.min(r, g, b), delta = high - low
  const light = (high + low) / 2
  const saturation = delta === 0 ? 0 : delta / (1 - Math.abs(2 * light - 1))
  if (saturation < 0.13) return [1, light, 0]
  let hue = high === r ? ((g - b) / delta + 6) % 6 : high === g ? (b - r) / delta + 2 : (r - g) / delta + 4
  hue = (hue * 60 + 15) % 360
  return [0, hue, light]
}
function compareColors(a, b) {
  const x = colorKey(a.color), y = colorKey(b.color)
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]
}

export default function StockPanel({ stock, setStock, config, setConfig }) {
  const items = Array.isArray(stock) ? stock : []
  const [search, setSearch] = useState("")
  const [sortBy, setSortBy] = useState("color")
  const [showWhatsapp, setShowWhatsapp] = useState(false)
  const [phone, setPhone] = useState(config?.stockWhatsapp || "")
  const [maxQuantity, setMaxQuantity] = useState("0")
  const [editing, setEditing] = useState(null)
  const [form, setForm] = useState(empty)
  const [showForm, setShowForm] = useState(false)
  const [folder, setFolder] = useState(null)
  const [newFolder, setNewFolder] = useState(null)
  const [folderError, setFolderError] = useState("")
  const [showUnused, setShowUnused] = useState(false)
  const [activating, setActivating] = useState(false)
  const folders = useMemo(() => {
    const saved = Array.isArray(config?.stockFolders) ? config.stockFolders : []
    return [...new Set([opiFolder, ...saved, ...items.map(folderFor)].filter(Boolean))].sort(compareNames)
  }, [config?.stockFolders, items])
  const folderItems = useMemo(
    () => folder === null ? items : items.filter(item => folderFor(item) === folder),
    [items, folder]
  )
  const inUseCount = folderItems.filter(isInUse).length
  const unusedCount = folderItems.length - inUseCount
  const visibleCount = showUnused ? unusedCount : inUseCount
  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("es")
    return folderItems.filter(item => isInUse(item) !== showUnused && (!q || `${item.nombre} ${item.detalle || ""} ${folderFor(item)}`.toLocaleLowerCase("es").includes(q))).sort((a, b) => (sortBy === "cantidad" ? a.cantidad - b.cantidad : sortBy === "color" ? compareColors(a, b) : 0) || compareNames(a.nombre, b.nombre))
  }, [folderItems, search, sortBy, showUnused])
  const toBuy = useMemo(() => items.filter(item => isInUse(item) && item.cantidad <= Number(maxQuantity)).sort((a, b) => a.cantidad - b.cantidad || compareNames(a.nombre, b.nombre)), [items, maxQuantity])
  const message = ["Hola, te comparto los artículos que necesitamos comprar:", "", ...toBuy.map(item => `• ${item.nombre}${item.detalle ? ` (${item.detalle})` : ""} — ${item.cantidad === 0 ? "agotado" : `quedan ${item.cantidad}`}`)].join("\n")
  function prepareWhatsapp(e) {
    e.preventDefault()
    const digits = phone.replace(/\D/g, "")
    if (digits.length < 8 || !toBuy.length) return
    setConfig(prev => ({ ...prev, stockWhatsapp: phone.trim() }))
    openWhatsAppLink(formatWaNumber(phone), message, config?.waOpenMode || "app")
  }
  function open(item, activate = false) {
    setEditing(item?.id || null)
    setActivating(activate)
    setForm(item ? { ...empty, ...item, cantidad: String(item.cantidad), carpeta: folderFor(item), enUso: activate || isInUse(item) } : { ...empty, carpeta: folder ?? "" })
    setShowForm(true)
  }
  function createFolder(e) {
    e.preventDefault()
    const name = newFolder.trim()
    if (!name) {
      setFolderError("Escribí un nombre para la carpeta.")
      return
    }
    if (folders.some(existing => compareNames(existing, name) === 0)) {
      setFolderError("Ya existe una carpeta con ese nombre.")
      return
    }
    setConfig(prev => ({ ...prev, stockFolders: [...(prev.stockFolders || []), name] }))
    setFolder(name)
    setSearch("")
    setNewFolder(null)
  }
  function save(e) {
    e.preventDefault()
    const cantidad = Number(form.cantidad)
    if (!form.nombre.trim() || !Number.isSafeInteger(cantidad) || cantidad < 0) return
    const entry = { id: editing || crypto.randomUUID(), nombre: form.nombre.trim(), detalle: form.detalle.trim(), color: form.color, cantidad, carpeta: form.carpeta, enUso: form.enUso }
    setStock(prev => editing ? prev.map(item => item.id === editing ? { ...item, ...entry } : item) : [...prev, entry])
    if (activating) setShowUnused(false)
    setShowForm(false)
  }
  function adjust(id, amount) {
    setStock(prev => prev.map(item => item.id === id && isInUse(item)
      ? { ...item, enUso: true, cantidad: Math.max(0, item.cantidad + amount) }
      : item))
  }
  return <section className="stock-panel">
    <style>{`.stock-panel{font-family:Georgia,serif;color:#304b35}.stock-header,.stock-tools,.stock-row,.stock-count{display:flex;align-items:center;gap:10px}.stock-header{justify-content:space-between;flex-wrap:wrap;margin-bottom:18px}.stock-tools{flex-wrap:wrap;margin-bottom:14px}.stock-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,340px),1fr));gap:9px}.stock-row{background:white;border:1px solid #e0e9df;border-radius:13px;padding:11px;min-width:0}.stock-swatch{width:43px;height:43px;border:1px solid #d9dfd8;border-radius:11px;flex:none;display:grid;place-items:center;cursor:pointer;padding:0}.stock-swatch-edit{display:grid;place-items:center;width:25px;height:25px;border-radius:50%;background:rgba(255,255,255,.9);color:#315f3b;font-size:16px;opacity:0;transition:opacity .15s}.stock-swatch:hover .stock-swatch-edit,.stock-swatch:focus-visible .stock-swatch-edit{opacity:1}.stock-swatch:focus-visible{outline:2px solid #315f3b;outline-offset:2px}@media(hover:none){.stock-swatch-edit{opacity:1;width:20px;height:20px;font-size:13px}}.stock-info{flex:1;min-width:0}.stock-info strong,.stock-info small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.stock-info small{color:#7b8c7d;margin-top:4px}.stock-count button{min-width:35px;min-height:35px;padding:4px;font-size:18px}.stock-count span{min-width:24px;text-align:center;font-weight:bold}.stock-form{background:#f6faf5;border:1px solid #dceadd;border-radius:14px;padding:16px;margin-bottom:16px;display:grid;gap:12px}.stock-form-fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}.stock-article-fields{grid-template-columns:repeat(2,minmax(0,1fr))}.stock-article-fields label{min-width:0}@media(max-width:520px){.stock-article-fields{grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr))}}.stock-form label{font-size:12px;font-weight:bold;display:grid;gap:5px}.stock-color-picker{box-sizing:border-box;width:48px;height:40px;padding:0;border:1px solid #d9dfd8;border-radius:6px;background:white;cursor:pointer;flex:none;overflow:hidden}
    .stock-color-picker::-webkit-color-swatch-wrapper{padding:0}
    .stock-color-picker::-webkit-color-swatch{border:0}
    .stock-color-picker::-moz-color-swatch{border:0}
    .stock-actions{display:flex;gap:8px;flex-wrap:wrap}@media(max-width:480px){.stock-row{gap:7px}.stock-swatch{width:35px;height:35px}.stock-count{gap:4px}.stock-count button{min-width:32px}}`}</style>
    <div className="stock-header"><div><h2 style={{ margin: 0, fontSize: 21 }}>Stock de artículos</h2><p style={{ margin: "6px 0 0", color: "#788d7b", fontSize: 13 }}>Organizá tus artículos y actualizá sus cantidades.</p></div><div className="stock-actions"><button style={{ ...button, background: "#218b50", color: "white", borderColor: "#218b50" }} onClick={() => setShowWhatsapp(v => !v)}>💬 Avisar por WhatsApp</button><button style={{ ...button, background: C.green, color: "white", borderColor: C.green }} onClick={() => open(null)}>+ Agregar artículo</button></div></div>
    {showWhatsapp && <form className="stock-form" onSubmit={prepareWhatsapp}>
      <strong>Preparar lista para WhatsApp</strong>
      <div className="stock-form-fields">
        <label>Número de WhatsApp
          <input type="tel" required minLength={8} style={{ ...field, height: 44 }} placeholder="Ej. 11 1234 5678" value={phone} onChange={e => setPhone(e.target.value)} />
        </label>
        <QuantityField id="stock-whatsapp-quantity" label="Incluir artículos con hasta" value={maxQuantity} onChange={setMaxQuantity} />
      </div>
      <span style={{ fontSize: 12, color: "#627a66" }}>Se guardará el número para la próxima vez. Revisá el mensaje en WhatsApp antes de enviarlo.</span>
      <label>Vista previa ({toBuy.length} artículos)<textarea readOnly value={toBuy.length ? message : "No hay artículos con esa cantidad."} style={{ ...field, minHeight: 110, resize: "vertical", fontFamily: "inherit" }} /></label>
      <div className="stock-actions"><button type="submit" disabled={!toBuy.length || phone.replace(/\D/g, "").length < 8 || maxQuantity === ""} style={{ ...button, background: "#218b50", color: "white" }}>Abrir WhatsApp</button><button type="button" style={button} onClick={() => setShowWhatsapp(false)}>Cerrar</button></div>
    </form>}
    {showForm && <Overlay onClose={() => setShowForm(false)} style={{ padding: 16 }}><form className="stock-form" role="dialog" aria-modal="true" aria-labelledby="stock-form-title" onSubmit={save} style={dialogStyle}><strong id="stock-form-title" style={{ fontSize: 18 }}>{activating ? "Activar en el local" : editing ? "Editar artículo" : "Nuevo artículo"}</strong><div className="stock-form-fields stock-article-fields"><label>Nombre del artículo<input required autoFocus style={field} value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} placeholder="Ej. Esmalte rosa" /></label><label>Color o detalle (opcional)<input style={field} value={form.detalle} onChange={e => setForm({ ...form, detalle: e.target.value })} placeholder="Ej. Rosa claro, marca..." /></label><QuantityField id="stock-article-quantity" label="Cantidad" value={form.cantidad} onChange={cantidad => setForm(prev => ({ ...prev, cantidad }))} />
        <div style={{ display: "grid", gap: 5, alignContent: "start" }}>
          <span id="stock-color-caption" style={{ fontSize: 12, fontWeight: "bold" }}>Color visual (opcional)</span>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="color" className="stock-color-picker" aria-labelledby="stock-color-caption"
              value={form.color || "#eab7c8"} onChange={e => setForm({ ...form, color: e.target.value })} />
            <button type="button" style={button} onClick={() => setForm({ ...form, color: "" })}>Sin color</button>
          </div>
        </div>
        <label style={{ gridColumn: "1 / -1" }}>
          Carpeta
          <select style={selectField} value={form.carpeta} onChange={e => setForm({ ...form, carpeta: e.target.value })}>
            <option value="">Sin carpeta</option>
            {folders.map(name => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
        {!activating && <label style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center" }}>
          <input type="checkbox" checked={form.enUso} onChange={e => setForm({ ...form, enUso: e.target.checked })} />
          Lo usamos en el local
        </label>}
      </div><div className="stock-actions"><button type="submit" style={{ ...button, background: C.green, color: "white" }}>{activating ? "Activar" : "Guardar"}</button><button type="button" style={button} onClick={() => setShowForm(false)}>Cancelar</button>{editing && !activating && <button type="button" style={{ ...button, color: "#a43d3d", marginLeft: "auto" }} onClick={() => { if (window.confirm(`¿Eliminar ${form.nombre} del stock?`)) { setStock(prev => prev.filter(item => item.id !== editing)); setShowForm(false) } }}>Eliminar artículo</button>}</div></form></Overlay>}
    {newFolder !== null && <Overlay onClose={() => setNewFolder(null)} style={{ padding: 16 }}>
      <form className="stock-form" role="dialog" aria-modal="true" aria-labelledby="stock-folder-title" style={dialogStyle} onSubmit={createFolder}>
        <strong id="stock-folder-title" style={{ fontSize: 18 }}>Nueva carpeta</strong>
        <label>Nombre de la línea
          <input required autoFocus maxLength={80} style={field} value={newFolder} onChange={e => {
            setNewFolder(e.target.value)
            setFolderError("")
          }} />
        </label>
        {folderError && <span role="alert" style={{ color: "#a43d3d" }}>{folderError}</span>}
        <div className="stock-actions">
          <button type="submit" style={{ ...button, background: C.green, color: "white" }}>Crear carpeta</button>
          <button type="button" style={button} onClick={() => setNewFolder(null)}>Cancelar</button>
        </div>
      </form>
    </Overlay>}
    <nav aria-label="Carpetas de stock" className="stock-actions" style={{ marginBottom: 16 }}>
      {[null, ...folders, ""].map(name => (
        <button key={name === null ? "all" : "folder:" + name} type="button" aria-pressed={folder === name}
          style={folder === name ? { ...button, background: C.green, color: "white" } : button}
          onClick={() => setFolder(name)}>
          {name === null ? "Todos" : name ? "📁 " + name : "Sin carpeta"}
        </button>
      ))}
      <button type="button" style={button} onClick={() => { setFolderError(""); setNewFolder("") }}>+ Nueva carpeta</button>
    </nav>
    <div role="group" aria-label="Uso en el local" className="stock-actions" style={{ marginBottom: 14 }}>
      <button type="button" aria-pressed={!showUnused} onClick={() => setShowUnused(false)}
        style={!showUnused ? { ...button, background: C.green, color: "white" } : button}>
        En uso ({inUseCount})
      </button>
      <button type="button" aria-pressed={showUnused} onClick={() => setShowUnused(true)}
        style={showUnused ? { ...button, background: C.green, color: "white" } : button}>
        No usamos ({unusedCount})
      </button>
    </div>
    <div className="stock-tools"><input style={{ ...field, flex: "1 1 200px", width: "auto" }} value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar artículo, color o detalle" aria-label="Buscar artículos" /><label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>Ordenar por <select value={sortBy} onChange={e => setSortBy(e.target.value)} style={{ ...selectField, width: "auto" }}><option value="cantidad">Cantidad: menor a mayor</option><option value="nombre">Nombre: A a Z</option><option value="color">Gama de color</option></select></label></div>
    <p style={{ color: "#7b8c7d", fontSize: 12 }}>
      {filtered.length} {filtered.length === 1 ? "artículo" : "artículos"}{search ? ` de ${visibleCount}` : ""}
    </p>
    {filtered.length === 0 && <div style={{ textAlign: "center", padding: 35, background: "white", borderRadius: 14, color: "#7b8c7d" }}>
      {search ? "No hay artículos que coincidan con la búsqueda." : showUnused ? "No hay artículos fuera de uso en esta vista." : "No hay artículos en uso en esta vista."}
    </div>}
    {(showUnused ? [{ title: "", items: filtered }] : [
      { title: "Agotados", items: filtered.filter(item => item.cantidad === 0) },
      { title: "Con stock", items: filtered.filter(item => item.cantidad > 0) }
    ]).filter(group => group.items.length > 0).map(group => (
      <section key={group.title} style={{ marginBottom: 22 }}>
        {group.title && <h3 style={{ fontSize: 15, margin: "18px 0 10px", color: group.title === "Agotados" ? "#a34e3e" : "#315f3b" }}>
          {group.title} ({group.items.length})
        </h3>}
        <div className="stock-list">
          {group.items.map(item => (
            <div className="stock-row" key={item.id}>
              <button type="button" className="stock-swatch" style={{ background: item.color || "#f2f5f1" }}
                onClick={() => open(item)} aria-label={`Editar ${item.nombre}`} title={`Editar ${item.nombre}`}>
                <span className="stock-swatch-edit" aria-hidden="true">✎</span>
              </button>
              <div className="stock-info">
                <strong title={item.nombre}>{item.nombre}</strong>
                {item.detalle && <small title={item.detalle}>{item.detalle}</small>}
              </div>
              {showUnused ? (
                <button type="button" style={button} onClick={() => open(item, true)} aria-label={`Activar ${item.nombre} en el local`}>Activar</button>
              ) : (
                <div className="stock-count">
                  <button style={button} disabled={item.cantidad <= 0} onClick={() => adjust(item.id, -1)} aria-label={`Restar una unidad de ${item.nombre}`}>−</button>
                  <span aria-label={`${item.cantidad} unidades`}>{item.cantidad}</span>
                  <button style={button} onClick={() => adjust(item.id, 1)} aria-label={`Sumar una unidad de ${item.nombre}`}>+</button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    ))}
  </section>
}
