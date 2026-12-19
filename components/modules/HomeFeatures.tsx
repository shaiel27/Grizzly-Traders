'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { clsx } from 'clsx'
import { isWeekendNoise } from '@/lib/calendar-events'
import { FearGreedGauge } from '@/components/ui/FearGreedGauge'
import { getDictionary, type Locale } from '@/lib/i18n/get-dictionary'

export interface NoticiaPreview {
  titulo: string
  href: string
  sentimientoLabel: string
  sentimientoClase: string
  fecha: string
}

export interface CotizacionPreview {
  simbolo: string
  label: string
  precio: number
  cambio: number | null
  moneda: boolean
}

export interface PivotePreview {
  s3: number
  s2: number
  s1: number
  pivot: number
  r1: number
  r2: number
  r3: number
  precioActual: number
}

interface HomeFeaturesProps {
  locale: Locale
  noticiasPreview: NoticiaPreview[]
  cotizacionesPreview: CotizacionPreview[]
  pivotePreview: PivotePreview | null
}

interface EventoCalendario {
  event_date: string
  event_timestamp: string | null
  currency: string
  impact: string
  title: string
}

// Cada bloque es clicable entero: el enlace vive en su título y se estira con after:inset-0 (patrón de enlace extendido,
// para no anidar un <a> dentro de otro); los enlaces de dentro se elevan con z-10.
function Bloque({ href, title, body, className, delay, visible, children }: { href: string; title: string; body: string; className?: string; delay: number; visible: boolean; children: React.ReactNode }) {
  return (
    <section className={clsx('group relative flex min-w-0 flex-col', visible ? 'hero-fade-up' : 'opacity-0', className)} style={visible ? { animationDelay: `${delay}ms` } : undefined}>
      <header className="mb-6">
        <h3 className="text-[15px] font-semibold text-ink">
          <Link href={href} className="underline decoration-transparent decoration-1 underline-offset-[6px] transition-colors after:absolute after:inset-0 after:content-[''] group-hover:decoration-accent-cyan">
            {title}
          </Link>
        </h3>
        <p className="mt-1 max-w-[52ch] text-[13px] leading-relaxed text-ink-subtle">{body}</p>
      </header>
      {children}
    </section>
  )
}

