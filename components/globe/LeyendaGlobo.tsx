'use client'

import { clsx } from 'clsx'
import type { EstadoSesion } from '@/lib/globe/sesiones'
import type { ResultadoSentimiento } from '@/lib/globe/sentimiento'
import { getDictionary, type Locale } from '@/lib/i18n/get-dictionary'

// Franja bajo el globo: las tres plazas que marcan el dia (Asia, Europa, America) y la lectura
// global de riesgo, en columnas sobre una linea fina.
const PLAZAS = ['sidney', 'londres', 'nuevayork'] as const

function formatearMinutos(min: number): string {
  if (min < 60) return `${min} min`
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`
}

interface LeyendaGloboProps {
  estados: EstadoSesion[]
  riesgo: ResultadoSentimiento | null
  locale: Locale
}

export function LeyendaGlobo({ estados, riesgo, locale }: LeyendaGloboProps) {
  const dict = getDictionary(locale).home
  if (estados.length === 0) return null

  const columnas: { id: string; nombre: string; valor: string; clase: string }[] = PLAZAS.flatMap((id) => {
    const estado = estados.find((e) => e.id === id)
    if (!estado) return []
    const plantilla = estado.abierto ? dict.globoSesionCierra : dict.globoSesionAbre
    const valor =
      estado.minutosProximoCambio == null
        ? dict.globoSesionCerradaCorta
        : plantilla.replace('{tiempo}', formatearMinutos(estado.minutosProximoCambio).replace(/ /g, '\u00a0'))
    return [{ id, nombre: dict.globoSesiones[id], valor, clase: estado.abierto ? 'text-semantic-success' : 'text-ink-muted' }]
  })

  if (riesgo) {
    const [texto, clase] =
      riesgo.clasificacion === 'RISK-ON'
        ? [`${dict.globoRiskOn} ▲`, 'text-semantic-success']
        : riesgo.clasificacion === 'RISK-OFF'
          ? [`${dict.globoRiskOff} ▼`, 'text-semantic-danger']
          : [dict.globoRiskNeutral, 'text-ink']
    columnas.push({ id: 'riesgo', nombre: dict.globoRiesgoEtiqueta, valor: texto, clase })
  }

  return (
    <dl data-leyenda-globo className="grid w-full max-w-[576px] grid-cols-4 border-t border-white/10 pt-3 text-center">
      {columnas.map((c) => (
        <div key={c.id}>
          <dt className="text-[12px] font-medium text-ink-muted">{c.nombre}</dt>
          <dd className={clsx('mt-1 text-[13px] font-semibold tabular-nums sm:text-[15px]', c.clase)}>{c.valor}</dd>
        </div>
      ))}
    </dl>
  )
}
