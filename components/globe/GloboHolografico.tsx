'use client'

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { clsx } from 'clsx'
import * as THREE from 'three'
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber'
import { PerformanceMonitor } from '@react-three/drei'
import { planetaVertexShader, planetaFragmentShader } from './shaders'
import { useArrastreGlobo, type EstadoArrastreGlobo } from './useArrastreGlobo'
import { PinesActivos } from './PinesActivos'
import { EtiquetasGlobo, PLAZAS, type PintorEtiquetas } from './EtiquetasGlobo'
import { TarjetaActivo, precargarNoticias, type PosicionPin } from './TarjetaActivo'
import { gradosARadianes, latLonAVector3 } from '@/lib/globe/geo'
import type { PinProyectado } from '@/lib/globe/etiquetas'
import { MARCADORES, simboloNoticias } from '@/lib/globe/marcadores'
import type { EstadoSesion } from '@/lib/globe/sesiones'
import { puntoSubsolar } from '@/lib/globe/sol'
import { getDictionary, type Locale } from '@/lib/i18n/get-dictionary'
import type { MutableRefObject, RefObject } from 'react'

// Distancia de camara: con fov 42 el globo (radio 1) ocupa el 62% de la caja, y el margen que
// queda es para las etiquetas. HeroGlobe.tsx (R_SILUETA) depende de este numero.
const CAMARA_Z = 4.3
const RADIO_EN_CAJA = Math.tan(Math.asin(1 / CAMARA_Z)) / Math.tan(gradosARadianes(21)) / 2

export interface DatosGlobo {
  // Precio + variacion del dia por simbolo, para las etiquetas y las tarjetas de los pines.
  cotizacionesPines: Record<string, { precio: number; cambio: number | null }>
}

interface GloboHolograficoProps {
  datos: DatosGlobo
  reducedMotion: boolean
  ariaLabel: string
  locale: Locale
  estadosSesion: EstadoSesion[]
  onReady?: () => void
  onContextLost?: () => void
}

interface EscenaProps {
  datos: DatosGlobo
  reducedMotion: boolean
  onReady?: () => void
  estadoArrastreRef: RefObject<EstadoArrastreGlobo>
  stepArrastre: (dt: number) => void
  hitsRef: RefObject<Map<string, THREE.Object3D>>
  toqueClienteRef: MutableRefObject<{ x: number; y: number } | null>
  hoverClienteRef: MutableRefObject<{ x: number; y: number } | null>
  seleccionId: string | null
  resaltadoId: string | null
  onSeleccionar: (id: string | null) => void
  onResaltar: (id: string | null) => void
  posicionPinRef: MutableRefObject<PosicionPin>
  registrarHit: (id: string, obj: THREE.Object3D | null) => void
  etiquetasRef: RefObject<PintorEtiquetas | null>
}

const objetosRaycast: THREE.Object3D[] = []
const hitsRaycast: THREE.Intersection[] = []

function aVector(lat: number, lon: number): THREE.Vector3 {
  const p = latLonAVector3(gradosARadianes(lat), gradosARadianes(lon))
  return new THREE.Vector3(p.x, p.y, p.z)
}

const POSICIONES_PINES = MARCADORES.map((m) => ({ id: m.id, local: aVector(m.lat, m.lon) }))
const POSICIONES_PLAZAS = PLAZAS.map((c) => ({ id: c.id, local: aVector(c.lat, c.lon) }))

// La Tierra: una sola esfera opaca con el dia y la noche reales sobre la mascara de continentes.
// El sol va en coordenadas del globo, asi que el terminador queda clavado a la geografia.
function Planeta({ materialRef }: { materialRef: RefObject<THREE.ShaderMaterial | null> }) {
  const mascara = useLoader(THREE.TextureLoader, '/globo/tierra-mascara-2048.png', (loader) => {
    loader.setCrossOrigin('anonymous')
  })
  const uniforms = useMemo(
    () => ({ uMascara: { value: null as THREE.Texture | null }, uSol: { value: new THREE.Vector3(1, 0, 0) }, uOpacidad: { value: 0 } }),
    []
  )

  useEffect(() => {
    // Sin mipmaps: en el antimeridiano la coordenada u salta de 1 a 0 y el nivel de mip elegido ahi
    // dibujaba una costura vertical.
    const textura = mascara.clone()
    textura.generateMipmaps = false
    textura.minFilter = THREE.LinearFilter
    textura.needsUpdate = true
    const material = materialRef.current
    if (material) material.uniforms.uMascara.value = textura
    return () => textura.dispose()
  }, [mascara, materialRef])

  useEffect(() => {
    const actualizar = () => {
      const sol = puntoSubsolar(new Date())
      materialRef.current?.uniforms.uSol.value.copy(aVector(sol.lat, sol.lon))
    }
    actualizar()
    const id = setInterval(actualizar, 60_000)
    return () => clearInterval(id)
  }, [materialRef])

  return (
    <mesh renderOrder={-1}>
      <sphereGeometry args={[1, 96, 96]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={planetaVertexShader}
        fragmentShader={planetaFragmentShader}
        uniforms={uniforms}
        transparent
        toneMapped={false}
      />
    </mesh>
  )
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3)
}

