// Local KiCad export. Load on demand so the page also works from file://.
(() => {
  const root = document.querySelector('.pcb');
  const canvas = root.querySelector('canvas');
  const start = root.querySelector('[data-start]');
  const message = root.querySelector('[role=status]');
  const controls = root.querySelector('.pcb-controls');
  function fallback() {
    controls.hidden = canvas.hidden = true;
    root.querySelector('img').hidden = false;
    start.hidden = true;
    message.textContent = 'Interactive graphics unavailable. See both KiCad renders in section 4.';
  }
  start.onclick = () => {
    start.disabled = true;
    start.textContent = 'Loading PCB…';
    const script = document.createElement('script');
    script.src = '../js/earbud-mesh.js';
    script.onerror = fallback;
    script.onload = () => init().catch(error => { console.error(error); fallback(); });
    document.head.append(script);
  };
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
      uniform float elevation;
      uniform vec2 scale, offset;
      out vec3 N, C;
      void main() {
        vec3 v = rot * (point / 1800. + vec3(0.,0.,elevation));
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
    const board = geometry(boardData);
    const views = [...controls.querySelectorAll('.pcb-views button')];
    const stage = root.querySelector('.pcb-stage');
    let copper, loading, mode = 'board', requested = mode;
    function loadCopper() {
      return new Promise((resolve,reject) => {
        const source = document.createElement('script');
        source.src = '../js/earbud-copper.js';
        source.onerror = reject;
        source.onload = () => resolve(window.earbudCopper);
        document.head.append(source);
      }).then(async ({mesh,sizes}) => {
        delete window.earbudCopper;
        const model = geometry(await unpack(mesh));
        let first = 0;
        model.layers = sizes.map(length => {
          const offset = first*4;
          first += length;
          return {offset,length};
        });
        return model;
      });
    }
    const help = 'Drag or use arrow keys to rotate. Select Pan to move the board. Use + and − to zoom.';
    async function selectView(value) {
      requested = value;
      if (value !== 'board' && !copper) {
        message.textContent = 'Loading copper layers…';
        try {
          loading ||= loadCopper();
          copper = await loading;
        } catch {
          loading = null;
          if (requested === value) message.textContent = 'Could not load the copper layers. Select a layer to retry.';
          return;
        }
      }
      if (requested !== value) return;
      const compare = /^\d$/.test(mode) && /^\d$/.test(value);
      mode = value;
      stage.classList.toggle('copper', mode !== 'board');
      views.forEach(btn => btn.setAttribute('aria-pressed',String(btn.value === mode)));
      const descriptions = ['Front traces and pads.', 'Internal ground plane.', 'Internal power regions.', 'Back traces and pads.'];
      message.textContent = mode === 'board' ? help : mode === 'stack'
        ? 'L1 to L4, with spacing exaggerated for clarity. Drag to rotate or select a layer to isolate it.'
        : descriptions[Number(mode)] + ' Top and Bottom change the viewing side. Switch layers to compare at the same zoom.';
      if (compare) draw();
      else action('Reset');
    }
    const uniform = name => gl.getUniformLocation(program, name);
    const rot = uniform('rot'), scale = uniform('scale'), offset = uniform('offset');
    const elevation = uniform('elevation');
    const opacity = uniform('opacity');
    const maskCount = window.earbudMaskCount || 0;
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    let pitch, yaw, zoom, x, y;
    function draw() {
      const c = Math.cos(yaw), s = Math.sin(yaw), u = Math.cos(pitch), v = Math.sin(pitch);
      const unit = Math.min(canvas.width/36, canvas.height/21)*2*zoom;
      gl.uniformMatrix3fv(rot, false, [c,s*v,-s*u, 0,u,v, s,-c*v,c*u]);
      gl.uniform2f(scale, unit/canvas.width, unit/canvas.height);
      gl.uniform2f(offset, x, y);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(opacity, 1);
      if (mode === 'board') {
        gl.bindVertexArray(board.vao);
        gl.uniform1f(elevation, 0);
        // Draw the translucent solder mask last, over the routed copper.
        const opaqueCount = board.length - maskCount;
        gl.drawElements(gl.TRIANGLES, opaqueCount, gl.UNSIGNED_INT, 0);
        gl.enable(gl.BLEND);
        gl.uniform1f(opacity, .48);
        gl.drawElements(gl.TRIANGLES, maskCount, gl.UNSIGNED_INT, opaqueCount * 4);
        gl.disable(gl.BLEND);
      } else {
        gl.bindVertexArray(copper.vao);
        copper.layers.forEach(({length,offset}, i) => {
          if (mode !== 'stack' && Number(mode) !== i) return;
          gl.uniform1f(elevation, mode === 'stack' ? (1.5-i)*3.5 : 0);
          gl.drawElements(gl.TRIANGLES, length, gl.UNSIGNED_INT, offset);
        });
      }
    }
    function action(key) {
      if (['Top','Bottom','Reset'].includes(key)) {
        yaw = 0;
        pitch = key === 'Bottom' ? Math.PI : 0;
        if (key === 'Reset' && mode === 'board') { yaw = -.32; pitch = -.57; }
        if (key === 'Reset' && mode === 'stack') { yaw = -.045; pitch = -1.33; }
        zoom = 1;
        x = y = 0;
      } else if (key === '+' || key === '-') {
        zoom = Math.min(4, Math.max(.5, zoom*(key === '+' ? 1.25 : .8)));
        if (zoom <= 1) x = y = 0;
      } else if (key === 'ArrowLeft') yaw -= .16;
      else if (key === 'ArrowRight') yaw += .16;
      else if (key === 'ArrowUp') pitch += .16;
      else if (key === 'ArrowDown') pitch -= .16;
      else return;
      draw();
    }
    views.forEach(btn => btn.onclick = () => selectView(btn.value));
    controls.querySelectorAll(':scope > button').forEach(btn => btn.onclick = () => action(btn.value));
    canvas.onkeydown = e => {
      if (e.key.startsWith('Arrow') || ['+','-','=','Home'].includes(e.key)) {
        e.preventDefault();
        action(e.key === 'Home' ? 'Reset' : e.key === '=' ? '+' : e.key);
      }
    };
    let last;
    canvas.onpointerdown = e => {
      if (!e.isPrimary) return;
      canvas.setPointerCapture(e.pointerId);
      last = e;
    };
    canvas.onpointermove = e => {
      if (!last || !canvas.hasPointerCapture(e.pointerId)) return;
      const dx = e.clientX-last.clientX, dy = e.clientY-last.clientY;
      if (e.shiftKey || controls.querySelector('input').checked) {
        x = Math.max(-1,Math.min(1,x+2*dx/canvas.clientWidth));
        y = Math.max(-1,Math.min(1,y-2*dy/canvas.clientHeight));
      } else {
        yaw += dx*.012;
        pitch += dy*.012;
      }
      last = e;
      draw();
    };
    canvas.onlostpointercapture = () => { last = null; };
    root.querySelector('img').hidden = start.hidden = true;
    controls.hidden = canvas.hidden = false;
    message.textContent = help;
    function resize() {
      const ratio = Math.min(devicePixelRatio, 2.5);
      canvas.width = Math.round(canvas.clientWidth*ratio);
      canvas.height = Math.round(canvas.clientHeight*ratio);
      gl.viewport(0,0,canvas.width,canvas.height);
      draw();
    }
    action('Reset');
    new ResizeObserver(resize).observe(canvas);
    resize();
    canvas.focus({preventScroll:true});
  }
})();
