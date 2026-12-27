// The two display meshes come from the SOLIDWORKS LOX plate assemblies.
(() => {
  const root = document.querySelector('.monolith-viewer');
  const canvas = root.querySelector('canvas');
  const still = root.querySelector('img');
  const note = root.querySelector('[role=status]');
  const select = root.querySelectorAll('[data-plate]');
  const bare = root.querySelector('[data-bare]');
  const pan = root.querySelector('[data-pan]');
  const gl = canvas.getContext('webgl2', {antialias:true, alpha:true});
  const cache = new Map();
  let target, model, pitch, yaw, zoom, x, y, last, scene, depth, shadow, light, frame;
  const help = 'Drag or use the arrow keys to rotate. Scroll to zoom when focused. Select Pan to move.';
  function fail() {
    canvas.hidden = true;
    still.hidden = false;
    root.querySelector('.model-actions').hidden = true;
    note.textContent = '3D unavailable. Showing the CAD render. Try another browser with WebGL 2 enabled.';
  }
  function program(vertex, fragment) {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const s = gl.createShader(type);
      gl.shaderSource(s,'#version 300 es\nprecision highp float;\n'+src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(p,s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    return p;
  }
  function rotation(a,b) {
    const c=Math.cos(a),s=Math.sin(a),u=Math.cos(b),v=Math.sin(b);
    return [c,u*s,v*s, -s,u*c,v*c, 0,-v,u];
  }
  function setup() {
    const common = `
      layout(location=0) in vec3 pos;
      uniform mat3 light;
      vec3 shadowSpace(vec3 p) {
        vec3 v = light*p;
        return vec3(v.xy,-v.z)/380.;
      }`;
    depth = program(common+`
      void main(){ gl_Position=vec4(shadowSpace(pos/120.),1.); }`, 'void main(){}');
    scene = program(common+`
      layout(location=1) in vec3 color;
      layout(location=2) in vec3 normal;
      uniform mat3 view;
      uniform vec3 center;
      uniform vec2 scale, offset;
      out vec3 vertex, albedo, projected, surfaceNormal;
      void main(){
        vec3 p = pos/120.;
        vertex = view*(p-center);
        gl_Position=vec4(vertex.xy*scale+offset,-vertex.z/420.,1.);
        projected=shadowSpace(p)*.5+.5;
        albedo=color;
        surfaceNormal=view*normal;
      }`, `
      in vec3 vertex, albedo, projected, surfaceNormal;
      uniform highp sampler2DShadow shadows;
      out vec4 pixel;
      void main(){
        vec3 n=normalize(surfaceNormal);
        if(n.z<0.)n=-n;
        vec3 key=normalize(vec3(-.4,.6,1.));
        float diffuse=max(dot(n,key),0.);
        float spec=pow(max(dot(n,normalize(vec3(-.4,.6,2.))),0.),30.);
        float visible=0.;
        for(int i=-1;i<=1;i++) for(int j=-1;j<=1;j++)
          visible+=texture(shadows,projected+vec3(vec2(i,j)/2048.,-.0012))/9.;
        float rim=pow(1.-abs(n.z),3.);
        vec3 base=albedo*(.48+.58*diffuse+.16*max(n.x,0.))+.26*spec+.09*rim;
        pixel=vec4(base*(.72+.28*visible),1.);
      }`);
    light=rotation(.6,-.65);
    shadow=gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D,shadow);
    gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,2048,2048);
    for (const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);
    frame=gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER,frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,shadow,0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
    if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw Error('Shadow buffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.enable(gl.DEPTH_TEST);
  }
  async function load(name) {
    await new Promise((resolve,reject)=>{
      const script=document.createElement('script');
      script.src='../js/monolith-'+name.toLowerCase()+'.js?v=8';
      script.onload=resolve;
      script.onerror=reject;
      document.head.append(script);
    });
    const encoded=window['monolith'+name];
    let bytes;
    if (Uint8Array.fromBase64) bytes=Uint8Array.fromBase64(encoded);
    else {
      const binary=atob(encoded);
      bytes=new Uint8Array(binary.length);
      for(let i=0;i<bytes.length;i++) bytes[i]=binary.charCodeAt(i);
    }
    delete window['monolith'+name];
    const data=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const [count,plate]=new Uint32Array(data,0,2);
    // The mesh stores X/Y/Z separately and signed index deltas in three byte planes.
    const coords=new Int16Array(data,8,3*count);
    const positions=new Int16Array(3*count);
    for(let i=0;i<count;i++){
      positions[3*i]=coords[i];
      positions[3*i+1]=coords[count+i];
      positions[3*i+2]=coords[2*count+i];
    }
    coords.set(positions);
    const packed=new Uint8Array(data,8+12*count);
    const length=packed.length/3;
    const indices=new Uint32Array(length);
    let id=0;
    for(let i=0;i<length;i++){
      const delta=packed[i] | (packed[length+i]<<8) | (packed[2*length+i]<<16);
      id+=(delta>>>1)^-(delta&1);
      indices[i]=id;
    }
    const vao=gl.createVertexArray();
    gl.bindVertexArray(vao);
    function upload(type,array){
      gl.bindBuffer(type,gl.createBuffer());
      gl.bufferData(type,array,gl.STATIC_DRAW);
    }
    upload(gl.ARRAY_BUFFER,new Uint8Array(data,8,12*count));
    gl.vertexAttribPointer(0,3,gl.SHORT,false,0,0);
    gl.vertexAttribPointer(1,3,gl.UNSIGNED_BYTE,true,0,6*count);
    gl.enableVertexAttribArray(0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(2,3,gl.BYTE,true,0,9*count);
    gl.enableVertexAttribArray(2);
    upload(gl.ELEMENT_ARRAY_BUFFER,indices);
    const center=[0,1,2].map(axis=>{
      let min=Infinity,max=-Infinity;
      for (const id of indices.subarray(0,plate)) {
        const v=positions[3*id+axis]/120;
        min=Math.min(min,v);max=Math.max(max,v);
      }
      return (min+max)/2;
    });
    return {vao,plate,center,count:indices.length};
  }
  function render(program) {
    gl.bindVertexArray(model.vao);
    gl.useProgram(program);
    gl.uniformMatrix3fv(gl.getUniformLocation(program,'light'),false,light);
    gl.clear(gl.DEPTH_BUFFER_BIT|gl.COLOR_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES,bare.checked?model.plate:model.count,gl.UNSIGNED_INT,0);
  }
  function draw(updateShadow=false) {
    if (!model) return;
    if(updateShadow) {
      gl.bindFramebuffer(gl.FRAMEBUFFER,frame);
      gl.viewport(0,0,2048,2048);
      render(depth);
      gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    }
    const {width:w,height:h}=canvas;
    const size=Math.min(w/670,h/(bare.checked?465:575))*2*zoom;
    gl.viewport(0,0,w,h);
    gl.useProgram(scene);
    const loc=k=>gl.getUniformLocation(scene,k);
    gl.uniformMatrix3fv(loc('view'),false,rotation(yaw,pitch));
    gl.uniform3fv(loc('center'),bare.checked?model.center:[0,0,target==='Top'?-35:-18]);
    gl.uniform2f(loc('scale'),size/w,size/h);
    gl.uniform2f(loc('offset'),x,y);
    render(scene);
  }
  function resize(){
    const ratio=Math.min(2.5,Math.max(1.6,devicePixelRatio));
    canvas.width=Math.round(canvas.clientWidth*ratio);
    canvas.height=Math.round(canvas.clientHeight*ratio);
    draw();
  }
  function action(key,update=false){
    switch(key){
      case 'reset': case 'Home': case 'plan':
        yaw=key==='plan'?0:-.60;
        pitch=key==='plan'?0:-.88;
        x=y=0;
        zoom=1;
        if(key==='plan'){
          const side=bare.checked?(target==='Top'?457:394):475;
          const {width:w,height:h}=canvas;
          const fit=Math.min(w/670,h/(bare.checked?465:575));
          if(fit>0) zoom=.88*Math.min(w,h)/(side*fit);
        }
        break;
      case '+': case '=': zoom=Math.min(5,zoom*1.2); break;
      case '-': zoom=Math.max(.5,zoom/1.2); break;
      case 'ArrowLeft': yaw-=.14; break;
      case 'ArrowRight': yaw+=.14; break;
      case 'ArrowUp': pitch+=.14; break;
      case 'ArrowDown': pitch-=.14; break;
      default: return;
    }
    draw(update);
  }
  async function choose(name){
    target=name;
    select.forEach(b=>{
      b.setAttribute('aria-pressed',String(b.dataset.plate===name));
    });
    model=null;
    canvas.hidden=true;
    still.src='../assets/img/parsec/'+(name==='Top'?'upper':'lower')+'.webp';
    still.alt=name+' LOX plate assembly';
    still.hidden=false;
    if(!scene) return fail();
    note.textContent='Loading '+name.toLowerCase()+' plate…';
    try {
      if(!cache.has(name))cache.set(name,load(name));
      const next=await cache.get(name);
      if(name!==target) return;
      model=next;
      canvas.setAttribute('aria-label',name+' LOX plate, interactive 3D model');
      still.hidden=true;
      canvas.hidden=false;
      root.querySelector('.model-actions').hidden=false;
      note.textContent=help;
      action('reset',true);
      resize();
    } catch(e) {
      cache.delete(name);
      if(name===target) fail();
      console.error(e);
    }
  }
  select.forEach(b=>b.onclick=()=>choose(b.dataset.plate));
  root.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>action(b.dataset.view));
  bare.onchange=()=>action('reset',true);
  canvas.onkeydown=e=>{
    if(e.key.startsWith('Arrow')||['Home','+','=','-'].includes(e.key)){
      e.preventDefault();action(e.key);
    }
  };
  canvas.addEventListener('wheel',e=>{
    if(document.activeElement!==canvas||e.ctrlKey)return;
    e.preventDefault();action(e.deltaY<0?'+':'-');
  },{passive:false});
  canvas.onpointerdown=e=>{
    if(!e.isPrimary)return;
    canvas.focus({preventScroll:true});
    canvas.setPointerCapture(e.pointerId);
    last=e;
  };
  canvas.onpointermove=e=>{
    if(!last||!canvas.hasPointerCapture(e.pointerId))return;
    const dx=e.clientX-last.clientX,dy=e.clientY-last.clientY;
    if(pan.checked||e.shiftKey){
      x=Math.min(3,Math.max(-3,x+2*dx/canvas.clientWidth));
      y=Math.min(3,Math.max(-3,y-2*dy/canvas.clientHeight));
    }else{
      yaw+=dx*.011;pitch+=dy*.011;
    }
    last=e;draw();
  };
  canvas.onlostpointercapture=()=>{last=null;};
  canvas.addEventListener('webglcontextlost',()=>{scene=null;fail();});
  try { if(gl)setup(); } catch(e){scene=null;console.error(e);}
  new ResizeObserver(resize).observe(canvas);
  choose('Top');
})();