function Escena({
  datos,
  reducedMotion,
  onReady,
  estadoArrastreRef,
  stepArrastre,
  hitsRef,
  toqueClienteRef,
  hoverClienteRef,
  seleccionId,
  resaltadoId,
  onSeleccionar,
  onResaltar,
  posicionPinRef,
  registrarHit,
  etiquetasRef,
}: EscenaProps) {
  const grupoGlobo = useRef<THREE.Group>(null)
  const materialPlaneta = useRef<THREE.ShaderMaterial>(null)

  const ndcToque = useMemo(() => new THREE.Vector2(), [])
  const posicionMundoPin = useMemo(() => new THREE.Vector3(), [])
  const direccionPin = useMemo(() => new THREE.Vector3(), [])
  const direccionCamara = useMemo(() => new THREE.Vector3(), [])
  const proyeccionPin = useMemo(() => new THREE.Vector3(), [])
  const vector = useMemo(() => new THREE.Vector3(), [])
  const avisoListo = useRef(false)
  // Ultimo id que llego a onResaltar: el raycast de hover corre 1x por frame y solo interesa el cambio.
  const resaltadoPrevioRef = useRef<string | null>(null)

  // Comparte el raycaster del frame actual contra el registro de pines — usado tanto para el
  // tap (seleccion) como el hover (resaltado). Devuelve el id del pin mas cercano o null.
  const raycastPin = (raycaster: THREE.Raycaster, camera: THREE.Camera, domElement: HTMLElement, clientX: number, clientY: number): string | null => {
    const rect = domElement.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return null
    ndcToque.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
    raycaster.setFromCamera(ndcToque, camera)
    objetosRaycast.length = 0
    for (const obj of hitsRef.current.values()) objetosRaycast.push(obj)
    hitsRaycast.length = 0
    // El planeta es opaco: un pin de la cara oculta no se ve, asi que tampoco se puede tocar.
    const hits = raycaster.intersectObjects(objetosRaycast, false, hitsRaycast).filter((hit) => {
      hit.object.getWorldPosition(posicionMundoPin)
      return posicionMundoPin.dot(camera.position) > 0
    })
    if (hits.length === 0) return null
    if (hits.length === 1) return (hits[0].object.userData.id as string | undefined) ?? null
    // F0-09 — con la esfera de golpe tactil (0.12) dos pines vecinos pueden solapar esferas
    // (WTI y gasLuisiana estan a ~0.138 de corda): el primero en profundidad no siempre es el
    // que se toco, asi que entre varios hits gana el pin cuyo centro queda MAS CENTRADO bajo el
    // dedo (menor distancia perpendicular del rayo a su centro). Preferencia en raycastPin, no
    // en el radio: subirlo mas empeoraria el solape.
    let mejorId: string | null = null
    let mejorDistancia = Infinity
    for (const hit of hits) {
      hit.object.getWorldPosition(posicionMundoPin)
      const distancia = raycaster.ray.distanceToPoint(posicionMundoPin)
      if (distancia < mejorDistancia) {
        mejorDistancia = distancia
        mejorId = (hit.object.userData.id as string | undefined) ?? null
      }
    }
    return mejorId
  }

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime()

    if (!avisoListo.current) {
      avisoListo.current = true
      onReady?.()
    }

    const entrada = reducedMotion ? 1 : easeOutCubic(Math.min(1, Math.max(0, t - 0.2)))
    if (materialPlaneta.current) materialPlaneta.current.uniforms.uOpacidad.value = entrada

    stepArrastre(delta)
    if (grupoGlobo.current) {
      grupoGlobo.current.quaternion.copy(estadoArrastreRef.current.orientacion)
      grupoGlobo.current.scale.setScalar(0.85 + 0.15 * entrada)
    }

    // Etiquetas HTML: se proyectan pines y plazas en cada cuadro. state.size sale de offsetWidth, sin
    // los transforms de la intro, que es el mismo espacio de coordenadas que usa la capa HTML.
    const { width, height } = state.size
    direccionCamara.copy(state.camera.position).normalize()
    const proyectar = ({ id, local }: { id: string; local: THREE.Vector3 }): PinProyectado => {
      vector.copy(local).applyQuaternion(estadoArrastreRef.current.orientacion)
      const frente = vector.dot(direccionCamara)
      vector.multiplyScalar(grupoGlobo.current?.scale.x ?? 1).project(state.camera)
      return { id, x: (vector.x * 0.5 + 0.5) * width, y: (0.5 - vector.y * 0.5) * height, frente: entrada < 1 ? -1 : frente }
    }
    etiquetasRef.current?.pintar(POSICIONES_PINES.map(proyectar), POSICIONES_PLAZAS.map(proyectar), {
      ancho: width,
      alto: height,
      radio: height * RADIO_EN_CAJA,
    })

    // Tap: se consume una sola vez. Tocar un pin lo selecciona; tocar el globo en cualquier
    // otro lado cierra la tarjeta que estuviera abierta (plan 009 §1.3).
    if (toqueClienteRef.current) {
      const { x, y } = toqueClienteRef.current
      toqueClienteRef.current = null
      onSeleccionar(raycastPin(state.raycaster, state.camera, state.gl.domElement, x, y))
    }

    // Hover (solo cuando no se esta arrastrando — mientras se arrastra, cualquier pin bajo el
    // dedo es incidental, no una intencion de mirarlo). Solo se notifica el CAMBIO de id: el
    // raycast se corre igual cada frame (el globo gira y el pin debajo del puntero puede
    // cambiar), pero onResaltar deja de recibirse 60 veces/s con el mismo valor.
    if (!estadoArrastreRef.current.arrastrando) {
      const puntero = hoverClienteRef.current
      const idResaltado = puntero ? raycastPin(state.raycaster, state.camera, state.gl.domElement, puntero.x, puntero.y) : null
      if (idResaltado !== resaltadoPrevioRef.current) {
        resaltadoPrevioRef.current = idResaltado
        onResaltar(idResaltado)
      }
    }

    // Posicion en pantalla del pin seleccionado, para la tarjeta HTML (fuera del canvas) que la
    // lee por su cuenta en TarjetaActivo.tsx — se corre a traves de un ref, sin setState.
    if (seleccionId) {
      const obj = hitsRef.current.get(seleccionId)
      if (obj) {
        // Sin .clone(): direccionPin/direccionCamara/proyeccionPin ya estan pre-asignados arriba
        // y .copy()/.project() trabajan sobre ellos (mismos valores que antes, cero allocations).
        obj.getWorldPosition(posicionMundoPin)
        direccionPin.copy(posicionMundoPin).normalize()
        direccionCamara.copy(state.camera.position).normalize()
        const dot = direccionPin.dot(direccionCamara)
        const proyeccion = proyeccionPin.copy(posicionMundoPin).project(state.camera)
        const rect = state.gl.domElement.getBoundingClientRect()
        posicionPinRef.current.x = (proyeccion.x * 0.5 + 0.5) * rect.width
        posicionPinRef.current.y = (1 - (proyeccion.y * 0.5 + 0.5)) * rect.height
        posicionPinRef.current.visible = dot > -0.1 && proyeccion.z < 1
      } else {
        posicionPinRef.current.visible = false
      }
    }
  })

  return (
    <group ref={grupoGlobo}>
      <Suspense fallback={null}>
        <Planeta materialRef={materialPlaneta} />
      </Suspense>
      <PinesActivos
        seleccionId={seleccionId}
        resaltadoId={resaltadoId}
        registrarHit={registrarHit}
        reducedMotion={reducedMotion}
        entradaRetrasoMs={1000}
        cotizaciones={datos.cotizacionesPines}
      />
    </group>
  )
}

