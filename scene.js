'use strict';
// Small, dependency-free mesh renderer. X is right, Y is up, +Z is forward.
const Scene = (() => {
  const canvas = document.getElementById('view');
  const gl = canvas.getContext('webgl', {alpha:false, antialias:true});
  function fail(message) {
    const error = document.getElementById('error');
    error.textContent = message;
    error.hidden = false;
    throw Error(message);
  }
  if (!gl) fail('This browser has 3D graphics turned off. Open index.html in Edge or Chrome with graphics acceleration enabled.');
  const {sin,cos,PI,hypot} = Math, tau=2*PI;
  let seed=903;
  const rand=()=> (seed=seed*16807%2147483647)/2147483647;
  const add=(a,b)=>a.map((v,i)=>v+b[i]);
  const sub=(a,b)=>a.map((v,i)=>v-b[i]);
  const mul=(a,k)=>a.map(v=>v*k);
  const unit=a=>mul(a,1/(hypot(...a)||1));
  const cross=([x,y,z],[a,b,c])=>[y*c-z*b,z*a-x*c,x*b-y*a];
  const rgb=c=>[(c>>16)/255,(c>>8&255)/255,(c&255)/255];
  function program(vertex,fragment) {
    const p=gl.createProgram();
    for(const [type,source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
      const s=gl.createShader(type);
      gl.shaderSource(s,'precision highp float;precision highp int;\n'+source);
      gl.compileShader(s);
      if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) fail(gl.getShaderInfoLog(s));
      gl.attachShader(p,s);
    }
    gl.bindAttribLocation(p,0,'pos');
    gl.bindAttribLocation(p,1,'normal');
    gl.bindAttribLocation(p,2,'color');
    gl.linkProgram(p);
    if(!gl.getProgramParameter(p,gl.LINK_STATUS)) fail(gl.getProgramInfoLog(p));
    const u={p};
    for(let i=0;i<gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);++i) {
      const name=gl.getActiveUniform(p,i).name;
      u[name]=gl.getUniformLocation(p,name);
    }
    return u;
  }
  const noise=`
    float hash(vec2 p){
      vec3 h=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
      h+=dot(h,h.yzx+33.33);
      return fract((h.x+h.y)*h.z);
    }
    float noise(vec2 p){
      vec2 i=floor(p),t=fract(p);t=t*t*(3.-2.*t);
      return mix(mix(hash(i),hash(i+vec2(1,0)),t.x),mix(hash(i+vec2(0,1)),hash(i+1.),t.x),t.y);
    }`;
  const sky=program(`attribute vec2 pos;varying vec2 uv;
    void main(){uv=pos;gl_Position=vec4(pos,1.,1.);}`,`
    varying vec2 uv;uniform vec2 lens;uniform mat3 camera;uniform float time;
    ${noise}
    void main(){
      vec3 ray=normalize(camera*vec3(uv*lens,1.));
      float y=max(ray.y,0.);
      vec3 col=mix(vec3(1.,.84,.62),vec3(.21,.67,.83),smoothstep(.01,.55,y));
      col=mix(col,vec3(.045,.27,.54),smoothstep(.35,.93,y));
      vec2 p=ray.xz/(y+.055)*vec2(1.75,4.8)+vec2(time*.013,0.);
      float clouds=noise(p)*.55+noise(p*2.2)*.26+noise(p*5.)*.14+noise(p*12.)*.05;
      col=mix(col,vec3(1.,.96,.86),smoothstep(.54,.75,clouds)*smoothstep(0.,.25,y)*.82);
      float d=distance(ray,normalize(vec3(.24,.475,1.)));
      col=mix(col,vec3(1.,.84,.51),.62*exp(-d*5.));
      col+=vec3(1.,.66,.32)*(.023/(d+.053)+.19*exp(-d*7.));
      col=mix(col,vec3(1.,1.,.98),1.-smoothstep(.050,.053,d));
      gl_FragColor=vec4(col,1.);
    }`);
  const light=`
    const vec3 sun=vec3(-.600,.739,-.308);
    vec3 fromSun(vec3 p){
      return vec3(dot(vec3(.457,0.,-.890),p),dot(vec3(.658,.674,.338),p),-dot(sun,p))/40.;
    }`;
  const shadow=program(`attribute vec3 pos;${light}
    void main(){gl_Position=vec4(fromSun(pos),1.);}`,`
    void main(){float d=gl_FragCoord.z*255.;gl_FragColor=vec4(floor(d)/255.,fract(d),0.,1.);}`);
  const solid=program(`
    attribute vec3 pos,normal;attribute vec4 color;
    uniform mat3 camera,model;uniform vec3 eye,offset;uniform vec2 lens;
    varying vec3 world,n;varying vec4 paint;
    void main(){
      world=model*pos+offset;n=normalize(model*normal);paint=color;
      vec3 p=(world-eye)*camera;
      gl_Position=vec4(p.xy/lens,p.z*1.0006-.08002,p.z);
    }`, `
    uniform sampler2D map;uniform vec3 eye;uniform float flash;uniform int hand;
    varying vec3 world,n;varying vec4 paint;
    ${light}
    ${noise}
    float test(vec3 uv,vec2 d){
      vec2 z=texture2D(map,uv.xy+d/2048.).rg;
      return step(uv.z,z.r+z.g/255.);
    }
    void main(){
      float dist=distance(world,eye);
      vec3 uv=fromSun(world+n*.032)*.5+.5;uv.z-=.0007;
      float direct=1.;
      if(hand==0 && max(abs(uv.x-.5),abs(uv.y-.5))<.496 && dot(n,sun)>0.){
        direct=.25*(test(uv,vec2(-.5,-.5))+test(uv,vec2(.5,-.5))+test(uv,vec2(-.5,.5))+test(uv,vec2(.5,.5)));
      }
      vec3 base=paint.rgb;
      float mode=paint.a;
      if(mode>1.5 && mode<2.5){
        vec2 p=world.xz;
        float dune=noise(p*vec2(.5,1.3));
        float grit=noise(p*9.);
        float track=abs(abs(p.x+sin(p.y*.17)*1.85-1.)-1.17);
        base*=.91+.15*dune+.09*(grit-.5)-.095*(1.-smoothstep(.10,.23,track))*(.7+step(.44,fract(p.y*4.))*.3);
      }else if(mode>2.5 && mode<3.5){
        base*=.92+.1*noise(vec2(world.x+world.z,world.y*8.))+.045*noise(world.xy*2.);
      }
      vec3 ambient=vec3(.51,.53,.62)+n.y*vec3(.10,.135,.155);
      ambient+=max(0.,-n.y)*vec3(.23,.10,.02);
      vec3 col=base*(ambient+vec3(.64,.56,.41)*max(0.,dot(n,sun))*direct);
      if(mode<.5){
        float rim=pow(1.-abs(dot(normalize(eye-world),n)),4.);
        col+=vec3(.17,.19,.2)*rim;
        col+=vec3(.16,.15,.125)*pow(max(dot(normalize(normalize(eye-world)+sun),n),0.),16.);
      }
      if(mode>.5 && mode<1.5)col=base;
      if(flash<0.)col=mix(col,vec3(.10,.93,1.),-flash);
      else col=mix(col,vec3(1.,.84,.62),flash);
      float haze=smoothstep(2.,95.,dist)*.83+.09*smoothstep(1.,20.,dist);
      col=mix(col,vec3(1.,.761,.557),haze);
      col+=(hash(gl_FragCoord.xy)-.5)*.025;
      gl_FragColor=vec4(col,1.);
    }`);
  const sprite=program(`
    attribute vec2 pos;uniform vec3 center;uniform vec2 size,lens;uniform mat3 camera;uniform vec3 eye;uniform int ground;varying vec2 uv;
    void main(){
      uv=pos;vec2 s=pos*size;
      vec3 p=(center-eye)*camera;
      if(ground==1)p+=vec3(s.x,0.,s.y)*camera;else p.xy+=s;
      gl_Position=vec4(p.xy/lens,p.z*1.0006-.08002,p.z);
    }`, `
    varying vec2 uv;uniform vec4 tint;uniform int ground;
    void main(){
      float r=length(uv);
      float a=ground==1 ? 1.-smoothstep(.1,1.,r) : pow(max(1.-r,0.),3.);
      gl_FragColor=vec4(tint.rgb,tint.a*a);
    }`);
  function buffer(data){
    const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);
    gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);
    return {b,count:data.length/10};
  }
  const screen=buffer([-1,-1,1,-1,-1,1,1,1]);
  function bind(mesh){
    gl.bindBuffer(gl.ARRAY_BUFFER,mesh.b);
    gl.enableVertexAttribArray(0);
    if(mesh===screen){
      gl.disableVertexAttribArray(1);gl.disableVertexAttribArray(2);
      gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
    }else{
      gl.enableVertexAttribArray(1);gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(0,3,gl.FLOAT,false,40,0);
      gl.vertexAttribPointer(1,3,gl.FLOAT,false,40,12);
      gl.vertexAttribPointer(2,4,gl.FLOAT,false,40,24);
    }
  }
  let vertices=[];
  function bake(){const mesh=buffer(vertices);vertices=[];return mesh;}
  function face(points,c,mode=0,normal){
    const a=points[0],n=normal||unit(cross(sub(points[1],a),sub(points[2],a))),color=rgb(c);
    for(let i=1;i<points.length-1;i++){
      for(const p of [a,points[i],points[i+1]])vertices.push(...p,...n,...color,mode);
    }
  }
  // Extrude a chamfered rectangle along the Z axis.
  function box(x,y,z,w,h,d,c,cut=0,mode=0){
    w/=2;h/=2;d/=2;const b=Math.min(cut,w*.98,h*.98);
    const xy=b ? [[-w+b,-h],[w-b,-h],[w,-h+b],[w,h-b],[w-b,h],[-w+b,h],[-w,h-b],[-w,-h+b]] : [[-w,-h],[w,-h],[w,h],[-w,h]];
    const f=xy.map(([u,v])=>[x+u,y+v,z-d]),r=xy.map(([u,v])=>[x+u,y+v,z+d]);
    face(f,c,mode,[0,0,-1]);face(r,c,mode,[0,0,1]);
    for(let i=0;i<xy.length;i++){
      let j=(i+1)%xy.length;face([f[i],f[j],r[j],r[i]],c,mode);
    }
  }
  function pipe(a,b,r,c,sides=8,r2=r,mode=0){
    const n=unit(sub(b,a)),u=unit(cross(n,Math.abs(n[1])>.9?[1,0,0]:[0,1,0])),v=cross(n,u);
    const lo=[],hi=[];
    for(let i=0;i<sides;i++){
      const t=tau*i/sides,q=add(mul(u,cos(t)),mul(v,sin(t)));
      lo.push(add(a,mul(q,r)));hi.push(add(b,mul(q,r2)));
    }
    face(lo,c,mode,mul(n,-1));face(hi,c,mode,n);
    for(let i=0;i<sides;i++){
      let j=(i+1)%sides;face([lo[i],lo[j],hi[j],hi[i]],c,mode);
    }
  }
  const dark=0x1c2732,black=0x0c141b,steel=0x475568,white=0xe5dec8,orange=0xff8617,gold=0xffb01e,red=0xff3214;
  const obstacles=[];
  function cover(x,z,w,h,d,c){
    obstacles.push({x,z,w:w/2,d:d/2,h});box(x,h/2,z,w,h,d,c,0,3);
  }
  function crate(x,z,w,h,d){
    cover(x,z,w,h,d,0x454854);
    const paint=rand()<.5?0xb96933:0x8d8571;
    for(const s of [-1,1]){
      for(const j of [-1,1]){
        box(x+s*(w/2-.09),h/2,z+j*(d/2-.09),.22,h,.22,dark);
        box(x+s*(w/2-.09),h-.25,z+j*(d/2-.09),.24,.12,.24,gold);
      }
      box(x,h*.5,z+s*(d/2-.025),w-.5,h-.42,.1,paint,.13);
      box(x+s*(w/2-.025),h*.5,z,.1,h-.42,d-.5,paint);
      for(let i=-1;i<=1;i++){
        box(x+.24*w*i,h*.5,z+s*(d/2+.03),.105,h-.46,.08,steel);
        box(x+s*(w/2+.03),h*.5,z+.24*d*i,.08,h-.46,.105,steel);
      }
      box(x-.13*w,h*.64,z+s*(d/2+.032),.37,.18,.025,white);
    }
    for(let y of [.1,h-.1])box(x,y,z,w+.04,.19,d+.04,0x35393f);
  }
  function tower(x,z,h){
    box(x,h/2,z,5,h,5,0xd6b797,0,3);
    box(x,h-1,z,5.1,2,5.1,0xb54b27);
    box(x,h,z,6.3,.5,6,dark);
    box(x,h+1,z,5.3,1.7,5,0x224152);
    for(let i=-2;i<=2;i++){
      box(x+i*1.28,h+1,z,.12,1.8,5.18,dark);
      box(x,h+1,z+i*1.2,5.44,1.8,.12,dark);
    }
    box(x,h+2,z,6.2,.48,5.9,0xdac4a3);
    box(x,h+2.28,z,6.34,.15,6.05,dark);
    for(const i of [-1,1]){
      box(x+2.25*i,h*.5,z-2.57,.26,h,.25,steel);
      const a=x+1.65*i;
      pipe([a,h+2,z],[a,h+6+i,z],.066,dark);
      box(a,h+6+i,z,.14,.24,.13,red,0,1);
      for(let k=0;k<3;k++)box(a,h+4+.32*k+i,z,1-k*.2,.046,.06,dark);
    }
    const y=h-3.7;
    for(const i of [-1,1]){
      box(x-.72+i*.46,y,z-2.53,.27,1.84,.05,dark);
      box(x-.72,y+i*.83,z-2.53,1,.27,.06,dark);
    }
    box(x+.72,y+.83,z-2.53,1.18,.27,.05,dark);
    pipe([x+1.14,y+.8,z-2.54],[x+.39,y-.9,z-2.54],.15,dark,6);
  }
  function wire(a,b,sag){
    let p=a;
    for(let i=1;i<=16;i++){
      const t=i/16,q=add(a,mul(sub(b,a),t));q[1]-=sag*4*t*(1-t);
      pipe(p,q,.032,dark,4);p=q;
    }
  }
  function terrain(){
    face([[-90,0,-90],[-90,0,90],[90,0,90],[90,0,-90]],0xe6a86c,2);
    // Layered sandstone mesas, receding into the dust.
    for(let layer=0;layer<2;layer++)for(let i=0;i<46;i++){
      const a=tau*(i+rand()*.46)/46,dist=35+rand()*11+layer*29;
      const x=sin(a)*dist,z=cos(a)*dist,r=4+rand()*5+layer*4;
      const h=(6+rand()*15+layer*12)*(cos(a)>.87?.57:1);
      const colors=[0xa3482c,0xbc5430,0xcc6539,0xdb7944,0xec9855];
      let p=[x,-1,z],radius=r*1.36;
      for(let j=0;j<5;j++){
        const q=[x+rand()-.5,h*[.32,.58,.64,.94,1][j],z+rand()-.5];
        const next=r*[1,.87,.88,.78,.66][j];
        pipe(p,q,radius,colors[j],7,next,3);p=q;radius=next;
      }
    }
    for(let s of [-1,1]){
      for(let i=-5;i<=5;i++){
        const h=2.6+(i%4===0?.65:0);
        box(i*4,h/2,s*22,3.96,h,.7,0xb49a81,0,3);
        box(i*4,2.12,s*22,3.98,.24,.74,0xd76127);
        box(i*4,h,s*22,4,.15,.84,steel);
        box(s*22,h/2,i*4,.7,h,3.96,0xb49a81,0,3);
        box(s*22,2.12,i*4,.74,.24,3.98,0xd76127);
        box(s*22,h,i*4,.84,.15,4,steel);
      }
      for(let i of [-18,-6,6,18]){
        pipe([i,0,s*22],[i,7,s*22],.145,0x594238);
        box(i,6.65,s*22,1.6,.15,.18,dark);
        if(i<18){
          wire([i,7,s*22],[i+12,7,s*22],1.35);
          wire([i+.6,6.7,s*22],[i+12.6,6.7,s*22],1.7);
        }
      }
    }
    tower(18,13,10.8);obstacles.push({x:18,z:13,w:2.6,d:2.6,h:13});
    tower(-12,25,8.7);tower(8,-26,9);tower(-26,0,12);
    wire([16,12,13],[6,7,22],2);wire([16,11.6,13],[6,6.7,22],2.5);
    wire([18,12,13],[22,6,-8],3.5);
    for(let a of [[-7,1,4,2.6,3],[10,4,4,2.7,3],[-11,-12,5,2.8,3],[13,-10,4,2.6,4],[-12,13,5,2.8,3],[3,14,4,2.2,3],[-2,-17,5,2.6,3],[-18,-4,3,2,3],[6,-3,2.4,1.65,2.4],[-3,9,2.6,1.7,2.6]])crate(...a);
    for(let i=0;i<820;i++){
      const x=rand()*53-26,z=rand()*53-26,r=(.025+rand()**5*.12)*(Math.max(Math.abs(x),Math.abs(z))>19?4:1);
      pipe([x,-.02,z],[x+.03,r*.54,z],r,rand()>.5?0xc58656:0xda9a65,5,r*.62,3);
    }
    for(let i=0;i<100;i++){
      const x=rand()*43-21,z=rand()*43-21;
      if(Math.abs(x)<4)continue;
      for(let k=0;k<9;k++){
        const t=k*2.4,r=rand()*.4;
        face([[x-.054,0,z-.045],[x+.054,0,z+.045],[x+sin(t)*r,.15+rand()*.33,z+cos(t)*r]],k%2?0xa59846:0x947339,3,[0,1,0]);
      }
    }
    return bake();
  }
  const arena=terrain();
  // Orthographic shadow map for the fixed parts of the outpost.
  const map=gl.createTexture(),frame=gl.createFramebuffer(),depth=gl.createRenderbuffer();
  gl.bindTexture(gl.TEXTURE_2D,map);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,2048,2048,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  for(let k of [gl.TEXTURE_MAG_FILTER,gl.TEXTURE_MIN_FILTER])gl.texParameteri(gl.TEXTURE_2D,k,gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER,frame);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,map,0);
  gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
  gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,2048,2048);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
  gl.viewport(0,0,2048,2048);gl.clearColor(1,1,1,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);gl.useProgram(shadow.p);bind(arena);gl.drawArrays(gl.TRIANGLES,0,arena.count);
  gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  function buildDrone(boss=false){
    // Ceramic shell, central optical array and two independent lift engines.
    const shell=boss?0x34384a:white,trim=boss?0xd52039:orange;
    box(0,0,.04,1.48,.95,1.1,dark,.28);
    box(0,.065,-.12,1.57,.88,.82,shell,.24);
    box(0,.24,-.35,1.33,.44,.43,trim,.12);
    box(0,.04,-.49,1.42,.62,.22,steel,.17);
    box(0,.04,-.57,1.31,.52,.18,black,.16);
    box(0,.048,-.666,1.04,.081,.028,0xff2607,.04,1);
    box(0,-.376,-.32,.91,.28,.46,dark,.10);
    for(let i=-3;i<=3;i++)box(i*.093,-.392,-.56,.049,.122,.06,black,.01);
    pipe([0,.05,-.57],[0,.05,-.69],.302,steel,12,.274);
    pipe([0,.05,-.69],[0,.05,-.74],.237,black,12,.23);
    pipe([0,.05,-.744],[0,.05,-.77],.183,0xfe2d05,12,.162,1);
    pipe([0,.05,-.772],[0,.05,-.79],.106,0xffed9f,12,.087,1);
    box(0,.494,.03,.57,.12,.69,steel,.03);
    for(let i=-1;i<=1;i++)box(i*.148,.561,.02,.075,.021,.48,black);
    for(const s of [-1,1]){
      box(s*.92,.05,.04,.57,.34,.52,steel,.07);
      box(s*.93,.06,-.235,.32,.11,.061,orange,.018);
      pipe([s*.47,.37,.28],[s*.63,.89,.48],.038,dark,6,.02);
      box(s*.63,.89,.48,.056,.061,.056,red,0,1);
      const x=s*1.37;
      box(x,.112,.013,.736,.925,1.03,dark,.146);
      box(x,.205,.06,.79,.818,.77,shell,.15);
      box(x,.215,-.23,.813,.817,.216,trim,.15);
      box(x,.18,-.414,.79,.72,.335,shell,.163);
      if(boss){
        box(x,.56,-.09,.83,.28,1.13,trim,.09);
        box(x,.57,-.66,.53,.052,.025,0xff6240,0,1);
        box(s*.76,.14,-.12,.29,1.05,.82,shell,.08);
        for(let i=-1;i<=1;i++)box(s*.76,.14+i*.2,-.55,.17,.07,.04,trim,.02,1);
      }
      box(x,.194,-.59,.568,.441,.046,steel,.085);
      box(x,.194,-.618,.466,.36,.027,black,.063);
      for(let i=-1;i<2;i++)box(x,.18+i*.094,-.641,.352,.04,.04,i===1?red:steel,.01,i===1?1:0);
      box(x+s*.39,.14,0,.067,.45,.55,dark,.025);
      box(x+s*.429,.14,-.11,.018,.25,.083,gold);
      pipe([x,-.26,0],[x,-.51,0],.35,black,10,.30);
      pipe([x,-.5,0],[x,-.58,0],.295,steel,10,.32);
      pipe([x,-.582,0],[x,-.623,0],.245,0xff6517,10,.216,1);
      pipe([x,-.625,0],[x,-.68,0],.176,0xffec91,10,.12,1);
      box(s*.64,-.38,.04,.284,.32,.56,dark,.066);
      pipe([s*.64,-.41,-.14],[s*.64,-.41,-.702],.12,steel);
      pipe([s*.64,-.41,-.61],[s*.64,-.41,-.815],.138,black);
      pipe([s*.64,-.41,-.817],[s*.64,-.41,-.823],.073,0xcd460e,8,.068,1);
      for(let i of [-1,1])box(s*.56,.04+i*.145,-.663,.044,.044,.021,white,.009);
    }
    return bake();
  }
  function buildGun(){
    const gunmetal=0x313b47,paint=0xe49419;
    box(0,-.035,-.12,.166,.22,.31,black,.035);
    box(0,0,.02,.151,.189,.48,gunmetal,.03);
    box(0,.017,.05,.16,.121,.353,paint,.023);
    box(0,.019,-.14,.17,.112,.065,dark,.025);
    box(0,.06,.356,.124,.143,.306,dark,.028);
    box(0,.044,.339,.138,.123,.183,paint,.02);
    box(0,.068,.477,.14,.105,.067,steel,.022);
    pipe([0,.067,.493],[0,.067,.705],.043,black,10);
    pipe([0,.067,.623],[0,.067,.734],.056,gunmetal,10);
    for(let i=0;i<4;i++)box(0,.068,.632+.023*i,.116,.024,.01,black);
    box(0,.134,.16,.101,.038,.634,black,.012);
    for(let i=0;i<17;i++)box(0,.156,-.154+i*.037,.107,.017,.019,gunmetal,.005);
    box(0,.18,.041,.177,.041,.157,steel,.01);
    box(0,.195,.041,.155,.037,.122,black,.009);
    for(const s of [-1,1]){
      box(s*.069,.244,.031,.023,.112,.08,gunmetal,.007);
      box(s*.069,.238,-.012,.015,.024,.009,0x64ffe8,0,1);
      box(s*.078,.042,.057,.015,.05,.208,dark,.004);
      for(let i=0;i<5;i++)box(s*.077,.049,.269+i*.032,.012,.042,.019,black);
      box(s*.086,.043,-.053,.013,.073,.04,steel,.004);
    }
    box(0,.3,.031,.157,.022,.082,gunmetal,.009);
    box(0,.205,.47,.021,.081,.02,black);
    box(0,.245,.47,.015,.016,.018,red,0,1);
    box(0,.101,-.123,.126,.057,.11,steel,.014);
    box(0,.1,-.181,.096,.027,.01,black);
    for(let i=-2;i<=2;i++)box(i*.016,.1,-.187,.011,.012,.002,0x5bfff2,0,1);
    pipe([-.341,-.32,.076],[-.087,-.05,.31],.084,0x635846,9,.073);
    pipe([-.177,-.14,.23],[-.095,-.045,.315],.09,dark);
    for(let i=0;i<4;i++)box(-.073,-.015,.273+i*.039,.071,.085,.035,gunmetal,.018);
    return bake();
  }
  const drone=buildDrone(),warden=buildDrone(true),weapon=buildGun();
  const violet=0xc152ff;
  function buildCore(radius){
    pipe([0,0,.58],[0,0,-.32],radius*.76,0x272039,10,radius);
    pipe([0,0,-.33],[0,0,-.56],radius,steel,10,radius*.77);
    pipe([0,0,-.57],[0,0,-.64],radius*.73,black,10,radius*.66);
    pipe([0,0,-.65],[0,0,-.75],.30,violet,12,.23,1);
    pipe([0,0,-.76],[0,0,-.79],.16,0xffefc9,10,.12,1);
    for(let i=0;i<8;i++){
      const a=i*PI/4,x=cos(a),y=sin(a);
      pipe([x*radius,y*radius,.23],[x*radius,y*radius,-.58],radius*.24,dark,6);
      pipe([x*radius,y*radius,-.59],[x*radius,y*radius,-.62],radius*.14,violet,6,radius*.1,1);
    }
    return bake();
  }
  const eclipse=buildCore(.86),node=buildCore(.58);
  for(let i=0;i<12;i++){
    const a=i*PI/6,x=cos(a),y=sin(a);
    pipe([x*.88,y*.88,0],[x*1.22,y*1.22,0],.2,0x553879,6,.13);
    pipe([x*1.22,y*1.22,0],[x*1.37,y*1.37,0],.13,violet,6,.04,1);
  }
  const crown=bake();
  for(let i=0;i<48;i++){
    const a=i*tau/48,b=a+tau/48;
    pipe([cos(a),0,sin(a)],[cos(b),0,sin(b)],.018,0xff357f,5,.018,1);
  }
  const danger=bake();
  pipe([0,0,0],[0,12,0],.27,0xffddff,12,.31,1);
  const beam=bake();
  // Outpost ranger: separate boots and upper assembly pivot at the hips and shoulders.
  box(0,1.1,0,.51,.59,.34,dark,.09);
  box(0,1.24,0,.56,.37,.38,0xae6333,.07);
  box(0,.94,0,.55,.12,.39,black,.03);
  box(0,1.2,-.22,.4,.47,.2,steel,.06);
  box(0,1.2,-.326,.32,.34,.03,dark,.045);
  for(let i=-1;i<=1;i++)box(0,1.23+i*.053,-.345,.21,.023,.015,i===1?0x56fff1:steel,0,i===1?1:0);
  for(const side of [-1,1]){
    box(side*.236,1.23,-.19,.061,.38,.08,gold,.015);
    box(side*.28,.95,0,.12,.19,.23,0x665544,.028);
  }
  const suit=bake();
  box(0,-.22,0,.2,.44,.24,dark,.048);
  box(0,-.4,.064,.19,.19,.22,steel,.04);
  box(0,-.57,-.018,.18,.34,.21,0x54493b,.032);
  box(0,-.744,.046,.215,.166,.327,black,.027);
  const leg=bake();
  box(0,.202,0,.355,.354,.369,steel,.084);
  box(0,.247,0,.38,.236,.39,0xe59621,.076);
  box(0,.225,.116,.39,.152,.239,black,.056);
  box(0,.216,.236,.28,.038,.01,0x72ffed,0,1);
  box(0,.18,-.19,.246,.094,.045,dark,.016);
  for(const s of [-1,1]){
    box(s*.307,-.019,.015,.184,.235,.29,steel,.06);
    box(s*.327,.02,.02,.18,.143,.32,gold,.039);
    const elbow=[s*.32,-.19,.18];
    pipe([s*.3,0,0],elbow,.096,dark);
    pipe(elbow,[s>0?.19:.09,-.067,s>0?.32:.56],.082,0x665544);
  }
  const shoulders=bake();
  box(0,0,0,1,1,1,orange,0,1);const spark=bake();
  function rotation(yaw=0,pitch=0,bank=0,scale=1){
    const x=[cos(yaw),0,-sin(yaw)],z=[sin(yaw)*cos(pitch),sin(pitch),cos(yaw)*cos(pitch)];
    const y=cross(z,x),c=cos(bank),s=sin(bank);
    return [...add(mul(x,c),mul(y,s)),...add(mul(y,c),mul(x,-s)),...z].map(v=>v*scale);
  }
  const local=(m,p,[x,y,z])=>p.map((v,i)=>v+m[i]*x+m[i+3]*y+m[i+6]*z);
  const zero=[0,0,0],identity=rotation();
  function drawMesh(mesh,p=zero,m=identity,flash=0){
    gl.uniform3fv(solid.offset,p);gl.uniformMatrix3fv(solid.model,false,m);
    gl.uniform1f(solid.flash,flash);bind(mesh);gl.drawArrays(gl.TRIANGLES,0,mesh.count);
  }
  function billboard(p,w,h,color,flat=false){
    gl.uniform3fv(sprite.center,p);gl.uniform2f(sprite.size,w,h);
    gl.uniform4fv(sprite.tint,color);gl.uniform1i(sprite.ground,flat?1:0);
    gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
  }
  function sprites(){
    gl.useProgram(sprite.p);bind(screen);gl.enable(gl.BLEND);gl.depthMask(false);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE);
  }
  function opaque(){gl.disable(gl.BLEND);gl.depthMask(true);gl.useProgram(solid.p);}
  function drawRanger(actor,gun){
    const {p,yaw,pitch,stride}=actor,body=rotation(yaw);
    drawMesh(suit,p,body);
    for(const side of [-1,1])drawMesh(leg,local(body,p,[side*.135,.827,0]),rotation(yaw,side*stride));
    const aim=rotation(yaw,pitch*.77-.33*gun.reload),pivot=add(p,[0,1.413+gun.bobY,0]);
    drawMesh(shoulders,pivot,aim);
    const grip=local(aim,pivot,[.19,.027,.319-.05*gun.kick]);
    const rifle=rotation(yaw,pitch-.33*gun.reload+.055*gun.kick,gun.reload*.46,.82);
    drawMesh(weapon,grip,rifle,gun.flash*.13);
    return local(rifle,grip,[0,.067,.78]);
  }
  function draw(cam,bots,shots,debris,time,gun,actor,strike){
    const ratio=canvas.width/canvas.height,lens=[cam.fov*ratio,cam.fov];
    const basis=rotation(cam.yaw,cam.pitch);
    gl.viewport(0,0,canvas.width,canvas.height);gl.clear(gl.DEPTH_BUFFER_BIT);
    for(const p of [solid,sprite,sky]){
      gl.useProgram(p.p);gl.uniform2fv(p.lens,lens);gl.uniformMatrix3fv(p.camera,false,basis);
      if(p.eye)gl.uniform3fv(p.eye,cam.p);
    }
    gl.disable(gl.DEPTH_TEST);gl.uniform1f(sky.time,time);bind(screen);gl.drawArrays(gl.TRIANGLE_STRIP,0,4);
    gl.enable(gl.DEPTH_TEST);opaque();gl.uniform1i(solid.hand,0);drawMesh(arena);
    const muzzle=actor&&drawRanger(actor,gun);
    if(strike){
      drawMesh(danger,strike.p,rotation(0,0,0,strike.radius));
      if(strike.time<=0)drawMesh(beam,strike.p);
    }
    const matrices=bots.map(b=>rotation(b.yaw,b.pitch,b.bank,b.size));
    bots.forEach((b,i)=>{
      const tint=b.stun?-.38-.13*sin(time*24):0;
      const mesh=b.eclipse?eclipse:b.generator?node:b.boss?warden:drone;
      drawMesh(mesh,b.p,matrices[i],b.hit||tint);
      if(b.eclipse)drawMesh(crown,b.p,rotation(b.yaw,b.pitch,time*(b.enraged?2:.7),b.size),tint);
    });
    for(const piece of debris)drawMesh(spark,piece.p,rotation(time*6,piece.age,0,piece.size));
    sprites();gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    if(actor)billboard([actor.p[0],.018,actor.p[2]],.67,.55,[.12,.047,.04,.67],true);
    for(const b of bots)billboard([b.p[0]+.44,.018,b.p[2]+.25],2.44*b.size,1.23*b.size,[.12,.047,.04,.55],true);
    gl.blendFunc(gl.SRC_ALPHA,gl.ONE);
    if(actor&&gun.flash)billboard(muzzle,.45,.45,[1,.57,.06,gun.flash]);
    if(strike){
      const r=strike.radius;
      billboard(strike.p,r,r,[1,.03,.22,strike.time>0?.38+.2*sin(time*20):1],true);
      if(strike.time<=0)billboard(add(strike.p,[0,2,0]),3,8,[1,.06,.67,1.5]);
    }
    bots.forEach((b,i)=>{
      const point=v=>local(matrices[i],b.p,v),s=b.size;
      const eye=point([0,.05,-.827]);
      if(b.generator||b.eclipse){
        const shield=b.eclipse&&bots.some(other=>other.generator);
        const color=b.stun?[0,1,1,1]:b.enraged?[1,.03,.17,1]:[.65,.04,1,1];
        billboard(eye,s*1.4,s*1.4,color);
        billboard(eye,s*2.6,s*.1,color);
        if(shield)billboard(point([0,0,-1]),s*2.25,s*2.25,[.4,.01,.9,.75]);
        if(b.charge)billboard(eye,s,s,[1,.2,.06,b.charge]);
        return;
      }
      const glow=b.stun?[.02,.93,1,1]:[1,.061,.008,.99];
      billboard(eye,s*.83,s*.83,glow);
      billboard(eye,s*1.54,s*.07,glow);
      if(b.charge)billboard(eye,s*1.34,s*1.34,[1,.41,.03,b.charge]);
      for(let side of [-1,1]){
        if(b.enraged||b.stun)billboard(point([side*1.37,.24,-.69]),s*.95,s*.95,glow);
        const nozzle=point([side*1.37,-.68,0]);
        billboard(nozzle,s*.39,s*(.72+.13*sin(time*37+i)),[1,.39,.051,1]);
      }
    });
    for(const shot of shots){
      const size=shot.boss?.95:.68;
      billboard(shot.p,size,size,shot.boss?[1,.01,.26,1]:[1,.038,.01,1]);billboard(shot.p,.32,.32,[1,.77,.33,2]);
      for(let i=1;i<=3;i++)billboard(add(shot.p,mul(shot.v,-.012*i)),.21,.21,[1,.11,.01,.92]);
    }
    opaque();
    if(gun&&!actor){
      gl.clear(gl.DEPTH_BUFFER_BIT);gl.uniform1i(solid.hand,1);
      const amount=gun.reload,hip=1-gun.zoom;
      const p=local(basis,cam.p,[(.208+gun.bobX)*hip-.066*amount,-.25+(-.13+gun.bobY)*hip-.163*amount,.57-gun.kick*.039]);
      const tilt=rotation(-.137*hip,.115*hip+gun.kick*.054-.33*amount,.66*amount);
      const m=[0,3,6].flatMap(i=>local(basis,zero,tilt.slice(i,i+3)));
      drawMesh(weapon,p,m,gun.flash*.13);
      if(gun.flash){
        sprites();const muzzle=local(m,p,[0,.067,.78]);
        billboard(muzzle,.31,.31,[1,.47,.036,gun.flash]);
        billboard(muzzle,.076,.24,[1,1,.6,gun.flash]);opaque();
      }
    }
  }
  return {draw,canvas,obstacles,add,sub,mul,unit,rotation};
})();
