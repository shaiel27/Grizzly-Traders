import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Los avisos de despachos de abogados (cables de comunicados) se descartan ANTES de leer la página: no gastan lectura, GPT ni portada.
const flujo = JSON.parse(readFileSync(path.join(__dirname, 'pipeline-noticias.json'), 'utf8'))
const codigo = (n: string): string => flujo.nodes.find((x: { name: string }) => x.name === n).parameters.jsCode

function elegir(notas: { fuente: string; title: string; link?: string; contentSnippet?: string }[]) {
  const items = notas.map((n) => ({ json: { link: 'https://example.com/n', contentSnippet: '', ...n } }))
  const dolar = (nombre: string) =>
    nombre === 'Normalizar Item'
      ? { itemMatching: () => ({ json: { pubDate: new Date().toISOString() } }) }
      : { first: () => ({ json: { statusCode: 200, body: [] } }) }
  const salida = new Function('$input', '$', codigo('Priorizar y limitar'))({ all: () => items }, dolar) as { json: { title: string }; pairedItem: { item: number } }[]
  return salida
}
const titulos = (r: ReturnType<typeof elegir>) => r.map((x) => x.json.title)

describe('Priorizar y limitar: avisos de bufetes', () => {
  it.each(['GlobeNewswire', 'PR Newswire'])('descarta los avisos de despachos que llegan por %s', (fuente) => {
    const avisos = [
      { fuente, title: 'SHAREHOLDER ALERT: Acme Corp' },
      { fuente, title: 'Acme Corp Class Action: deadline approaching' },
      { fuente, title: 'Acme Corp update', contentSnippet: 'Pomerantz LLP announces that a lawsuit has been filed' },
      { fuente, title: 'Acme Corp update', link: 'https://www.globenewswire.com/en/investors-who-suffered-losses-are-encouraged-to-contact-the-firm.html' },
    ]
    expect(elegir(avisos)).toEqual([])
  })

  it('conserva los comunicados normales y el emparejado con la nota original', () => {
    const r = elegir([
      { fuente: 'GlobeNewswire', title: 'SHAREHOLDER ALERT: Acme Corp' },
      { fuente: 'GlobeNewswire', title: 'Falco announces changes to its board of directors' },
    ])
    expect(titulos(r)).toEqual(['Falco announces changes to its board of directors'])
    expect(r[0].pairedItem).toEqual({ item: 1 })
  })

  it('no toca las noticias de medios y organismos sobre demandas colectivas', () => {
    const r = elegir([
      { fuente: 'Investing.com', title: 'Court approves class action settlement with Acme' },
      { fuente: 'SEC', title: 'SEC charges law firm in securities fraud' },
    ])
    expect(r).toHaveLength(2)
  })

  it.each([
    ['Guidewire Announces First Quarter Fiscal Year 2027 Financial Results', 'Chief executive Mike Rosenbaum said revenue grew'],
    ['Treasure Global Announces Planned Change of Stock Ticker Symbol', 'No change to shareholder rights'],
    ['BNP Paribas : Declaration of transactions in own shares', 'each class action of the company'],
    ['Greenberg Traurig Advises SL Green on 350 Madison Joint Venture', 'The law firm announced'],
    ['Consumer Watchdog: Uber Drivers Sue To Recover Insurance Overcharges', 'The Class Action alleges'],
  ])('no confunde un comunicado legítimo con captación: %s', (title, contentSnippet) => {
    expect(elegir([{ fuente: 'GlobeNewswire', title, contentSnippet }])).toHaveLength(1)
  })
})
