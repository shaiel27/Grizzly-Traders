// GLSL del globo de dia y noche. Todo corre en el cliente (components/globe/GloboHolografico.tsx
// solo se monta via next/dynamic con ssr:false) y sin texturas remotas: la CSP del sitio solo
// permite 'self' para imagenes, asi que la mascara de tierra sale de public/globo/.
//
// Los colores van escritos tal cual en sRGB: un ShaderMaterial sin <colorspace_fragment> no
// convierte la salida.

export const planetaVertexShader = /* glsl */ `
  varying vec3 vSuperficie; // posicion en el objeto: la geografia gira con el globo
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vSuperficie = position;
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`

export const planetaFragmentShader = /* glsl */ `
  uniform sampler2D uMascara;
  uniform vec3 uSol;
  uniform float uOpacidad;
  varying vec3 vSuperficie;
  varying vec3 vNormal;
  varying vec3 vViewDir;

  const float PI = 3.141592653589793;

  vec3 rgb(float r, float g, float b) { return vec3(r, g, b) / 255.0; }

  void main() {
    vec3 p = normalize(vSuperficie);
    // Misma convencion que latLonAVector3 (lib/globe/geo.ts): z = -cos(lat) * sin(lon)
    float lat = asin(clamp(p.y, -1.0, 1.0));
    float lon = atan(-p.z, p.x);
    float tierra = smoothstep(0.32, 0.68, texture2D(uMascara, vec2(lon / (2.0 * PI) + 0.5, lat / PI + 0.5)).r);

    float cosSol = dot(p, uSol);
    float dia = clamp((cosSol + 0.10) / 0.24, 0.0, 1.0);
    vec3 mar = mix(rgb(5.0, 11.0, 22.0), mix(rgb(14.0, 44.0, 74.0), rgb(28.0, 82.0, 122.0), clamp(cosSol, 0.0, 1.0)), dia);
    vec3 suelo = mix(rgb(27.0, 47.0, 70.0), mix(rgb(168.0, 160.0, 143.0), rgb(238.0, 230.0, 212.0), clamp(cosSol * 1.6, 0.0, 1.0)), dia);
    vec3 color = mix(mar, suelo, tierra);

    float franja = exp(-pow(cosSol / 0.07, 2.0));
    color = mix(color, rgb(79.0, 195.0, 255.0), franja * 0.2);

    // Husos horarios cada 30 grados
    float grados = degrees(lon);
    float huso = abs(mod(grados + 15.0, 30.0) - 15.0);
    float ancho = max(fwidth(huso), 0.0001);
    color = mix(color, rgb(190.0, 225.0, 255.0), (1.0 - smoothstep(0.0, ancho * 1.4, huso)) * 0.13 * step(abs(p.y), 0.985));

    float z = max(dot(vNormal, vViewDir), 0.0);
    color *= 0.55 + 0.45 * pow(z, 0.45);
    color = mix(color, rgb(79.0, 195.0, 255.0), pow(1.0 - z, 3.2) * 0.75);

    gl_FragColor = vec4(color, uOpacidad);
  }
`
