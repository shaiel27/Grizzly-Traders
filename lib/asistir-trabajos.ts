// Seguimiento de las generaciones del modo Asistido del CMS.
//
// El flujo editorial de n8n tarda entre 1,5 y 3 minutos (dos llamadas a GPT, la portada y las inserciones). Esperarlo
// dentro de UNA petición del navegador obliga a cortar en un límite fijo y, al cortarlo, el editor ve un error aunque
// el borrador se esté creando igual (y reintenta, y se crean duplicados). En su lugar la ruta responde al instante con
// un identificador, espera a n8n en segundo plano y deja aquí el resultado para que el panel lo consulte.
//
// Vive en memoria del proceso: la web corre en un solo proceso (systemd). Si el proceso se reinicia a mitad de una
// generación se pierde el seguimiento (no el borrador, que ya está en la base): la ruta lo dice con un código propio.

export interface ResultadoAsistente {
  status: number
  body: Record<string, unknown>
}

interface Trabajo {
  estado: 'en_curso' | 'listo'
  creado: number
  resultado?: ResultadoAsistente
}

// Una generación normal dura ~3 min; el corte hacia n8n es de 8. Pasado este margen un trabajo "en curso" se da por
// perdido (p. ej. el proceso murió) y deja de bloquear nuevas generaciones.
export const MAX_TRABAJO_MS = 10 * 60_000
// El resultado se conserva un rato por si el panel se recarga o la red falla justo al terminar.
export const CONSERVAR_MS = 30 * 60_000

const g = globalThis as typeof globalThis & { __asistirTrabajos?: Map<string, Trabajo> }
const trabajos: Map<string, Trabajo> = (g.__asistirTrabajos ??= new Map())

function limpiar(ahora: number) {
  for (const [id, t] of trabajos) {
    const limite = t.estado === 'listo' ? CONSERVAR_MS : MAX_TRABAJO_MS
    if (ahora - t.creado > limite) trabajos.delete(id)
  }
}

export function hayTrabajoEnCurso(ahora = Date.now()): boolean {
  limpiar(ahora)
  for (const t of trabajos.values()) if (t.estado === 'en_curso') return true
  return false
}

export function crearTrabajo(ahora = Date.now()): string {
  limpiar(ahora)
  const id = crypto.randomUUID()
  trabajos.set(id, { estado: 'en_curso', creado: ahora })
  return id
}

export function terminarTrabajo(id: string, resultado: ResultadoAsistente, ahora = Date.now()): void {
  const t = trabajos.get(id)
  if (!t) return
  t.estado = 'listo'
  t.resultado = resultado
  // El plazo de conservación cuenta desde que termina, no desde que empezó
  t.creado = ahora
}

export function consultarTrabajo(id: string, ahora = Date.now()): { estado: 'en_curso' } | { estado: 'listo'; resultado: ResultadoAsistente } | null {
  limpiar(ahora)
  const t = trabajos.get(id)
  if (!t) return null
  return t.estado === 'listo' && t.resultado ? { estado: 'listo', resultado: t.resultado } : { estado: 'en_curso' }
}

// Solo para pruebas
export function reiniciarTrabajos(): void {
  trabajos.clear()
}
