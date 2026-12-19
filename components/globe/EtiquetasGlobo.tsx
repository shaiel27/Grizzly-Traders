'use client'

import { useImperativeHandle, useRef, type Ref, type RefObject } from 'react'
import { clsx } from 'clsx'
import { ASSET_BY_PLAIN } from '@/lib/assets-catalog'
import { formatPrice } from '@/lib/format'
import { colocarEtiquetas, type LadoEtiqueta, type PinProyectado } from '@/lib/globe/etiquetas'
import { MARCADORES, type CotizacionPin } from '@/lib/globe/marcadores'
import { colorDelta, formatearDelta } from '@/lib/globe/pin-estados'
import { CENTROS_SESION, type EstadoSesion } from '@/lib/globe/sesiones'
import { getDictionary, type Locale } from '@/lib/i18n/get-dictionary'

// Capa HTML sobre el canvas: precio y variacion junto a cada pin y el nombre de las plazas. La
// escena proyecta los puntos en cada cuadro y llama a pintar(); aqui solo se escriben estilos en
// el DOM, sin setState.

// Frankfurt y Tokio quedan fuera: caen encima de los pines del DAX y del Nikkei.
export const PLAZAS = CENTROS_SESION.filter((c) => c.id !== 'frankfurt' && c.id !== 'tokio')

// Por debajo de este ancho de caja (movil, portatil estrecho) las placas no caben: quedan los pines
// y la tarjeta al tocarlos.
const ANCHO_MINIMO_PLACAS = 560

export interface PintorEtiquetas {
  pintar: (pines: PinProyectado[], plazas: PinProyectado[], caja: { ancho: number; alto: number; radio: number }) => void
}

interface EtiquetasGloboProps {
  ref: Ref<PintorEtiquetas>
  locale: Locale
  cotizaciones: Record<string, CotizacionPin>
  estadosSesion: EstadoSesion[]
  atenuada: boolean
}

// Ref de callback que guarda cada nodo en el mapa de su clase.
function registrar<T extends Element>(mapa: RefObject<Map<string, T>>, id: string) {
  return (nodo: T | null) => {
    if (nodo) mapa.current.set(id, nodo)
    return () => {
      mapa.current.delete(id)
    }
  }
}

export function EtiquetasGlobo({ ref, locale, cotizaciones, estadosSesion, atenuada }: EtiquetasGloboProps) {
  const dict = getDictionary(locale).home
  const placas = useRef(new Map<string, HTMLDivElement>())
  const lineas = useRef(new Map<string, SVGPolylineElement>())
  const plazas = useRef(new Map<string, HTMLDivElement>())
  const lados = useRef(new Map<string, LadoEtiqueta>())

  useImperativeHandle(
    ref,
    () => ({
      pintar(pines, puntosPlaza, caja) {
        const cabe = caja.ancho >= ANCHO_MINIMO_PLACAS
        const colocadas = new Map(
          (cabe ? colocarEtiquetas(pines.filter((p) => placas.current.has(p.id)), caja, lados.current) : []).map((e) => [e.id, e])
        )
        for (const [id, placa] of placas.current) {
          const e = colocadas.get(id)
          const linea = lineas.current.get(id)
          placa.style.opacity = e ? '1' : '0'
          if (linea) linea.style.opacity = e ? '1' : '0'
          if (!e) continue
          placa.style.transform = `translate3d(${e.x}px, ${e.y}px, 0) translate(${e.lado === 'izq' ? '-100%' : '0'}, -50%)`
          placa.style.textAlign = e.lado === 'izq' ? 'right' : 'left'
          linea?.setAttribute('points', `${e.pinX},${e.pinY} ${e.x + (e.lado === 'izq' ? 14 : -14)},${e.y} ${e.x},${e.y}`)
        }
        for (const punto of puntosPlaza) {
          const nodo = plazas.current.get(punto.id)
          if (!nodo) continue
          nodo.style.opacity = punto.frente > 0.2 ? '1' : '0'
          nodo.style.transform = `translate3d(${punto.x}px, ${punto.y}px, 0)`
        }
      },
    }),
    []
  )

  return (
    <div
      aria-hidden="true"
      className={clsx('pointer-events-none absolute inset-0 transition-opacity duration-200', atenuada && 'opacity-0')}
    >
      {PLAZAS.map((centro) => {
        const abierto = estadosSesion.find((e) => e.id === centro.id)?.abierto ?? false
        return (
          <div key={centro.id} ref={registrar(plazas, centro.id)} className="absolute left-0 top-0 opacity-0">
            <span
              className={clsx(
                'absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full',
                abierto ? 'bg-semantic-success ring-4 ring-semantic-success/30' : 'border-[1.5px] border-[#9fb4d0]'
              )}
            />
            <span
              className={clsx(
                'absolute top-1 hidden whitespace-nowrap text-[11px] font-semibold [text-shadow:0_0_6px_#000,0_0_3px_#000] md:block',
                // Londres a la izquierda del punto: a la derecha caen el pin del DAX y su linea
                centro.id === 'londres' ? 'right-3' : 'left-3',
                abierto ? 'text-ink' : 'text-ink-muted'
              )}
            >
              {dict.globoSesiones[centro.nombreClave as keyof typeof dict.globoSesiones]}
            </span>
          </div>
        )
      })}

      <svg className="absolute inset-0 size-full overflow-visible" fill="none">
        {MARCADORES.map((m) => (
          <polyline
            key={m.id}
            ref={registrar(lineas, m.id)}
            stroke="rgba(255,255,255,0.34)"
            strokeWidth="1"
            className="opacity-0 transition-opacity duration-200 max-md:hidden"
          />
        ))}
      </svg>

      {MARCADORES.map((m) => {
        const cotizacion = cotizaciones[m.simbolo]
        if (!cotizacion) return null
        const asset = ASSET_BY_PLAIN.get(m.simbolo)
        const delta = formatearDelta(cotizacion.cambio)
        const nombre = dict.globoMarcadores[m.nombreClave as keyof typeof dict.globoMarcadores] ?? m.simbolo
        return (
          <div
            key={m.id}
            ref={registrar(placas, m.id)}
            className="absolute left-0 top-0 whitespace-nowrap rounded-lg bg-canvas/80 px-2.5 py-1 opacity-0 transition-opacity duration-200 max-md:hidden"
          >
            <p className="text-[12px] font-medium leading-tight text-ink-muted">{nombre.split(' · ')[0]}</p>
            <p className="text-[17px] font-semibold leading-tight tabular-nums text-ink">
              {formatPrice(cotizacion.precio, asset?.tv ?? m.simbolo, { currency: asset?.currency ?? false })}
              {delta && (
                <span className="ml-2 text-[12px] font-medium" style={{ color: colorDelta(cotizacion.cambio) ?? undefined }}>
                  {delta}
                </span>
              )}
            </p>
          </div>
        )
      })}
    </div>
  )
}
