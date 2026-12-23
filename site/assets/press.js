// The hero's print: three halftone plates (yellow, coral, blue) laid down one pull at a time,
// then kept moving. Without WebGL the still image in site.css shows instead.
(() => {
  const bed = document.querySelector(".press .bed");
  const canvas = bed?.querySelector("canvas");
  const gl = canvas?.getContext("webgl", { antialias: false });
  if (!gl) return;

  const vertex = "attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }";
  const fragment = `
    precision highp float;
    uniform vec2 size;
    uniform float t, cell;
    uniform vec3 pulled;
    uniform vec2 shift;

    float arch(vec2 p) {
      return p.y > .06 ? length(p - vec2(0., .06)) - .92 : max(abs(p.x) - .92, -p.y - .98);
    }
    // Tone of each plate at a point: x yellow, y coral, z blue.
    vec3 art(vec2 p) {
      vec2 c = p - vec2(0., .24);
      float d = length(c), horizon = -.16;
      float ray = smoothstep(-.12, .12, sin(atan(c.y, c.x) * 14. + t * .22));
      vec3 sky = vec3(.95 - .55 * ray, .1 + ray * smoothstep(.3, 1.1, d) * .85,
        smoothstep(.45, 1.15, d) * .72);
      vec3 sun = vec3(1., clamp(.62 - c.y * 1.5, 0., 1.), 0.);
      vec3 tone = mix(sun, sky, smoothstep(.43, .435, d));
      tone *= 1. - .9 * smoothstep(.425, .43, d) * (1. - smoothstep(.465, .47, d));
      for (int i = 0; i < 5; i++) {
        float n = float(i);
        float crest = horizon - n * .17
          + (.028 + n * .012) * sin(p.x * (7. - n * .6) + n * 2.1 + t * (.5 + n * .13))
          + .02 * sin(p.x * 13. - t * .4 + n);
        float below = crest - p.y;
        if (below > 0.) {
          float fall = clamp(below / .2, 0., 1.);
          float glint = smoothstep(.34, 0., abs(p.x)) * fall;
          tone = below < .016 ? vec3(0.)
            : vec3(glint * .9, mod(n, 2.) * .55 * fall, 1. - .74 * fall);
        }
      }
      return tone;
    }
    float dots(vec2 px, float angle, float tone) {
      float s = sin(angle), c = cos(angle);
      vec2 g = fract(mat2(c, -s, s, c) * px / cell) - .5;
      float r = sqrt(clamp(tone, 0., 1.)) * .76;
      float aa = 1.1 / cell;
      return tone < .02 ? 0. : 1. - smoothstep(r - aa, r + aa, length(g));
    }
    float plate(vec2 px, vec2 off, float angle, int which, float done) {
      vec2 p = ((px + off) / size) * 2. - 1.;
      vec3 a = art(p);
      float tone = which == 0 ? a.x : which == 1 ? a.y : a.z;
      float edge = 1. - smoothstep(0., 2.5 / size.x, arch(p));
      return dots(px + off, angle, tone) * edge * step(1. - done * 2., p.y);
    }
    void main() {
      vec2 px = gl_FragCoord.xy;
      float y = plate(px, shift, 0.05, 0, pulled.x);
      float c = plate(px, -shift * .7, 1.31, 1, pulled.y);
      float b = plate(px, shift.yx * vec2(-.6, .6), .785, 2, pulled.z);
      vec3 ink = vec3(1.);
      ink *= mix(vec3(1.), vec3(1., .79, .16), y);
      ink *= mix(vec3(1.), vec3(1., .27, .35), c);
      ink *= mix(vec3(1.), vec3(.15, .24, .88), b);
      gl_FragColor = vec4(ink, 1.);
    }`;

  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const corner = gl.getAttribLocation(program, "a");
  gl.enableVertexAttribArray(corner);
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
  const at = (name) => gl.getUniformLocation(program, name);
  const uniforms = {
    size: at("size"),
    t: at("t"),
    cell: at("cell"),
    pulled: at("pulled"),
    shift: at("shift"),
  };

  const still = matchMedia("(prefers-reduced-motion: reduce)");
  const PULL = 620;
  const clamp = (n) => Math.min(1, Math.max(0, n));
  const pointer = { x: 0, y: 0 };
  const eased = { x: 0, y: 0 };
  let ratio = 1;
  let started = 0;
  let frame = 0;
  let seen = true;

  function resize() {
    ratio = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.round(canvas.clientWidth * ratio);
    canvas.height = Math.round(canvas.clientHeight * ratio);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (still.matches) draw(0);
  }

  function draw(now) {
    const age = still.matches ? 1e5 : now - started;
    const loose = Math.pow(1 - clamp((age - 3 * PULL) / 900), 3);
    eased.x += (pointer.x - eased.x) * 0.06;
    eased.y += (pointer.y - eased.y) * 0.06;
    gl.uniform2f(uniforms.size, canvas.width, canvas.height);
    gl.uniform1f(uniforms.t, still.matches ? 4 : age / 1000);
    gl.uniform1f(uniforms.cell, Math.max(5, canvas.clientWidth / 52) * ratio);
    gl.uniform3f(uniforms.pulled, clamp(age / PULL), clamp(age / PULL - 1), clamp(age / PULL - 2));
    gl.uniform2f(
      uniforms.shift,
      (loose * 9 + eased.x * 7) * ratio,
      (loose * 5 + eased.y * 7) * ratio,
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function loop(now) {
    started ||= now;
    draw(now);
    frame = seen && !still.matches ? requestAnimationFrame(loop) : 0;
  }

  new ResizeObserver(resize).observe(canvas);
  new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    if (seen && !frame && !still.matches) frame = requestAnimationFrame(loop);
  }).observe(canvas);
  document.querySelector(".hero").addEventListener("pointermove", (event) => {
    pointer.x = event.clientX / innerWidth - 0.5;
    pointer.y = event.clientY / innerHeight - 0.5;
  });
  still.addEventListener("change", () => (still.matches ? draw(0) : requestAnimationFrame(loop)));

  resize();
  bed.classList.add("live");
  bed.parentElement.classList.add("pull");
})();
