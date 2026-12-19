// Punto subsolar (donde el sol esta en el cenit) para un instante dado. Formulas de baja precision
// del Astronomical Almanac: error por debajo de 0.02 grados en este siglo, de sobra para pintar el
// dia y la noche del globo.

export interface PuntoSubsolar {
  lat: number // grados (declinacion del sol)
  lon: number // grados, positivo = este, en -180..180
}

const rad = (g: number) => (g * Math.PI) / 180
const grados = (r: number) => (r * 180) / Math.PI

export function puntoSubsolar(ahora: Date): PuntoSubsolar {
  const d = (ahora.getTime() - Date.UTC(2000, 0, 1, 12)) / 86_400_000
  const g = rad(357.529 + 0.98560028 * d)
  const q = 280.459 + 0.98564736 * d
  const l = rad(q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g))
  const e = rad(23.439 - 0.00000036 * d)
  const ascension = grados(Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)))
  const tiempoSideral = (18.697374558 + 24.06570982441908 * d) * 15
  const lon = ((((ascension - tiempoSideral + 180) % 360) + 360) % 360) - 180
  return { lat: grados(Math.asin(Math.sin(e) * Math.sin(l))), lon }
}
