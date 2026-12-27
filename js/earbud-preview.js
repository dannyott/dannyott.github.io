// Tilt the exploded KiCad assembly toward the pointer, then return to the level still.
(() => {
  const canvas = document.querySelector('.pcb-preview canvas');
  if (!canvas) return;
  const card = canvas.closest('.card');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let requested = false, render, frame = 0, last = 0;
  let hovered = false, focused = false;
  let x = 0, y = 0, tx = 0, ty = 0, open = 0;

  function stop() {
    cancelAnimationFrame(frame);
    canvas.hidden = true;
    frame = x = y = open = 0;
  }
  function fallback() {
    render = null;
    stop();
  }
  function tick(time) {
    frame = 0;
    const dt = Math.max(0, Math.min(64, time - last));
    last = time;
    const follow = 1 - Math.exp(-dt / 90);
    x += (tx - x) * follow;
    y += (ty - y) * follow;
    const active = hovered || focused;
    open = active ? Math.min(1, open + dt / 650) : Math.max(0, open - dt / 480);
    if (!active && !open) return stop();
    canvas.hidden = false;
    render();
    if (open !== 1 || !active || Math.abs(tx-x) + Math.abs(ty-y) > .001)
      frame = requestAnimationFrame(tick);
  }
  function schedule() {
    if (reduced.matches || document.hidden) return stop();
    if (render) {
      if (!frame) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    } else if (!requested && (hovered || focused)) {
      requested = true;
      const script = document.createElement('script');
      script.src = 'js/earbud-mesh.js';
      script.onerror = fallback;
      script.onload = () => init().catch(fallback);
      document.head.append(script);
    }
  }
  function track(e) {
    if (e.pointerType === 'touch') return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const axis = t => Math.max(-1, Math.min(1, 2*t-1));
    tx = axis((e.clientX - rect.left) / rect.width);
    ty = axis((e.clientY - rect.top) / rect.height);
    hovered = true;
    schedule();
  }
  function leave() {
    hovered = false;
    tx = ty = 0;
    schedule();
  }
  card.addEventListener('pointerenter', track);
  card.addEventListener('pointermove', track);
  card.addEventListener('pointerleave', leave);
  card.addEventListener('pointercancel', leave);
  card.addEventListener('focus', () => { focused = card.matches(':focus-visible'); schedule(); });
  card.addEventListener('blur', () => { focused = false; schedule(); });
  window.addEventListener('blur', () => { focused = false; leave(); });
  document.addEventListener('visibilitychange', schedule);
  reduced.addEventListener('change', schedule);

  async function init() {
    const gl = canvas.getContext('webgl2', {alpha: true, antialias: true});
    if (!gl) return fallback();
    canvas.addEventListener('webglcontextlost', fallback);
    async function unpack(encoded) {
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Response(stream).arrayBuffer();
    }
    const boardData = await unpack(window.earbudMesh);
    delete window.earbudMesh;
    const program = gl.createProgram();
    function shader(kind, source) {
      const obj = gl.createShader(kind);
      gl.shaderSource(obj, source);
      gl.compileShader(obj);
      if (!gl.getShaderParameter(obj, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(obj));
      gl.attachShader(program, obj);
    }
    shader(gl.VERTEX_SHADER, `#version 300 es
      layout(location=0) in vec3 point;
      layout(location=1) in vec3 normal;
      layout(location=2) in vec3 color;
      uniform mat3 rot;
      uniform float lift;
      uniform vec2 scale, offset;
      out vec3 N, C;
      void main() {
        // KiCad mesh order: top components, underside components, board and copper.
        float travel = gl_VertexID < 22485 ? 5.3 : (gl_VertexID < 38971 ? -5.1 : 0.);
        vec3 v = rot * (point / 1800. + vec3(0., 0., travel * lift));
        gl_Position = vec4(v.xy * scale + offset, -v.z / 25., 1.);
        N = rot * normal;
        C = color;
      }`);
    shader(gl.FRAGMENT_SHADER, `#version 300 es
      precision highp float;
      in vec3 N, C;
      uniform float opacity;
      out vec4 pixel;
      void main() {
        vec3 n = normalize(N);
        if(n.z < 0.) n = -n;
        vec3 light = normalize(vec3(-.45,.65,1.));
        float diffuse = max(dot(n, light), 0.);
        float spec = pow(max(dot(n, normalize(light+vec3(0,0,1))),0.),32.);
        pixel = vec4(C*(.52+.62*diffuse+.16*max(n.x,0.))+.19*spec,opacity);
      }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('PCB shader link');
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    function buffer(target, view) {
      gl.bindBuffer(target, gl.createBuffer());
      gl.bufferData(target, view, gl.STATIC_DRAW);
    }
    function geometry(data) {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const count = new Uint32Array(data, 0, 1)[0];
      buffer(gl.ARRAY_BUFFER, new Uint8Array(data, 4, 12*count));
      [gl.SHORT, gl.BYTE, gl.UNSIGNED_BYTE].forEach((type, i) => {
        gl.vertexAttribPointer(i, 3, type, i !== 0, 0, [0,6,9][i]*count);
        gl.enableVertexAttribArray(i);
      });
      const indices = new Uint32Array(data, 4+12*count);
      buffer(gl.ELEMENT_ARRAY_BUFFER, indices);
      return {vao, length: indices.length};
    }
    // Keep a different export assembled until its component ranges are mapped.
    const mapped = new Uint32Array(boardData, 0, 1)[0] === 137529;
    const board = geometry(boardData);
    const uniform = name => gl.getUniformLocation(program, name);
    const rot = uniform('rot'), scale = uniform('scale'), offset = uniform('offset');
    const opacity = uniform('opacity'), lift = uniform('lift');
    const maskCount = window.earbudMaskCount || 0;
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(0, 0, canvas.width, canvas.height);
    render = () => {
      const ease = open * open * (3 - 2 * open);
      const yaw = .21 * x * ease;
      const pitch = -.60 + (-.59 + .21 * y) * ease;
      gl.uniform1f(lift, mapped ? ease : 0);
      const zoom = 1.045 - (.125 + .085 * Math.abs(x)) * ease;
      const c = Math.cos(yaw), s = Math.sin(yaw), u = Math.cos(pitch), v = Math.sin(pitch);
      const unit = Math.min(canvas.width/36, canvas.height/21)*2*zoom;
      gl.uniformMatrix3fv(rot, false, [c,s*v,-s*u, 0,u,v, s,-c*v,c*u]);
      gl.uniform2f(scale, unit/canvas.width, unit/canvas.height);
      gl.uniform2f(offset, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(opacity, 1);
      gl.bindVertexArray(board.vao);
      // Draw the translucent solder mask last, over the routed copper.
      const opaqueCount = board.length - maskCount;
      gl.drawElements(gl.TRIANGLES, opaqueCount, gl.UNSIGNED_INT, 0);
      gl.enable(gl.BLEND);
      gl.uniform1f(opacity, .48);
      gl.drawElements(gl.TRIANGLES, maskCount, gl.UNSIGNED_INT, opaqueCount * 4);
      gl.disable(gl.BLEND);
    };
    schedule();
  }
})();
