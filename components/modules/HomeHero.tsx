'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import { clsx } from 'clsx'
import { Button } from '@/components/ui'
import { HeroGlobe } from '@/components/globe/HeroGlobe'
import type { DatosGlobo } from '@/components/globe/GloboHolografico'
import { HomeFeatures, type NoticiaPreview, type CotizacionPreview, type PivotePreview } from './HomeFeatures'
import { useIntroInicio } from './useIntroInicio'
import { LeyendaGlobo } from '@/components/globe/LeyendaGlobo'
import { estadoSesiones, type EstadoSesion } from '@/lib/globe/sesiones'
import { getDictionary, type Locale } from '@/lib/i18n/get-dictionary'
import { scrollSuaveA } from '@/lib/scroll'
import type { ResultadoSentimiento } from '@/lib/globe/sentimiento'

// Caja del globo: la usan la caja real (cajaRef) y su hueco de destino de la intro (destinoRef),
// que debe ocupar exactamente lo mismo — es el tamaño de reposo dentro de la columna del grid
// (plan 009 B6), no una posicion absoluta: la intro saca a cajaRef del flujo via [data-globo-caja]
// en globals.css (position:absolute, sin importar estas clases) mientras dura, y estas clases
// solo definen el tamaño/posicion de reposo antes y despues de la intro.
const CLASES_CAJA_GLOBO = 'aspect-square w-[88vw] max-w-[420px] lg:w-full lg:max-w-[min(78vh,720px)]'

// Encogimiento del globo con el scroll. Los tres valores viven juntos porque se leen juntos:
// el globo pierde ENCOGIMIENTO_MAX de escala a lo largo de ZONA_ENCOGIMIENTO pantallas de
// scroll, con el progreso amortiguado a K_ENCOGIMIENTO.
const ENCOGIMIENTO_MAX = 0.32
const ZONA_ENCOGIMIENTO = 0.85
// Misma constante de amortiguacion que useIntroInicio.ts: las dos fases del mismo gesto
// (encogerse durante la intro y seguir encogiendose despues) deben sentirse del mismo material.
const K_ENCOGIMIENTO = 9

// Deliberadamente la MISMA curva que useIntroInicio.ts, duplicada en vez de compartida porque
// exportar un easing de un hook de intro para que lo use su propio consumidor acoplaba dos cosas
// que solo comparten este valor. Si una cambia, la otra tiene que cambiar con ella: son el
// principio y el final de un unico movimiento continuo.
// easeOutQuint = --ease-out de globals.css. Aqui vivia un easeInOutCubic, copiado de la intro
// para "unificar la curva del gesto" — pero la curva de la intro era justamente la equivocada:
// su fase ease-in inicial hacia que el globo pareciera trabado y despues saltara. Unificar
// estaba bien; el error fue unificar sobre la curva mala.
function suaveSalida(t: number): number {
  return 1 - Math.pow(1 - t, 2)
}

interface HomeHeroProps {
  locale: Locale
  noticiasPreview: NoticiaPreview[]
  cotizacionesPreview: CotizacionPreview[]
  pivotePreview: PivotePreview | null
  cotizacionesGlobo: Record<string, { precio: number; cambio: number | null }>
  riesgo: ResultadoSentimiento | null
}