// --- Noticias: la más reciente como titular de portada y las dos siguientes debajo ---
function NoticiasPortada({ items }: { items: NoticiaPreview[] }) {
  const [principal, ...resto] = items
  if (!principal) return null

  const meta = (item: NoticiaPreview) => (
    <span className="flex items-center gap-2.5 text-[12px] text-ink-subtle">
      <span className={clsx('rounded-full border px-2 py-0.5 text-[11px] font-medium', item.sentimientoClase)}>{item.sentimientoLabel}</span>
      {item.fecha}
    </span>
  )

  return (
    <div className="relative z-10 flex flex-col">
      <Link href={principal.href} className="group/nota block">
        <p className="line-clamp-4 text-balance font-serif text-[26px] font-semibold leading-[1.18] tracking-[-0.01em] text-ink transition-colors group-hover/nota:text-accent-cyan-soft sm:text-[34px]">
          {principal.titulo}
        </p>
        <span className="mt-4 block">{meta(principal)}</span>
      </Link>
      {resto.length > 0 && (
        <ul className="mt-6 divide-y divide-white/10 border-t border-white/10">
          {resto.map((item) => (
            <li key={item.href}>
              <Link href={item.href} className="group/nota flex flex-col gap-2 py-4">
                <p className="line-clamp-2 font-serif text-[17px] leading-snug text-on-surface transition-colors group-hover/nota:text-accent-cyan-soft">{item.titulo}</p>
                {meta(item)}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

// --- Mercados: BTC, oro y S&P 500 del snapshot del ticker ---
function MercadosFilas({ items, locale }: { items: CotizacionPreview[]; locale: Locale }) {
  if (items.length === 0) return null
  const numberLocale = locale === 'en' ? 'en-US' : 'es-ES'

  return (
    <ul className="flex flex-1 flex-col divide-y divide-white/10 border-y border-white/10">
      {items.map((q) => {
        const positivo = (q.cambio ?? 0) >= 0
        return (
          <li key={q.simbolo} className="flex flex-1 items-center gap-3 py-5">
            <span className="text-[13px] font-medium text-ink-muted">{q.label}</span>
            <span className="ml-auto text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-ink sm:text-[32px]">
              {q.moneda ? '$' : ''}
              {q.precio.toLocaleString(numberLocale, { maximumFractionDigits: q.precio > 100 ? 0 : 2 })}
            </span>
            <span className={clsx('w-[4.75rem] shrink-0 text-right text-[13px] font-medium tabular-nums', positivo ? 'text-semantic-success' : 'text-semantic-danger')}>
              {q.cambio == null ? '—' : `${positivo ? '▲' : '▼'} ${Math.abs(q.cambio).toFixed(2)}%`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

// --- Puntos pivote: regla S3..R3 de BTC con el precio actual. Los niveles van equiespaciados (para que
// las cifras nunca se pisen) y el precio se interpola entre los dos niveles que lo encierran.
function PivoteRegla({ datos, locale }: { datos: PivotePreview; locale: Locale }) {
  // locale explícito, no `undefined`: el del servidor y el del navegador difieren y React descarta el árbol
  // por mismatch de hidratación (plan 009).
  const numberLocale = locale === 'en' ? 'en-US' : 'es-ES'
  const formato = (v: number) => v.toLocaleString(numberLocale, { maximumFractionDigits: v > 100 ? 0 : 2 })
  const niveles = [
    ['S3', datos.s3],
    ['S2', datos.s2],
    ['S1', datos.s1],
    ['P', datos.pivot],
    ['R1', datos.r1],
    ['R2', datos.r2],
    ['R3', datos.r3],
  ] as const
  const precio = datos.precioActual
  const tramo = niveles.findIndex(([, v]) => precio < v)
  const indice =
    tramo === 0 ? 0 : tramo === -1 ? niveles.length - 1 : tramo - 1 + (precio - niveles[tramo - 1][1]) / (niveles[tramo][1] - niveles[tramo - 1][1] || 1)
  const posicion = (indice / (niveles.length - 1)) * 100

  return (
    <div className="px-5 sm:px-6">
      <div className="relative h-[104px]">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-[52px] h-0.5 rounded-full"
          style={{ background: 'linear-gradient(90deg, var(--semantic-danger), var(--hairline) 42%, var(--hairline) 58%, var(--semantic-success))' }}
        />
        <div className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-1" style={{ left: `${posicion}%` }}>
          <span className="whitespace-nowrap text-[13px] font-semibold tabular-nums text-accent-cyan">BTC ${formato(precio)}</span>
          <span aria-hidden="true" className="h-[24px] w-px bg-accent-cyan" />
          <span aria-hidden="true" className="size-2.5 rounded-full bg-accent-cyan ring-4 ring-accent-cyan/20" />
        </div>
        <ol>
          {niveles.map(([label, valor], i) => (
            <li key={label} className="absolute top-[46px] flex -translate-x-1/2 flex-col items-center" style={{ left: `${(i / (niveles.length - 1)) * 100}%` }}>
              <span aria-hidden="true" className="h-3.5 w-px bg-white/30" />
              <span className={clsx('mt-2 text-[12px] font-semibold', label === 'P' ? 'text-ink' : label[0] === 'R' ? 'text-semantic-success' : 'text-semantic-danger')}>{label}</span>
              <span className="text-[10px] tabular-nums text-ink-subtle sm:text-[12px]">{formato(valor)}</span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

// --- Vista previa: Calendario económico — proximo evento mas importante con cuenta atras ---
// Se pide aparte (no en page.tsx con el resto): si /api/forex-calendar falla esta tarjeta sola
// se queda sin vista previa, el resto de la home no se entera. Misma fuente que ForexCalendar.tsx
// (tabla `economic_events` en Supabase, sincronizada por el automatismo n8n/ForexFactory) — ya
// no depende de Finnhub (rate-limited) como antes.
// Solo alto impacto dejaba la tarjeta vacia buena parte de la semana (el feed trae ~5 eventos
// altos por semana y suelen concentrarse en los primeros dias): se elige el mas importante que
// quede por delante y se muestra su nivel, para no presentar uno menor como si fuera clave.
const RANGO_IMPACTO: Record<string, number> = { high: 0, medium: 1, low: 2 }

const IMPACTO_CLASE: Record<string, string> = {
  high: 'text-semantic-danger',
  medium: 'text-gradient-orange',
  low: 'text-ink-subtle',
}

function CalendarioPreview({ locale }: { locale: Locale }) {
  const dict = getDictionary(locale)
  // undefined = cargando o fallo de red (no se muestra nada); null = cargado y sin eventos pendientes
  const [evento, setEvento] = useState<EventoCalendario | null | undefined>(undefined)
  const [faltan, setFaltan] = useState('')

  useEffect(() => {
    let cancelado = false
    fetch('/api/forex-calendar')
      .then((r) => {
        if (!r.ok) throw new Error(`forex-calendar ${r.status}`)
        return r.json()
      })
      .then((body: { data?: EventoCalendario[] }) => {
        if (cancelado) return
        const ahora = Date.now()
        // Sin feriados ni avisos de fin de semana (p. ej. el cambio de horario): lib/calendar-events.ts
        const proximo = (body.data ?? [])
          .filter(
            (e) =>
              e.event_timestamp &&
              new Date(e.event_timestamp).getTime() > ahora &&
              e.impact !== 'holiday' &&
              !isWeekendNoise({ event_date: e.event_date, event_timestamp: e.event_timestamp, impact: e.impact, is_all_day: false })
          )
          .sort(
            (a, b) =>
              (RANGO_IMPACTO[a.impact] ?? 3) - (RANGO_IMPACTO[b.impact] ?? 3) ||
              (a.event_timestamp as string).localeCompare(b.event_timestamp as string)
          )[0]
        setEvento(proximo ?? null)
      })
      .catch(() => {})
    return () => {
      cancelado = true
    }
  }, [])

  useEffect(() => {
    if (!evento?.event_timestamp) return
    const timestamp = evento.event_timestamp
    const actualizar = () => {
      const ms = new Date(timestamp).getTime() - Date.now()
      if (ms <= 0) {
        setFaltan('00:00:00')
        return
      }
      const d = Math.floor(ms / 86_400_000)
      const h = Math.floor((ms % 86_400_000) / 3_600_000)
      const m = Math.floor((ms % 3_600_000) / 60_000)
      const s = Math.floor((ms % 60_000) / 1_000)
      const reloj = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      setFaltan(d > 0 ? `${d}d ${reloj}` : reloj)
    }
    actualizar()
    const id = setInterval(actualizar, 1000)
    return () => clearInterval(id)
  }, [evento])

  if (evento === undefined) return null

  if (evento === null) {
    return <p className="flex h-full items-center text-body-sm text-ink-subtle">{dict.features.calendar.noUpcoming}</p>
  }

  const impactoLabel =
    evento.impact === 'high'
      ? dict.calendar.impactHigh
      : evento.impact === 'medium'
        ? dict.calendar.impactMedium
        : dict.calendar.impactLow

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[44px] font-light leading-none tracking-[-0.03em] tabular-nums text-ink sm:text-[56px]">{faltan}</p>
      <p className="font-serif text-[19px] leading-snug text-on-surface">{evento.title}</p>
      <p className="flex items-center gap-2.5 text-[12px] font-medium">
        <span className="rounded-xs bg-surface-2 px-1.5 py-0.5 text-ink-muted">{evento.currency}</span>
        <span className={IMPACTO_CLASE[evento.impact] ?? 'text-ink-subtle'}>{impactoLabel}</span>
      </p>
    </div>
  )
}

export function HomeFeatures({ locale, noticiasPreview, cotizacionesPreview, pivotePreview }: HomeFeaturesProps) {
  const dict = getDictionary(locale)
  const { features } = dict
  const sectionRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const el = sectionRef.current
    if (!el || typeof IntersectionObserver === 'undefined') {
      setVisible(true)
      return
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setVisible(true)
          observer.disconnect()
        }
      },
      { threshold: 0.1 }
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  return (
    <div id="lo-que-hay-dentro" ref={sectionRef} className="scroll-mt-[var(--header-scroll-offset)]">
      <div className="section-container">
        <div className="grid gap-x-16 gap-y-16 lg:grid-cols-12">
          <Bloque href="/articulos" title={features.news.title} body={features.news.body} className="lg:col-span-7" delay={0} visible={visible}>
            <NoticiasPortada items={noticiasPreview} />
          </Bloque>
          <Bloque href="/markets" title={features.markets.title} body={features.markets.body} className="lg:col-span-5" delay={80} visible={visible}>
            <MercadosFilas items={cotizacionesPreview} locale={locale} />
          </Bloque>

          {pivotePreview && (
            <Bloque href="/pivot-points" title={features.pivots.title} body={features.pivots.body} className="border-t border-white/10 pt-10 lg:col-span-12" delay={160} visible={visible}>
              <PivoteRegla datos={pivotePreview} locale={locale} />
            </Bloque>
          )}

          <Bloque href="/calendario" title={features.calendar.title} body={features.calendar.body} className="border-t border-white/10 pt-10 lg:col-span-5" delay={240} visible={visible}>
            <CalendarioPreview locale={locale} />
          </Bloque>

          {/* Miedo y codicia: cripto (alternative.me) y bolsa (cálculo propio). Se carga en el cliente y, si una fuente falla, esa regla no se muestra. */}
          <div className="border-t border-white/10 pt-10 lg:col-span-7">
            <h3 className="mb-6 text-[15px] font-semibold text-ink">{dict.fearGreed.homeHeading}</h3>
            <div className="flex flex-col gap-8">
              <FearGreedGauge kind="crypto" compact />
              <FearGreedGauge kind="stocks" compact />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
