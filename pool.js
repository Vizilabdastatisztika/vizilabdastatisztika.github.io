// Medencevíz a fejlécekben (WebGL). A dashboard.py illeszti be mindkét sablonba a __POOL_JS__ jel helyére.
// Egyetlen vászon van, mindig a látható .pool elembe kerül. WebGL nélkül a CSS háttérszín marad.
const Pool=(()=>{
  const calm=matchMedia('(prefers-reduced-motion: reduce)'),night=matchMedia('(prefers-color-scheme: dark)');
  const cv=document.createElement('canvas');cv.className='poolwater';cv.setAttribute('aria-hidden','true');
  let gl=null,U={},host=null,seen=true,last=0,raf=0,n=0;const drops=new Float32Array(24).fill(-99),t0=performance.now(),SC=.75;
  const FS=`precision highp float;uniform vec2 R;uniform float T,N;uniform vec3 D[8];
  float caustic(vec2 uv,float t){vec2 p=mod(uv*6.2831853,6.2831853)-250.,i=p;float c=1.;
    for(int n=0;n<4;n++){float k=t*(1.-3.5/float(n+1));i=p+vec2(cos(k-i.x)+sin(k+i.y),sin(k-i.y)+cos(k+i.x));
      c+=1./length(vec2(p.x/(sin(i.x+k)/.005),p.y/(cos(i.y+k)/.005)));}
    c=1.17-pow(c/4.,1.4);return clamp(pow(abs(c),8.),0.,1.);}
  void main(){vec2 p=vec2(gl_FragCoord.x,R.y*${SC.toFixed(2)}-gl_FragCoord.y)/${SC.toFixed(2)};vec2 o=vec2(0.);float w=0.;
    for(int i=0;i<8;i++){float a=T-D[i].z;if(a<0.||a>3.)continue;vec2 d=p-D[i].xy;float l=length(d)+.001,r=(l-a*150.)/34.;
      float s=sin(l*.17-a*13.)*exp(-a*1.3)*exp(-r*r);w+=s;o+=d/l*s*9.;}
    o+=vec2(sin(p.y*.021+T*.7),cos(p.x*.017+T*.6))*3.;vec2 q=p+o;
    float y=p.y/R.y,x=p.x/R.x;
    vec3 c=mix(vec3(.020,.360,.860),vec3(.015,.235,.680),y);c=mix(c,vec3(.02,.50,.86),smoothstep(.35,1.1,x)*(1.-y)*.75);
    vec2 g=abs(fract(q/44.)-.5);c*=1.-.075*smoothstep(.470,.495,max(g.x,g.y));
    float k=caustic(q/520.,T*.32+20.);c+=vec3(.16,.42,.46)*k*mix(.50,.95,smoothstep(.2,1.,x));
    c+=vec3(.5,.7,.8)*w*.16;c=mix(c,c*vec3(.40,.50,.56),N);gl_FragColor=vec4(c,1.);}`;
  function init(){gl=cv.getContext('webgl',{antialias:false,alpha:false,powerPreference:'low-power'});if(!gl)return false;
    const sh=(t,s)=>{const x=gl.createShader(t);gl.shaderSource(x,s);gl.compileShader(x);return x},pr=gl.createProgram();
    gl.attachShader(pr,sh(gl.VERTEX_SHADER,'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}'));gl.attachShader(pr,sh(gl.FRAGMENT_SHADER,FS));gl.linkProgram(pr);
    if(!gl.getProgramParameter(pr,gl.LINK_STATUS)){gl=null;return false}
    gl.useProgram(pr);gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
    const a=gl.getAttribLocation(pr,'a');gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,2,gl.FLOAT,false,0,0);for(const u of ['R','T','N','D'])U[u]=gl.getUniformLocation(pr,u);return true}
  const now=()=>(performance.now()-t0)/1000;
  function paint(){if(!gl||!host)return;const W=host.clientWidth,H=host.clientHeight;if(!W||!H)return;const w=Math.round(W*SC),h=Math.round(H*SC);
    if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;gl.viewport(0,0,w,h)}
    const th=document.documentElement.dataset.theme;gl.uniform2f(U.R,W,H);gl.uniform1f(U.T,calm.matches?3:now());gl.uniform1f(U.N,th?+(th==='dark'):+night.matches);gl.uniform3fv(U.D,drops);gl.drawArrays(gl.TRIANGLES,0,3)}
  function loop(t){raf=0;if(!seen||document.hidden||calm.matches||!gl)return;if(t-last>30){last=t;paint()}raf=requestAnimationFrame(loop)}
  const wake=()=>{paint();if(!raf)raf=requestAnimationFrame(loop)};
  const io=new IntersectionObserver(e=>{seen=e.at(-1).isIntersecting;if(seen)wake()}),ro=new ResizeObserver(paint);
  document.addEventListener('visibilitychange',()=>document.hidden||wake());night.addEventListener('change',paint);document.addEventListener('vl-theme',paint);calm.addEventListener('change',wake);
  cv.addEventListener('webglcontextlost',()=>{gl=null;cv.remove()});
  const drop=(x,y)=>{drops.set([x,y,now()],n*3);n=(n+1)%8};
  let lx=0,ly=0;
  const move=e=>{const r=host.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;if(Math.hypot(x-lx,y-ly)>70){lx=x;ly=y;drop(x,y)}};
  return{drop,mount(el){if(!el||el===host)return;if(!gl&&!init())return;if(host){io.disconnect();ro.disconnect();host.removeEventListener('pointermove',move)}
    host=el;el.prepend(cv);el.addEventListener('pointermove',move);io.observe(el);ro.observe(el);wake()}}
})();
