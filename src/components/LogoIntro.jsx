import { useLayoutEffect, useRef } from "react"

export default function LogoIntro({ ready, onFinish, expanding = false }) {
  const logo = useRef(null)
  const glass = useRef(null)

  useLayoutEffect(() => {
    if (!ready) return
    const target = document.querySelector("[data-header-logo]")
    const image = logo.current
    if (!target || !image.animate || matchMedia("(prefers-reduced-motion: reduce)").matches) {
      onFinish(false)
      return
    }

    // Medir el botón ya colocado evita depender de la orientación y del área segura.
    const start = image.getBoundingClientRect()
    const end = target.getBoundingClientRect()
    if (!end.width || !start.width) {
      onFinish(false)
      return
    }
    const x = end.left + end.width / 2 - start.left - start.width / 2
    const y = end.top + end.height / 2 - start.top - start.height / 2
    const oldVisibility = target.style.visibility
    target.style.visibility = "hidden"
    const timing = { duration: 1050, delay: expanding ? 0 : 360,
      direction: expanding ? "reverse" : "normal", fill: "both", easing: "cubic-bezier(.45,0,.16,1)" }
    const flight = image.animate([
      { transform: "translate(0,0) rotate(0deg) scale(1)" },
      { transform: `translate(${x}px,${y}px) rotate(360deg) scale(${end.width / start.width})` }
    ], timing)
    const fade = glass.current.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], timing)
    const finish = () => onFinish(false)
    flight.onfinish = finish
    window.addEventListener("resize", finish)
    return () => {
      window.removeEventListener("resize", finish)
      target.style.visibility = oldVisibility
      flight.cancel()
      fade.cancel()
    }
  }, [ready, onFinish, expanding])

  return <>
    <div ref={glass} className="intro-glass" />
    <div className={expanding ? "intro-center is-expanding" : ready ? "intro-center is-ready" : "intro-center"} role="status" aria-label="Cargando Verde Naranja">
      <img ref={logo} src="/logo.png" alt="" fetchPriority="high" />
    </div>
    {!ready && <div className="intro-base" />}
  </>
}
