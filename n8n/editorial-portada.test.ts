import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Flujo "CMS Editorial" (modo Asistido): la portada sale de Higgsfield, como en el pipeline y en «Completar»,
// con OpenAI en calidad baja solo como respaldo.

interface Nodo {
  name: string
  type: string
  credentials?: Record<string, { id: string }>
  parameters: Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
}
type Conexiones = Record<string, { main: ({ node: string }[] | null)[] }>
const leer = (f: string) => JSON.parse(readFileSync(f, 'utf8')) as { nodes: Nodo[]; connections: Conexiones }
const editorial = leer('n8n/cms-editorial.json')
const completar = leer('n8n/cms-completar.json')
const nodo = (n: string) => editorial.nodes.find((x) => x.name === n)!
const destinos = (origen: string, salida = 0) => (editorial.connections[origen]?.main[salida] ?? []).map((c) => c.node)

describe('portada del modo Asistido con Higgsfield', () => {
  it('después de reservar el slug se pide la portada a Higgsfield, no a OpenAI', () => {
    expect(destinos('Resolver slug', 0)).toEqual(['Higgsfield - Enviar'])
    expect(destinos('Resolver slug', 1)).toEqual(['Error insercion'])
  })

  it('espera consultando el estado hasta que esté lista, y de ahí a descargar y optimizar', () => {
    expect(destinos('Higgsfield - Enviar', 0)).toEqual(['Higgsfield - Esperar'])
    expect(destinos('Higgsfield - Esperar')).toEqual(['Higgsfield - Estado'])
    expect(destinos('Higgsfield - Estado', 0)).toEqual(['Higgsfield - Evaluar'])
    expect(destinos('Higgsfield - Evaluar')).toEqual(['Higgsfield - Resultado'])
    expect(destinos('Higgsfield - Resultado', 0)).toEqual(['Higgsfield - Descargar'])
    expect(destinos('Higgsfield - Resultado', 1)).toEqual(['Higgsfield - Esperar'])
    expect(destinos('Higgsfield - Descargar', 0)).toEqual(['Optimizar imagen'])
    expect(destinos('Optimizar imagen', 0)).toEqual(['Subir a Storage'])
  })

  it('cualquier fallo de Higgsfield (enviar, estado, resultado o descarga) pasa al respaldo de OpenAI', () => {
    expect(destinos('Higgsfield - Enviar', 1)).toEqual(['OpenAI · Imagen'])
    expect(destinos('Higgsfield - Estado', 1)).toEqual(['OpenAI · Imagen'])
    expect(destinos('Higgsfield - Resultado', 2)).toEqual(['OpenAI · Imagen'])
    expect(destinos('Higgsfield - Descargar', 1)).toEqual(['OpenAI · Imagen'])
  })

  it('el respaldo de OpenAI es de calidad baja y, si también falla, se informa la etapa «imagen» como siempre', () => {
    expect(nodo('OpenAI · Imagen').parameters.options.quality).toBe('low')
    expect(destinos('OpenAI · Imagen', 0)).toEqual(['Optimizar imagen'])
    expect(destinos('OpenAI · Imagen', 1)).toEqual(['Error imagen'])
    expect(destinos('Optimizar imagen', 1)).toEqual(['Error imagen'])
  })

  it('usa la credencial de Higgsfield ya creada y no arrastra referencias a nodos del flujo «Completar»', () => {
    for (const n of ['Higgsfield - Enviar', 'Higgsfield - Estado']) expect(nodo(n).credentials!.httpHeaderAuth.id).toBe('higgsfieldCred0001')
    for (const n of ['Higgsfield - Enviar', 'Higgsfield - Esperar', 'Higgsfield - Estado', 'Higgsfield - Evaluar', 'Higgsfield - Resultado', 'Higgsfield - Descargar']) {
      expect(JSON.stringify(nodo(n).parameters)).not.toMatch(/Decidir|Parsear clasificacion/)
    }
    // la escena sale del análisis (Resolver slug), y la clave de idempotencia del slug (único por artículo)
    expect(nodo('Higgsfield - Enviar').parameters.jsonBody).toContain("$('Resolver slug').first().json.prompt_imagen")
    expect(nodo('Higgsfield - Enviar').parameters.headerParameters.parameters[0].value).toContain("$('Resolver slug').first().json.slug")
  })

  it('pide la misma imagen que «Completar» (3:2, 1080p) y la optimiza igual, para que las portadas sean uniformes', () => {
    const cuerpo = (w: typeof editorial) => w.nodes.find((n) => n.name === 'Higgsfield - Enviar')!.parameters.jsonBody.replace(/\$\('[^']+'\)\.first\(\)\.json\.\w+/g, 'REF')
    expect(cuerpo(editorial)).toBe(cuerpo(completar))
    expect(nodo('Optimizar imagen').parameters).toEqual(completar.nodes.find((n) => n.name === 'Optimizar imagen')!.parameters)
  })

  it('espera como máximo ~3 minutos: tras 14 consultas sin imagen se da por fallida y entra el respaldo', () => {
    const sd: Record<string, any> = {} // eslint-disable-line @typescript-eslint/no-explicit-any
    const evaluar = (respuesta: unknown) =>
      (new Function('$json', '$', '$getWorkflowStaticData', nodo('Higgsfield - Evaluar').parameters.jsCode)(respuesta, () => ({ first: () => ({ json: { request_id: 'r1' } }) }), () => sd) as { json: { decision: string; url: string | null } }).json
    expect(evaluar({ status: 'queued' }).decision).toBe('esperar')
    expect(evaluar({ status: 'completed', images: [{ url: 'https://h.example/i.png' }] })).toMatchObject({ decision: 'listo', url: 'https://h.example/i.png' })
    expect(evaluar({ status: 'failed' }).decision).toBe('fallo')
    expect(evaluar({ status: 'nsfw' }).decision).toBe('fallo')
    let ultima = ''
    for (let i = 0; i < 14; i++) ultima = evaluar({ status: 'in_progress' }).decision
    expect(ultima).toBe('fallo')
  })

  it('el resto del flujo no cambia: se sigue subiendo a Storage con el slug reservado y se inserta el post', () => {
    expect(destinos('Subir a Storage', 0)).toEqual(['Checklist editorial P2'])
    expect(destinos('Checklist editorial P2')).toEqual(['Insertar post'])
    expect(nodo('Subir a Storage').parameters.url).toContain("$('Resolver slug').first().json.slug")
  })
})