// Ajusta el frameloop del Canvas segun si el hero esta en pantalla, para no gastar GPU
// mientras se lee el resto de la home.
function useFrameloopVisible(contenedorRef: React.RefObject<HTMLElement | null>) {
  const [visible, setVisible] = useState(true)
  useEffect(() => {
    const el = contenedorRef.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entrada]) => setVisible(entrada.isIntersecting), { threshold: 0.05 })
    observer.observe(el)
    return () => observer.disconnect()
  }, [contenedorRef])
  return visible
}

// Durante la intro el canvas ocupa casi toda la pantalla: a dpr 2 son ~4.5 millones de pixeles con Bloom, que una GPU integrada no sostiene.
// Se limita a 1.5 solo mientras dura (el globo se ve igual de nitido: se encoge enseguida) y se restaura al terminar.
const DPR_MAX_INTRO = 1.25
function AjusteDpr({ alta, intro }: { alta: boolean; intro: boolean }) {
  const { gl, setDpr } = useThree()
  useEffect(() => {
    const max = alta ? Math.min(intro ? DPR_MAX_INTRO : 2, window.devicePixelRatio || 1) : 1
    setDpr(max)
    gl.setPixelRatio(max)
  }, [alta, intro, gl, setDpr])
  return null
}

export default function GloboHolografico({ datos, reducedMotion, ariaLabel, locale, estadosSesion, onReady, onContextLost }: GloboHolograficoProps) {
  const dict = getDictionary(locale)
  const contenedorRef = useRef<HTMLDivElement>(null)
  const visible = useFrameloopVisible(contenedorRef)
  const [calidadAlta, setCalidadAlta] = useState(true)
  const reducedMotionRef = useRef(reducedMotion)
  useEffect(() => {
    reducedMotionRef.current = reducedMotion
  }, [reducedMotion])

  // Pines de activos (plan 009 §1): registro de los objetos 3D para el raycast, posiciones de
  // toque/hover pendientes (se consumen dentro del useFrame de Escena) y la posicion en
  // pantalla del pin seleccionado (la lee TarjetaActivo.tsx, fuera del canvas, con su propio
  // rAF — ver el comentario ahi). Todo en refs: nada de esto debe re-renderizar 60 veces/s.
  const hitsRef = useRef(new Map<string, THREE.Object3D>())
  const toqueClienteRef = useRef<{ x: number; y: number } | null>(null)
  const hoverClienteRef = useRef<{ x: number; y: number } | null>(null)
  // Objeto pre-asignado para el puntero de hover: onPointerMove puede llegar a 120Hz y el
  // literal { x, y } de antes alocaba uno por evento (se reescribia entero, nunca se compara
  // por referencia). Los consumidores (raycastPin, dentro del useFrame) leen x/y en el mismo
  // frame, sin retener el objeto.
  const punteroHover = useRef({ x: 0, y: 0 })
  const posicionPinRef = useRef<PosicionPin>({ x: 0, y: 0, visible: false })
  const etiquetasRef = useRef<PintorEtiquetas>(null)
  const [seleccionId, setSeleccionId] = useState<string | null>(null)
  const [resaltadoId, setResaltadoId] = useState<string | null>(null)
  // true si el pin se abrio por tap/clic/teclado (hay que llevar el foco a la tarjeta, es la
  // unica forma de llegar a ella sin mouse); false si se abrio por hover (mover el foco ahi
  // solo porque el mouse paso por encima seria robarle el foco a quien este navegando con
  // teclado en otra parte de la pagina).
  const [autoenfocar, setAutoenfocar] = useState(true)
  // (hover:hover) refleja si el mecanismo de entrada PRINCIPAL puede hacer hover — en touch es
  // false, y ahi el tap sigue siendo la unica forma de abrir un pin (pedido explicito: en touch
  // no hay "pasar el mouse por encima").
  const esHoverCapaz = useRef(false)
  useEffect(() => {
    esHoverCapaz.current = window.matchMedia('(hover: hover) and (pointer: fine)').matches
  }, [])

  const registrarHit = useCallback((id: string, obj: THREE.Object3D | null) => {
    if (obj) hitsRef.current.set(id, obj)
    else hitsRef.current.delete(id)
  }, [])

  const onToque = useCallback((x: number, y: number) => {
    toqueClienteRef.current = { x, y }
  }, [])

  // Abrir (tap/clic/teclado) y cierre animado de la tarjeta (contrato F3 <-> E): la ENTRADA la
  // hace E dentro de TarjetaActivo; la SALIDA vive aca, en el wrapper de abajo. iniciarCierre()
  // activa las clases de salida del wrapper (opacity/transform 150ms) y recien a los ~130ms
  // borra seleccionId (desmonta) — un setSeleccionId(null) seco desmontaba la tarjeta sin
  // puente, como un teletransporte. reducedMotion: cierre casi instantaneo (0ms de espera).
  const [tarjetaCerrando, setTarjetaCerrando] = useState(false)
  const tarjetaCerrandoRef = useRef(false)
  const cierreTarjetaTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Espejo de seleccionId para poder consultar "hay tarjeta abierta?" dentro de callbacks
  // estables sin agregarlo como dependencia (que re-crearia los callbacks cada apertura).
  const seleccionIdRef = useRef<string | null>(null)
  useEffect(() => {
    seleccionIdRef.current = seleccionId
  }, [seleccionId])

  const cancelarCierreTarjeta = useCallback(() => {
    if (cierreTarjetaTimeoutRef.current) {
      clearTimeout(cierreTarjetaTimeoutRef.current)
      cierreTarjetaTimeoutRef.current = null
    }
    tarjetaCerrandoRef.current = false
    setTarjetaCerrando(false)
  }, [])

  // Interrumpible por diseno: si mientras la tarjeta sale el usuario abre otro pin (o re-entra
  // al mismo), cancelarCierreTarjeta revierte el wrapper y nunca llega a borrarse.
  const iniciarCierre = useCallback(() => {
    if (!seleccionIdRef.current || tarjetaCerrandoRef.current) return
    tarjetaCerrandoRef.current = true
    setTarjetaCerrando(true)
    cierreTarjetaTimeoutRef.current = setTimeout(
      () => {
        cierreTarjetaTimeoutRef.current = null
        tarjetaCerrandoRef.current = false
        setTarjetaCerrando(false)
        setSeleccionId(null)
      },
      reducedMotionRef.current ? 0 : 130
    )
  }, [])

  // Sin timeouts colgando que hagan setState tras un unmount (navegacion away con tarjeta abierta).
  useEffect(() => {
    return () => {
      if (cierreTarjetaTimeoutRef.current) clearTimeout(cierreTarjetaTimeoutRef.current)
    }
  }, [])

  // Abrir por tap, clic o la lista de botones sr-only (teclado): lleva el foco. Cerrar (tap en
  // el globo sin pin encima) pasa por la salida animada, no por un unmount seco.
  const abrirPorAccion = useCallback(
    (id: string | null) => {
      if (id === null) {
        iniciarCierre()
        return
      }
      cancelarCierreTarjeta()
      setAutoenfocar(true)
      setSeleccionId(id)
    },
    [cancelarCierreTarjeta, iniciarCierre]
  )

  // Hover (solo en dispositivos que pueden hacer hover de verdad): abre al instante, cierra con
  // un respiro corto para poder mover el mouse del pin a la tarjeta sin que se cierre en el
  // camino — sobreTarjetaRef cancela el cierre mientras el mouse esta sobre la tarjeta misma.
  const cierreTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sobreTarjetaRef = useRef(false)
  const cancelarCierre = useCallback(() => {
    if (cierreTimeoutRef.current) {
      clearTimeout(cierreTimeoutRef.current)
      cierreTimeoutRef.current = null
    }
  }, [])
  // OJO: esto se llama desde el useFrame de Escena, una vez por frame, mientras el mouse este
  // fuera de cualquier pin — si reprogramara el timeout cada vez (cancelarCierre + setTimeout
  // de nuevo) nunca llegaria a cumplirse, se reinicia cada ~16ms. Por eso NO hace nada si ya
  // hay un cierre pendiente: deja que ese corra su curso.
  const programarCierre = useCallback(() => {
    if (cierreTimeoutRef.current) return
    cierreTimeoutRef.current = setTimeout(() => {
      cierreTimeoutRef.current = null
      // Salida animada (wrapper), igual que el boton X — todos los cierres por una sola via.
      if (!sobreTarjetaRef.current) iniciarCierre()
    }, 220)
  }, [iniciarCierre])

  const onResaltar = useCallback(
    (id: string | null) => {
      setResaltadoId(id)
      if (!esHoverCapaz.current) return
      if (id) {
        cancelarCierre()
        // Re-entrar a un pin mientras la tarjeta esta saliendo revierte el cierre (contrato
        // de salida interrumpible) — corre en cada frame de hover, es un no-op si no hay cierre.
        cancelarCierreTarjeta()
        setAutoenfocar(false)
        setSeleccionId(id)
      } else {
        programarCierre()
      }
    },
    [cancelarCierre, cancelarCierreTarjeta, programarCierre]
  )

  const onHoverTarjeta = useCallback(
    (sobre: boolean) => {
      sobreTarjetaRef.current = sobre
      if (sobre) cancelarCierre()
      else programarCierre()
    },
    [cancelarCierre, programarCierre]
  )

  // Una sola instancia: el div de abajo recibe los Pointer Events y actualiza `estadoRef`;
  // `Escena`, dentro del Canvas, lee ese mismo `estadoRef` en su useFrame para rotar el grupo.
  const arrastre = useArrastreGlobo(reducedMotionRef, onToque)

  // Mientras hay una tarjeta abierta O esta corriendo la intro de primera carga, el auto-giro
  // se congela (useArrastreGlobo.ts ya respeta estado.pausado). Sin esto, el globo giraba solo
  // TODO el tiempo que dura la intro (useIntroInicio.ts) a la vez que se encoge y se reposiciona
  // via FLIP — dos movimientos simultaneos e independientes (giro 3D + traslado/escalado 2D) que
  // en la practica se leian como una animacion confusa, "se va a un lado", aunque el centro del
  // contenedor nunca se mueve del centro (verificado: el delta horizontal del FLIP es 0 en
  // mobile). Pausar el giro deja un solo movimiento legible: el globo se achica y acomoda en su
  // lugar sin girar de encima. `data-intro` se saca de <html> al terminar la intro (sin cambiar
  // su valor, se remueve el atributo entero), asi que hace falta un MutationObserver, no un
  // simple chequeo de estado de React.
  const [introActiva, setIntroActiva] = useState(false)
  useEffect(() => {
    const html = document.documentElement
    const sincronizar = () => setIntroActiva(html.dataset.intro === 'activo')
    const id = setTimeout(sincronizar, 0)
    const observer = new MutationObserver(sincronizar)
    observer.observe(html, { attributes: true, attributeFilter: ['data-intro'] })
    return () => {
      clearTimeout(id)
      observer.disconnect()
    }
  }, [])

  useEffect(() => {
    arrastre.setPausado(seleccionId !== null || introActiva)
  }, [seleccionId, introActiva, arrastre])

  // Precarga las noticias del pin apenas se resalta (hover) — para cuando el usuario de verdad
  // lo toca/clickea, probablemente ya este la respuesta.
  useEffect(() => {
    if (!resaltadoId) return
    const marcador = MARCADORES.find((m) => m.id === resaltadoId)
    if (marcador) precargarNoticias(simboloNoticias(marcador), locale)
  }, [resaltadoId, locale])

  // Sin useCallback: no hay un hijo memoizado que necesite que esta referencia sea estable, y
  // envolverla disparaba react-hooks/preserve-manual-memoization (lee estadoRef.current dentro
  // del callback, el compilador no puede verificar que [arrastre] alcance como dependencia).
  const onPointerMoveZona = (e: React.PointerEvent<HTMLDivElement>) => {
    arrastre.handlers.onPointerMove(e)
    if (arrastre.estadoRef.current.arrastrando) {
      hoverClienteRef.current = null
    } else {
      punteroHover.current.x = e.clientX
      punteroHover.current.y = e.clientY
      hoverClienteRef.current = punteroHover.current
    }
  }
  const onPointerLeaveZona = () => {
    hoverClienteRef.current = null
  }

  const marcadorSeleccionado = seleccionId ? MARCADORES.find((m) => m.id === seleccionId) : undefined

  return (
    <div ref={contenedorRef} data-calidad={calidadAlta ? 'alta' : 'baja'} className="relative h-full w-full">
      <Canvas
        className="absolute inset-0"
        // P3 — el className de arriba NUNCA tuvo efecto: R3F escribe `position:relative` y
        // `height:100%` como estilo INLINE en su contenedor, y el inline gana a la clase. El
        // resultado era un div en flujo con altura porcentual dentro de una caja con
        // aspect-ratio: un bucle de dimensionado (la caja espera a su contenido, el contenido
        // pide el 100% de la caja) que en movil resolvia la altura contra max-w-[420px] y dejaba
        // la caja en 343x420 — el globo estirado un 22% en vertical. Antes no se veia porque el
        // canvas se medía con el rect ya transformado y el doble encogimiento lo tapaba. `style`
        // SI se fusiona con el inline de R3F, asi que esto saca el canvas del flujo de verdad.
        style={{ position: 'absolute', inset: 0 }}
        dpr={[1, 2]}
        // P3 — DOBLE ENCOGIMIENTO durante la intro. R3F mide su contenedor con react-use-measure,
        // que por defecto usa getBoundingClientRect, y ESE rect ya incluye los transforms de los
        // ancestros. Durante la intro [data-globo-caja] lleva un scale de FLIP (useIntroInicio.ts),
        // asi que R3F leia el ancho YA escalado (p.ej. 654px de una caja de 1062), dimensionaba el
        // canvas a ese valor, y entonces el mismo transform volvia a escalarlo: el globo acababa
        // ocupando el 62% de su propio hueco. Al terminar la intro el transform desaparecia y el
        // canvas recuperaba su tamaño real de golpe — el globo casi DOBLABA de tamaño en un frame,
        // que es el "cambia de tamaño al terminar el zoom" que reporto el usuario (medido: canvas
        // 403px -> 643px entre el ultimo frame de la intro y el primero de despues).
        // offsetSize usa offsetWidth/offsetHeight, que NO se ven afectados por transforms.
        resize={{ offsetSize: true }}
        gl={{
          // alpha:true + clearColor alpha 0 (abajo): el canvas es un cuadrado/circulo que
          // flota sobre el fondo ambiental de la seccion (grilla + glows). Con alpha:false
          // pintaba negro solido opaco en todo su rectangulo — un cuadro negro bien marcado
          // chocando contra ese fondo en vez de fundirse con el.
          alpha: true,
          antialias: true,
          powerPreference: 'high-performance',
          // Sin esto, R3F aplica ACESFilmicToneMapping por defecto — comprime y desatura los
          // azules oscuros de la esfera base hacia gris. El espacio de color se fija aparte
          // porque el default de three a veces no alcanza a aplicar el correcto antes del
          // primer frame.
          toneMapping: THREE.NoToneMapping,
          outputColorSpace: THREE.SRGBColorSpace,
        }}
        onCreated={({ gl }) => {
          gl.setClearColor('#000000', 0)
          // Un reset de GPU o una pestaña mucho tiempo en segundo plano puede perder el
          // contexto sin lanzar ningun error de React (LimiteErrorGlobo no lo atrapa) — sin
          // esto el canvas se queda congelado en negro sin aviso. Se avisa al padre para que
          // haga el mismo fallback estatico que ya existe para "sin WebGL".
          gl.domElement.addEventListener('webglcontextlost', (evento) => {
            evento.preventDefault()
            onContextLost?.()
          })
        }}
        frameloop={visible ? 'always' : 'never'}
        camera={{ position: [0, 0, CAMARA_Z], fov: 42 }}
      >
        {/* El monitor SOLO mide cuando el globo se ve y la intro ya termino. Antes medía siempre: durante la intro (canvas enorme) y
            al volver a la pantalla tras un scroll (los primeros cuadros tras reanudar son lentos) los fps caian por debajo del umbral
            por defecto (50) y la calidad bajaba sin que la GPU tuviera ningun problema real. Montar/desmontar reinicia la medida.
            Bajar de calidad ya NO apaga el brillo (Bloom) ni el viñeteado: solo rebaja resolucion y cantidad de puntos, y solo si de
            verdad se sostiene por debajo de 28 fps; vuelve a calidad alta por encima de 55. */}
        {visible && !introActiva && (
          <PerformanceMonitor bounds={() => [28, 55]} onDecline={() => setCalidadAlta(false)} onIncline={() => setCalidadAlta(true)} flipflops={2} />
        )}
        <AjusteDpr alta={calidadAlta} intro={introActiva} />
        <Escena
          datos={datos}
          reducedMotion={reducedMotion}
          onReady={onReady}
          estadoArrastreRef={arrastre.estadoRef}
          stepArrastre={arrastre.step}
          hitsRef={hitsRef}
          toqueClienteRef={toqueClienteRef}
          hoverClienteRef={hoverClienteRef}
          seleccionId={seleccionId}
          resaltadoId={resaltadoId}
          onSeleccionar={abrirPorAccion}
          onResaltar={onResaltar}
          posicionPinRef={posicionPinRef}
          registrarHit={registrarHit}
          etiquetasRef={etiquetasRef}
        />
      </Canvas>

      <EtiquetasGlobo
        ref={etiquetasRef}
        locale={locale}
        cotizaciones={datos.cotizacionesPines}
        estadosSesion={estadosSesion}
        atenuada={seleccionId !== null}
      />

      {/* Zona de arrastre: solo el circulo del globo, no todo el canvas, para que el scroll
          tactil fuera de el siga funcionando. Durante la intro esta MISMA zona (72% del
          contenedor, que ahi es casi toda la pantalla — ver --intro-globo en globals.css) cubre
          la mayor parte del viewport, asi que cualquier swipe para hacer scroll caia DENTRO de
          ella y touch-action:none se lo tragaba entero como si fuera un arrastre manual del
          globo — eso, no el auto-giro (ya corregido aparte), era la causa real de "el globo se
          va a un lado" reportada en celular: cada intento de scroll durante la intro giraba el
          globo en vez de avanzar la pagina. pointer-events-none mientras introActiva deja pasar
          el scroll nativo sin estorbo; arrastrar/tocar pines vuelve a funcionar normal apenas
          termina la intro. */}
      <div
        className={clsx(
          'absolute left-1/2 top-1/2 size-[72%] -translate-x-1/2 -translate-y-1/2 touch-none rounded-full outline-none active:cursor-grabbing',
          introActiva ? 'pointer-events-none' : resaltadoId ? 'cursor-pointer' : 'cursor-grab'
        )}
        style={{ touchAction: 'none' }}
        tabIndex={introActiva ? -1 : 0}
        // F0-20 — role="img" describia como estatica una zona interactiva (arrastre + tap en
        // pines): application es el rol correcto para un widget con gestos propios. El
        // aria-label (arrastrar para girar...) queda intacto.
        role="application"
        aria-label={ariaLabel}
        onPointerDown={arrastre.handlers.onPointerDown}
        onPointerMove={onPointerMoveZona}
        onPointerUp={arrastre.handlers.onPointerUp}
        onPointerCancel={arrastre.handlers.onPointerCancel}
        onPointerLeave={onPointerLeaveZona}
        onKeyDown={arrastre.handlers.onKeyDown}
      />

      {/* Lista accesible por teclado: Tab llega a cada pin aunque no se pueda arrastrar/tocar
          con el mouse (plan 009 §1.3). Invisible hasta recibir foco, mismo patron que el
          "saltar al contenido" del header. */}
      <ul className="sr-only">
        {MARCADORES.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              // F0-19 — con left-1/2 + translate el badge saltaba al centro exacto del globo
              // (encima de la tarjeta) al recibir foco: ahora se apila arriba a la izquierda
              // (left-4/top-4), sin translate.
              className="focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-30 focus:rounded-full focus:bg-accent-cyan focus:px-3 focus:py-1.5 focus:text-micro focus:font-semibold focus:text-canvas"
              onClick={() => abrirPorAccion(m.id)}
            >
              {dict.home.globoMarcadores[m.nombreClave as keyof typeof dict.home.globoMarcadores] ?? m.simbolo}
            </button>
          </li>
        ))}
      </ul>

      {marcadorSeleccionado && (
        // Wrapper de salida de la tarjeta (contrato F3 <-> E): E anima la ENTRADA dentro de
        // TarjetaActivo; este div es el puente de SALIDA — opacity-0 + scale-[0.98] durante
        // los 130ms de transition (misma duracion que el desmontaje de iniciarCierre, para que
        // el ultimo tramo de la curva si se pinte), con --ease-out (no la curva por defecto de
        // Tailwind, que arranca lenta y difuminaba el momento de la salida — F6 P1-2).
        // absolute inset-0 conserva el bloque contenedor de la tarjeta (que es absolute con
        // translate en pixeles): sin esto, al aplicarse el scale del wrapper la tarjeta
        // saltaria al origen del wrapper. pointer-events-none deja pasar el arrastre/tap del
        // globo (el wrapper tapa todo el contenedor); la tarjeta re-activa los suyos con su
        // pointerEvents inline por frame. scale-[0.98] escribe la propiedad CSS `scale` (Tailwind
        // v4), por eso la transition lista `scale` y no `transform`.
        <div
          className={clsx(
            'pointer-events-none absolute inset-0 transition-[opacity,scale] duration-[130ms] ease-[var(--ease-out)]',
            tarjetaCerrando && 'scale-[0.98] opacity-0'
          )}
        >
          <TarjetaActivo
            key={marcadorSeleccionado.id}
            marcador={marcadorSeleccionado}
            locale={locale}
            cotizacion={datos.cotizacionesPines[marcadorSeleccionado.simbolo]}
            posicionRef={posicionPinRef}
            autoenfocar={autoenfocar}
            onHover={onHoverTarjeta}
            onCerrar={iniciarCierre}
          />
        </div>
      )}
    </div>
  )
}