export function HomeHero({
  locale,
  noticiasPreview,
  cotizacionesPreview,
  pivotePreview,
  cotizacionesGlobo,
  riesgo,
}: HomeHeroProps) {
  const dict = getDictionary(locale).home
  // El texto espera a que el globo avise que esta listo (o a su propio timeout de 2s si WebGL
  // tarda/falla) para que ambos arranquen su secuencia de entrada juntos, en vez de que el
  // texto aparezca mientras el canvas todavia esta cargando.
  const [listo, setListo] = useState(false)
  // Estado de sesiones del mercado (plan 009 §2): se recalcula cada 30s, no en cada frame — es
  // la hora, no algo que necesite 60fps. Arranca vacio (nada de Date.now() en el render, la
  // regla react-hooks/purity) y se llena en un efecto, despues de montar.
  const [estadosSesion, setEstadosSesion] = useState<EstadoSesion[]>([])
  const [horaUtc, setHoraUtc] = useState('')
  useEffect(() => {
    const actualizar = () => {
      const ahora = new Date()
      setEstadosSesion(estadoSesiones(ahora))
      setHoraUtc(ahora.toISOString().slice(11, 16))
    }
    actualizar()
    const id = setInterval(actualizar, 30_000)
    return () => clearInterval(id)
  }, [])

  // Encogimiento del globo con el scroll: muta el estilo via ref (nunca state), igual que el
  // resto de las animaciones de components/globe/* — evita re-renderizar HomeHero 60 veces
  // por segundo solo para escalar un div.
  const globoEscalaRef = useRef<HTMLDivElement>(null)

  // Intro de primera carga (ver useIntroInicio.ts y el bloque "Intro" de globals.css)
  const pistaRef = useRef<HTMLDivElement>(null)
  const cajaRef = useRef<HTMLDivElement>(null)
  const destinoRef = useRef<HTMLDivElement>(null)
  const textoRef = useRef<HTMLDivElement>(null)
  const tituloRef = useRef<HTMLHeadingElement>(null)
  const refsIntro = useMemo(
    () => ({ pista: pistaRef, caja: cajaRef, destino: destinoRef, texto: textoRef, titulo: tituloRef }),
    []
  )
  useIntroInicio(refsIntro)

  useEffect(() => {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reducedMotion) return

    // window.innerHeight cambia en movil cuando la barra del navegador se esconde/muestra AL
    // HACER SCROLL — no es un resize real. Leerlo en cada tick de scroll (como antes) hacia que
    // la escala del globo saltara sola. Se mide una vez y solo se vuelve a medir si el ANCHO
    // cambia de verdad (giro de pantalla, cambio de ventana) — plan 009 B12.
    let alturaRef = window.visualViewport?.height ?? window.innerHeight ?? 800
    let anchoAnterior = window.innerWidth

    const html = document.documentElement

    // Progreso amortiguado, no el scrollY crudo. La intro (useIntroInicio.ts) ya suaviza SU
    // progreso con este mismo lerp y por el motivo documentado alli: una rueda de raton a saltos
    // de 100px tiene que verse continua. El encogimiento no lo hacia, asi que el MISMO gesto
    // (seguir bajando) se sentia sedoso durante la intro y escalonado en el instante en que la
    // intro terminaba y este efecto tomaba el relevo. Misma K que la intro (9) a proposito: el
    // traspaso no debe notarse como un cambio de material.
    let objetivo = 0
    let actual = 0
    let raf = 0
    let ultimoFrame = 0
    let ultimaEscala = Number.NaN

    const leer = () => {
      // Durante la intro el tamaño/posicion del globo los lleva useIntroInicio (transform en
      // cajaRef, que es el PADRE de globoEscalaRef: las dos escalas se multiplicarian).
      if (html.dataset.intro === 'activo') return 0
      return Math.min(1, Math.max(0, window.scrollY / (alturaRef * ZONA_ENCOGIMIENTO)))
    }

    const escribir = () => {
      // Misma curva que la intro (easeOutQuint), que es la que hace que el encogimiento responda
      // al scroll desde el primer pixel y asiente al final en vez de pegar un tiron por el medio.
      const q = suaveSalida(actual)
      const escala = 1 - q * ENCOGIMIENTO_MAX
      // Write-gating (patron F5): durante toda la intro esto vale 1 invariablemente, y sin la
      // guarda se escribia el mismo transform en cada tick de scroll. Redondeado a 4 decimales
      // para no reescribir por diferencias sub-pixel que el compositor no puede mostrar.
      const redondeada = Math.round(escala * 1e4) / 1e4
      if (redondeada === ultimaEscala) return
      ultimaEscala = redondeada
      if (globoEscalaRef.current) globoEscalaRef.current.style.transform = `scale(${redondeada})`
    }

    const frame = (ahora: number) => {
      raf = 0
      const dt = ultimoFrame ? Math.min(0.1, (ahora - ultimoFrame) / 1000) : 1 / 60
      ultimoFrame = ahora
      actual += (objetivo - actual) * (1 - Math.exp(-dt * K_ENCOGIMIENTO))
      if (Math.abs(objetivo - actual) < 0.0005) actual = objetivo
      escribir()
      if (actual !== objetivo) raf = requestAnimationFrame(frame)
      else ultimoFrame = 0
    }

    // Flanco de salida de la intro: el traspaso NO se anima.
    let introPrevia = html.dataset.intro === 'activo'

    const pedir = () => {
      const introAhora = html.dataset.intro === 'activo'
      const esTraspaso = introPrevia && !introAhora
      introPrevia = introAhora
      objetivo = leer()

      if (esTraspaso) {
        // Durante la intro `actual` esta forzado a 0, asi que al terminar el objetivo salta de
        // golpe a lo que diga el scroll ya consumido. Amortiguar ESO era un segundo cambio de
        // tamaño justo despues del zoom —exactamente lo que se veia como "cambia de tamaño al
        // terminar"—: el usuario ya hizo ese scroll, no hay nada que comunicarle. Se asienta en
        // el mismo frame y la amortiguacion se reserva para el scroll que venga despues.
        actual = objetivo
        ultimoFrame = 0
        escribir()
        return
      }

      if (!raf) raf = requestAnimationFrame(frame)
    }

    const onResize = () => {
      if (window.innerWidth === anchoAnterior) return
      anchoAnterior = window.innerWidth
      alturaRef = window.visualViewport?.height ?? window.innerHeight ?? 800
      pedir()
    }

    // Arranque sin animar: si el navegador restauro el scroll a mitad de pagina, el globo debe
    // aparecer ya en su escala, no viajar hasta ella (mismo criterio que useIntroInicio.ts).
    objetivo = actual = leer()
    escribir()

    window.addEventListener('scroll', pedir, { passive: true })
    window.addEventListener('resize', onResize)
    // `data-intro` se REMUEVE de <html> al terminar la intro, y eso no es un evento de scroll:
    // sin observarlo, el encogimiento se quedaba con el 0 de la era intro hasta que el usuario
    // volviera a mover la rueda. Mismo idiom que GloboHolografico.tsx para el pausado del giro.
    // El callback de MutationObserver es un microtask, asi que corre DESPUES de que completar()
    // haya hecho las dos cosas (quitar el atributo y descontar la pista con scrollTo): aqui
    // scrollY ya es el valor corregido. Si corriera entre ambas leeria scrollY ~= recorrido,
    // pediria encogimiento completo y el globo daria un tiron antes de volver.
    const observador = new MutationObserver(pedir)
    observador.observe(html, { attributes: true, attributeFilter: ['data-intro'] })

    return () => {
      window.removeEventListener('scroll', pedir)
      window.removeEventListener('resize', onResize)
      observador.disconnect()
      if (raf) cancelAnimationFrame(raf)
    }
  }, [])

  // "Ver mas": scroll animado (lib/scroll.ts) con destino recalculado en vivo, en vez del
  // <a href="#..."> nativo — en Windows con "reducir movimiento" activado (muy comun sin que el
  // usuario lo sepa) el catch-all de globals.css vuelve el scroll nativo instantaneo (plan 009
  // B1). preventDefault() evita que el navegador agregue el hash a la URL de entrada (B11); sin
  // JS, el enlace nativo sigue funcionando igual.
  const irAFeatures = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // "Ver más" lleva a donde empiezan los artículos (Últimas noticias); si esa sección no existe
    // (por ejemplo, página sin noticias), cae al panel de la terminal.
    const destino = document.getElementById('ultimas-noticias') ?? document.getElementById('lo-que-hay-dentro')
    if (!destino) return
    e.preventDefault()
    scrollSuaveA(destino, {
      onTerminar: () => destino.querySelector<HTMLElement>('a')?.focus({ preventScroll: true }),
    })
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }

  const datosGlobo: DatosGlobo = { cotizacionesPines: cotizacionesGlobo }

  // Linea de contexto de la intro: la hora y que plazas estan abiertas, con datos reales.
  const abierta = (id: string) => (estadosSesion.find((e) => e.id === id)?.abierto ? dict.globoPlazaAbierta : dict.globoPlazaCerrada)
  const contextoIntro = horaUtc && `${horaUtc} UTC · Wall Street ${abierta('nuevayork')}, ${dict.globoSesiones.londres} ${abierta('londres')}`

  return (
    // overflow-clip (no -hidden): durante la intro la escena queda `position:sticky` (useIntroInicio.ts) y
    // overflow:hidden convertiria a esta seccion en el contenedor de scroll del sticky, rompiendolo.
    <section className="relative isolate overflow-clip bg-canvas" aria-label={dict.heroSectionAria}>
      {/* Difuminado hacia la siguiente seccion */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 z-[1] h-[140px] bg-gradient-to-b from-transparent to-[var(--canvas)] md:h-[220px]" />

      {/* Intro de primera carga (useIntroInicio.ts): la pista da el recorrido de scroll
          (espaciador) mientras la escena queda sticky, asi el globo puede ocupar la pantalla
          completa al entrar y encogerse hasta su sitio real (destinoRef, dentro del grid de
          abajo) a medida que se hace scroll. flow-root evita que el padding-top de la zona util
          se escape de la escena sticky. Sin intro (segunda visita, reduced-motion) pistaRef y la
          escena son divs normales, sin efecto. */}
      <div ref={pistaRef} data-intro-pista>
        <div data-intro-escena className="relative flow-root">
          {/* Grid de 2 columnas en vez de dos bloques `position:absolute` independientes (plan 009
              B6): a 1280-1366px el texto (antes max-w-2xl desde la izquierda) y el globo (antes
              left-60%) llegaban a solaparse — con columnas de verdad eso es estructuralmente
              imposible. De paso se borra el truco de `pointer-events-none` en el texto: sin
              superposicion, no hace falta "agujerear" el texto para que el arrastre del globo
              llegue. mt- en vez de pt- (containing block de un absoluto = padding box del
              ancestro): ya no aplica aqui porque nada adentro es `absolute` por clase (cajaRef lo
              es solo durante la intro, via [data-globo-caja] en globals.css) — se mantiene el
              mismo override a --header-h-real para no regresar al numero fijo. */}
          <div className="relative z-10 mx-auto grid min-h-[calc(100svh_-_var(--header-h-real,var(--header-height)))] max-w-[1320px] grid-cols-1 items-center gap-8 px-6 pb-12 pt-[var(--header-h-real,var(--header-height))] lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-10 lg:px-10 lg:pb-0">
            <div className="order-2 flex flex-col items-center text-center lg:order-1 lg:items-start lg:text-left">
              {/* textoRef se traslada como bloque durante la intro (useIntroInicio.ts mide
                  tituloRef adentro para calcular ese desplazamiento) */}
              <div ref={textoRef} data-intro-texto>
                {/* Chip "en vivo": chrome neutro de vidrio — el cian se reserva para el globo y las
                    tarjetas de abajo, no compite por atencion con el titular. */}
                <p
                  className={clsx(
                    'mb-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 font-mono text-micro uppercase tracking-[0.1em] text-ink-muted',
                    listo ? 'hero-fade-up' : 'opacity-0'
                  )}
                  style={listo ? { animationDelay: '0ms' } : undefined}
                >
                  <span className="splash-mark size-1.5 rounded-full bg-semantic-success" aria-hidden="true" />
                  {dict.heroLiveKicker}
                </p>
                {/* display-xl (85px) partia el titulo en una palabra por linea en esta columna —
                    display-lg (62px) es el techo ahora. tracking mas cerrado: sensacion mas bold.
                    lg:w-fit: useIntroInicio.ts mide el ancho real del h1 para centrarlo durante la
                    intro — sin esto mediria el ancho de la columna entera, no el del texto. */}
                <div className="relative lg:w-fit">
                  <h1
                    ref={tituloRef}
                    className={clsx(
                      'text-display-lg-mobile font-bold tracking-[-0.02em] text-ink sm:text-display-lg lg:w-fit',
                      listo ? 'hero-fade-up' : 'opacity-0'
                    )}
                    style={listo ? { animationDelay: '100ms' } : undefined}
                  >
                    <span className="block">{dict.heroTitleLine1}</span>
                    <span className="block">{dict.heroTitleLine2}</span>
                  </h1>
                  <p data-intro-solo className="absolute left-1/2 top-full mt-4 w-max max-w-[92vw] -translate-x-1/2 text-center text-[15px] text-ink-muted" style={{ opacity: 'var(--intro-cue, 1)' }}>
                    {contextoIntro}
                  </p>
                </div>
                {/* data-intro-resto (y el de mas abajo): durante la intro esto queda en opacity:0
                    hasta el ultimo tramo del scroll (ver --intro-resto en globals.css/useIntroInicio.ts)
                    — viaja pegado a textoRef asi que se traslada junto con el titulo, pero no se ve
                    hasta que el titulo ya esta cerca de su posicion final. Sin este wrapper (bug real
                    encontrado al verificar visualmente la intro con Playwright) aparecia de entrada,
                    superpuesto al globo a pantalla completa y al titulo gigante. */}
                <div data-intro-resto>
                  <p className={clsx('mt-5 max-w-md text-body text-on-surface-variant', listo ? 'hero-fade-up' : 'opacity-0')} style={listo ? { animationDelay: '220ms' } : undefined}>
                    {dict.heroLead}
                  </p>
                </div>
              </div>

              <div data-intro-resto>
                <div
                  className={clsx('mt-7 flex flex-wrap justify-center gap-3 lg:justify-start', listo ? 'hero-fade-up' : 'opacity-0')}
                  style={listo ? { animationDelay: '460ms' } : undefined}
                >
                  <Button variant="primary" size="lg" className="whitespace-nowrap" asChild>
                    <Link href="/articulos">{dict.heroCtaPrimary}</Link>
                  </Button>
                  <Button variant="secondary" size="lg" className="whitespace-nowrap" asChild>
                    <a href="#ultimas-noticias" onClick={irAFeatures}>
                      {dict.heroCtaMore}
                    </a>
                  </Button>
                </div>
              </div>
            </div>

            {/* Techo un poco mas chico que antes (780px/82vh -> 720px/78vh): con columnas reales ya
                no hace falta exprimir el maximo posible para "llenar" el lado derecho. destinoRef
                reserva el espacio de esta columna con las mismas clases que la caja real
                (CLASES_CAJA_GLOBO): durante la intro cajaRef sale del flujo normal (position:
                absolute via [data-globo-caja] en globals.css) para ocupar la pantalla, y
                destinoRef sostiene el hueco para que nada salte de lugar al terminar. */}
            <div className="order-1 flex flex-col items-center gap-3 lg:order-2">
              <div ref={destinoRef} data-globo-destino aria-hidden="true" className={clsx(CLASES_CAJA_GLOBO, 'invisible pointer-events-none')} />
              <div ref={cajaRef} data-globo-caja className={CLASES_CAJA_GLOBO}>
                <div ref={globoEscalaRef} className="relative size-full" style={{ willChange: 'transform' }}>
                  {/* Atmosfera: el globo ocupa el 62% de la caja, el halo nace en su borde y se apaga en r*1.17 */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 -z-10"
                    style={{ background: 'radial-gradient(circle closest-side, transparent 60%, color-mix(in srgb, var(--accent-cyan) 34%, transparent) 62.3%, transparent 73%)' }}
                  />
                  <HeroGlobe datos={datosGlobo} ariaLabel={dict.globeAria} locale={locale} estadosSesion={estadosSesion} onReady={() => setListo(true)} />
                </div>
              </div>
              {/* Debajo de la intro, con el resto del texto secundario (data-intro-resto): la leyenda
                  no tiene sentido mientras el globo todavia esta a pantalla completa. */}
              {/* El margen negativo recupera el aire que la caja deja bajo el globo (62% de su alto) */}
              <div data-intro-resto className="flex w-full justify-center lg:-mt-16">
                <LeyendaGlobo estados={estadosSesion} riesgo={riesgo} locale={locale} />
              </div>
            </div>
          </div>
        </div>
        <div data-intro-espaciador aria-hidden="true" />
      </div>

      {/* Pista "desliza para explorar": solo existe durante la intro (data-intro-solo) */}
      <div
        data-intro-solo
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center bg-gradient-to-t from-canvas to-transparent pb-6 pt-16"
        style={{ opacity: 'var(--intro-cue, 1)' }}
      >
        <button
          type="button"
          onClick={() => {
            const espaciador = pistaRef.current?.querySelector<HTMLElement>('[data-intro-espaciador]')
            window.scrollTo({ top: espaciador?.offsetHeight || window.innerHeight, behavior: 'smooth' })
          }}
          className={clsx(
            'pointer-events-auto flex flex-col items-center gap-1.5 rounded-full px-4 py-2 font-mono text-micro uppercase tracking-[0.14em] text-ink-muted transition-colors hover:text-accent-cyan',
            listo ? 'hero-fade-up' : 'opacity-0'
          )}
          style={listo ? { animationDelay: '700ms' } : undefined}
        >
          {dict.introScrollHint}
          <svg className="intro-cue-flecha" width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path d="M6 9l6 6 6-6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {/* Tarjetas de "Lo que hay dentro", ahora dentro de la misma seccion del globo (sin
          titulo ni CTA aparte — se pidio quitarlos) en vez de una seccion propia debajo. Sin
          padding horizontal aca: HomeFeatures ya trae su propio section-container (16/20px +
          max-w-1200), duplicarlo sumaria padding de mas en mobile. */}
      <div className="relative z-10 pb-16 pt-4 md:pb-24">
        <HomeFeatures locale={locale} noticiasPreview={noticiasPreview} cotizacionesPreview={cotizacionesPreview} pivotePreview={pivotePreview} />
      </div>
    </section>
  )
}
