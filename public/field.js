// Background light field: a slow iridescent current rendered on the GPU.
// Falls back to the CSS gradient underneath if WebGL is unavailable.
const FRAG = `
precision mediump float;
uniform vec2 r; uniform float t; uniform vec2 m;
float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a*n(p); p = p*2.03 + 7.1; a *= 0.5; } return v; }
void main(){
  vec2 uv = gl_FragCoord.xy / r; vec2 p = (gl_FragCoord.xy - 0.5*r) / r.y;
  p += (m - 0.5) * 0.08;
  float tt = t * 0.035;
  vec2 q = vec2(fbm(p*1.4 + tt), fbm(p*1.4 - tt + 3.7));
  float f = fbm(p*1.1 + 2.2*q + vec2(tt*1.6, -tt));
  // thin-film iridescence: hue drifts with the flow
  // constrained cool spectrum: cyan → violet → rose, never warm/muddy
  float k = fract(f*1.3 + q.x*0.7 + tt*0.3);
  vec3 c1 = vec3(0.36, 0.95, 1.0), c2 = vec3(0.61, 0.48, 1.0), c3 = vec3(1.0, 0.48, 0.82);
  vec3 spec = k < 0.5 ? mix(c1, c2, smoothstep(0.0, 0.5, k)) : mix(c2, mix(c3, c1, smoothstep(0.75, 1.0, k)), smoothstep(0.5, 0.75, k));
  float band = smoothstep(0.36, 0.88, f) * (0.55 + 0.45*q.y);
  vec3 col = vec3(0.012, 0.016, 0.04) + spec * band * 0.5;
  col += vec3(0.35, 0.3, 0.9) * pow(max(0.0, 1.0 - length(p - vec2(0.55, 0.42))), 3.0) * 0.18;
  col *= smoothstep(1.25, 0.2, length(p * vec2(0.8, 1.1)));           // vignette
  col += (h(gl_FragCoord.xy + t) - 0.5) * 0.012;                        // film grain, prevents banding
  gl_FragColor = vec4(col, 1.0);
}`;
const VERT = 'attribute vec2 a; void main(){ gl_Position = vec4(a, 0.0, 1.0); }';

export function mountField(canvas) {
  const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' });
  if (!gl) return;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'a');
  gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const uR = gl.getUniformLocation(prog, 'r'), uT = gl.getUniformLocation(prog, 't'), uM = gl.getUniformLocation(prog, 'm');

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const mouse = { x: 0.5, y: 0.5, tx: 0.5, ty: 0.5 };
  addEventListener('pointermove', (e) => { mouse.tx = e.clientX / innerWidth; mouse.ty = 1 - e.clientY / innerHeight; }, { passive: true });

  // Render at reduced resolution: the field is soft, and this keeps it cheap on any GPU.
  const scale = 0.5;
  const resize = () => { canvas.width = Math.ceil(innerWidth * scale); canvas.height = Math.ceil(innerHeight * scale); gl.viewport(0, 0, canvas.width, canvas.height); };
  addEventListener('resize', resize); resize();

  // While the page scrolls, hold the field still so the GPU only has to composite the scroll.
  let scrolling = false, idle = 0, queued = false;
  const tick = () => { if (!queued && !reduced && !document.hidden && !scrolling) { queued = true; requestAnimationFrame(frame); } };
  addEventListener('scroll', () => { scrolling = true; clearTimeout(idle); idle = setTimeout(() => { scrolling = false; tick(); }, 180); }, { passive: true });

  const t0 = performance.now();
  const frame = (now) => {
    queued = false;
    mouse.x += (mouse.tx - mouse.x) * 0.03; mouse.y += (mouse.ty - mouse.y) * 0.03;
    gl.uniform2f(uR, canvas.width, canvas.height);
    gl.uniform1f(uT, reduced ? 40 : (now - t0) / 1000 + 40);
    gl.uniform2f(uM, mouse.x, mouse.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    canvas.classList.add('on');
    tick();
  };
  document.addEventListener('visibilitychange', tick);
  queued = true; requestAnimationFrame(frame);
}
