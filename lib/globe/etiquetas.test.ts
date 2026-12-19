import { describe, expect, it } from 'vitest'
import { colocarEtiquetas, SEPARACION_ETIQUETAS, type LadoEtiqueta } from './etiquetas'

const caja = { ancho: 700, alto: 700, radio: 220 }
const pin = (id: string, x: number, y: number, frente = 1) => ({ id, x, y, frente })

describe('colocarEtiquetas', () => {
  it('omite los pines de la cara oculta', () => {
    expect(colocarEtiquetas([pin('a', 300, 300, -0.5)], caja, new Map())).toEqual([])
  })
  it('separa en vertical las etiquetas de una misma columna', () => {
    const r = colocarEtiquetas([pin('a', 200, 300), pin('b', 210, 302), pin('c', 220, 304)], caja, new Map())
    expect(r.map((e) => e.lado)).toEqual(['izq', 'izq', 'izq'])
    expect(r[1].y - r[0].y).toBeGreaterThanOrEqual(SEPARACION_ETIQUETAS)
    expect(r[2].y - r[1].y).toBeGreaterThanOrEqual(SEPARACION_ETIQUETAS)
  })
  it('conserva el lado cerca del centro y lo cambia al alejarse', () => {
    const lados = new Map<string, LadoEtiqueta>([['a', 'izq']])
    expect(colocarEtiquetas([pin('a', 360, 300)], caja, lados)[0].lado).toBe('izq')
    expect(colocarEtiquetas([pin('a', 420, 300)], caja, lados)[0].lado).toBe('der')
  })
  it('no deja que la pila se salga por abajo', () => {
    const r = colocarEtiquetas([pin('a', 200, 690), pin('b', 210, 695)], caja, new Map())
    expect(Math.max(...r.map((e) => e.y))).toBeLessThanOrEqual(caja.alto - 24)
  })
})
