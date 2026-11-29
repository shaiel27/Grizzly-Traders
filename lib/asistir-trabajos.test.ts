import { beforeEach, describe, expect, it } from 'vitest'
import { CONSERVAR_MS, MAX_TRABAJO_MS, consultarTrabajo, crearTrabajo, hayTrabajoEnCurso, reiniciarTrabajos, terminarTrabajo } from './asistir-trabajos'

const OK = { status: 200, body: { success: true, data: { post_id: 'p1' } } }

describe('seguimiento de generaciones del modo Asistido', () => {
  beforeEach(() => reiniciarTrabajos())

  it('un trabajo nuevo está en curso y bloquea otra generación', () => {
    expect(hayTrabajoEnCurso(0)).toBe(false)
    const id = crearTrabajo(0)
    expect(consultarTrabajo(id, 1000)).toEqual({ estado: 'en_curso' })
    expect(hayTrabajoEnCurso(1000)).toBe(true)
  })

  it('al terminar entrega el resultado y deja de bloquear', () => {
    const id = crearTrabajo(0)
    terminarTrabajo(id, OK, 170_000)
    expect(consultarTrabajo(id, 171_000)).toEqual({ estado: 'listo', resultado: OK })
    expect(hayTrabajoEnCurso(171_000)).toBe(false)
  })

  it('un fallo también es un resultado: el panel lo recibe igual que antes', () => {
    const fallo = { status: 502, body: { success: false, code: 'fallo_upstream', etapa: 'imagen' } }
    const id = crearTrabajo(0)
    terminarTrabajo(id, fallo, 5000)
    expect(consultarTrabajo(id, 6000)).toEqual({ estado: 'listo', resultado: fallo })
  })

  it('un trabajo en curso que lleva demasiado se da por perdido y no bloquea para siempre', () => {
    const id = crearTrabajo(0)
    expect(hayTrabajoEnCurso(MAX_TRABAJO_MS - 1)).toBe(true)
    expect(hayTrabajoEnCurso(MAX_TRABAJO_MS + 1)).toBe(false)
    expect(consultarTrabajo(id, MAX_TRABAJO_MS + 1)).toBeNull()
  })

  it('el resultado se conserva un rato desde que termina (no desde que empezó) y luego se olvida', () => {
    const id = crearTrabajo(0)
    terminarTrabajo(id, OK, 200_000)
    expect(consultarTrabajo(id, 200_000 + CONSERVAR_MS - 1)).not.toBeNull()
    expect(consultarTrabajo(id, 200_000 + CONSERVAR_MS + 1)).toBeNull()
  })

  it('un identificador desconocido da null (p. ej. tras reiniciar el servidor)', () => {
    expect(consultarTrabajo('no-existe')).toBeNull()
  })

  it('terminar un trabajo inexistente no falla ni crea nada', () => {
    terminarTrabajo('fantasma', OK)
    expect(consultarTrabajo('fantasma')).toBeNull()
  })

  it('los identificadores son distintos', () => {
    expect(crearTrabajo(0)).not.toBe(crearTrabajo(0))
  })
})
