import { useEffect, useRef, useState } from 'react'
import { C } from '../../constants/colors.js'
import './DateActionsMenu.css'

const POINTER_CLOSE_DELAY_MS = 2000

export function DateActionsMenu({ items, isLiquid, awayFromToday }) {
  const [open, setOpen] = useState(false)
  const root = useRef(null)
  const trigger = useRef(null)
  const skipFocusOpen = useRef(false)
  const closeTimer = useRef(null)
  const today = items.find(item => item.id === 'hoy')
  const options = items.filter(item => item.id !== 'hoy')

  useEffect(() => {
    if (!open) return
    const closeOutside = event => { if (!root.current?.contains(event.target)) setOpen(false) }
    const closeEscape = event => {
      if (event.key !== 'Escape') return
      event.preventDefault(); event.stopPropagation()
      setOpen(false)
      skipFocusOpen.current = true
      trigger.current?.focus({ preventScroll: true })
      skipFocusOpen.current = false
    }
    document.addEventListener('pointerdown', closeOutside, true)
    window.addEventListener('keydown', closeEscape, true)
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true)
      window.removeEventListener('keydown', closeEscape, true)
      clearTimeout(closeTimer.current)
    }
  }, [open])

  return <div ref={root} className="date-actions-island date-more-actions" data-open={open}
    style={{ '--quick-menu-surface': isLiquid ? 'rgba(255,255,255,.75)' : C.white }}
    onPointerEnter={event => {
      if (event.pointerType !== 'mouse') return
      clearTimeout(closeTimer.current)
      setOpen(true)
    }}
    onPointerLeave={event => {
      if (!open || event.pointerType !== 'mouse') return
      clearTimeout(closeTimer.current)
      closeTimer.current = setTimeout(() => {
        if (!root.current?.querySelector('.date-more-item:focus-visible')) setOpen(false)
      }, POINTER_CLOSE_DELAY_MS)
    }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}
    onKeyDown={event => {
      if (!open || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
      event.preventDefault(); event.stopPropagation()
      const options = [...root.current.querySelectorAll('[role="menuitem"]')]
      const index = options.indexOf(document.activeElement)
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? options.length - 1
        : (index + (['ArrowUp', 'ArrowLeft'].includes(event.key) ? -1 : 1) + options.length) % options.length
      options[next]?.focus()
    }}>
    <button ref={trigger} type="button" className={`date-more-trigger${awayFromToday ? ' date-more-trigger-away' : ''}`} aria-label={open ? 'Ir a hoy' : 'Abrir accesos rápidos'}
      aria-haspopup="menu" aria-expanded={open} aria-controls="date-more-menu"
      onClick={() => {
        if (!open) setOpen(true)
        else today?.action()
      }}
      onFocus={event => { if (!skipFocusOpen.current && event.currentTarget.matches(':focus-visible')) setOpen(true) }}
      onKeyDown={event => {
        if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault(); event.stopPropagation(); setOpen(true)
          requestAnimationFrame(() => {
            const options = [...root.current.querySelectorAll('[role="menuitem"]')]
            ;(event.key === 'ArrowUp' ? options.at(-1) : options[0])?.focus()
          })
        }
      }}>
      <span aria-hidden="true">{open ? 'Hoy' : '+'}</span>
    </button>
    <div className="date-more-menu-bridge" inert={open ? undefined : ''} aria-hidden={!open}>
      <div id="date-more-menu" className="date-more-menu" role="menu" aria-label="Acciones de la agenda">
        {options.map(item => <div className="date-more-option-island" key={item.id}>
          <button type="button" role="menuitem" className="date-more-item" data-action={item.id} aria-label={item.label} title={item.label}
            onClick={() => { setOpen(false); item.action() }}>
            <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              {item.id === 'dia' ? <><path d="M4 6h5m4 0h7M4 12h10m4 0h2M4 18h2m4 0h10" /><circle cx="11" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/></>
                : item.id === 'buscar' ? <><circle cx="10" cy="10" r="6" /><path d="m14.5 14.5 6 6M7.5 10h5" /></>
                : item.id === 'gasto' ? <><path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14a2 2 0 0 1 2 2v5a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V7" /><path d="M22 13h-5a2 2 0 0 0 0 4h5" /></>
                : <><rect x="3" y="5" width="18" height="16" rx="3" /><path d="M16 3v4M8 3v4M3 10h18m-12 5 2 2 4-4" /></>}
            </svg>
          </button>
        </div>)}
      </div>
    </div>
  </div>
}
