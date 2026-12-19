import { describe, expect, it } from 'vitest'
import { puntoSubsolar } from './sol'

describe('puntoSubsolar', () => {
  it('en el solsticio de diciembre esta sobre el tropico de Capricornio', () => {
    expect(puntoSubsolar(new Date('2026-12-21T20:50:00Z')).lat).toBeCloseTo(-23.44, 1)
  })
  it('en el equinoccio de marzo cruza el ecuador', () => {
    expect(Math.abs(puntoSubsolar(new Date('2026-03-20T14:46:00Z')).lat)).toBeLessThan(0.05)
  })
  it('a las 12 UTC esta cerca de Greenwich y a las 19 UTC cerca del meridiano -105', () => {
    expect(Math.abs(puntoSubsolar(new Date('2026-12-17T12:00:00Z')).lon)).toBeLessThan(2)
    expect(puntoSubsolar(new Date('2026-12-17T19:00:00Z')).lon).toBeCloseTo(-106, 0)
  })
})
