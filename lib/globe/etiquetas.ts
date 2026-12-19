// Colocacion de las etiquetas fijas de los pines: dos columnas pegadas al contorno del globo, sin
// solaparse entre si. Puro, para poder probarlo sin WebGL.

export type LadoEtiqueta = 'izq' | 'der'

export interface PinProyectado {
  id: string
  x: number // px dentro de la caja del globo
  y: number
  frente: number // coseno entre la normal del pin y la camara: < 0 = cara oculta
}

export interface EtiquetaColocada {
  id: string
  lado: LadoEtiqueta
  pinX: number
  pinY: number
  x: number // borde de la placa que mira al globo
  y: number // centro vertical de la placa
}

export const SEPARACION_ETIQUETAS = 50
const FRENTE_MINIMO = 0.2
// Banda central en la que un pin conserva su lado: sin ella, la etiqueta saltaria de columna a
// columna cada vez que el giro lo hace cruzar el meridiano central.
const HISTERESIS = 0.18

export function colocarEtiquetas(
  pines: PinProyectado[],
  caja: { ancho: number; alto: number; radio: number },
  ladosPrevios: Map<string, LadoEtiqueta>
): EtiquetaColocada[] {
  const cx = caja.ancho / 2
  const cy = caja.alto / 2
  const visibles = pines.filter((p) => p.frente > FRENTE_MINIMO)
  const salida: EtiquetaColocada[] = []

  for (const lado of ['izq', 'der'] as const) {
    const columna = visibles
      .filter((p) => {
        const dx = p.x - cx
        const previo = ladosPrevios.get(p.id)
        const actual = previo && Math.abs(dx) < caja.radio * HISTERESIS ? previo : dx < 0 ? 'izq' : 'der'
        return actual === lado
      })
      .sort((a, b) => a.y - b.y)

    const ys: number[] = []
    for (const pin of columna) ys.push(Math.max(pin.y, ys.length ? ys[ys.length - 1] + SEPARACION_ETIQUETAS : 24))
    // Si la pila se sale por abajo, se empuja hacia arriba desde el final.
    for (let i = ys.length - 1; i >= 0; i--) {
      const tope = i === ys.length - 1 ? caja.alto - 24 : ys[i + 1] - SEPARACION_ETIQUETAS
      ys[i] = Math.min(ys[i], tope)
    }

    columna.forEach((pin, i) => {
      ladosPrevios.set(pin.id, lado)
      const dy = ys[i] - cy
      const cuerda = Math.sqrt(Math.max(0, caja.radio ** 2 - dy ** 2))
      const separacion = Math.max(caja.radio * 0.78, cuerda + 10)
      salida.push({ id: pin.id, lado, pinX: pin.x, pinY: pin.y, x: cx + (lado === 'izq' ? -separacion : separacion), y: ys[i] })
    })
  }
  return salida
}
