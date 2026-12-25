import * as T from '../vendor/three.module.min.js';
import {clamp,smooth} from './tracking.js';

// For a covered particle core, leave 70% of the previous transmittance.
// Apply the change inside the effect layer, before compositing with RGB.
// Feather faint tails so transparent space and fade-outs stay transparent.
const TRANSPARENCY_CUT=.30;
const POINT_WEIGHT=1.12;
function denser(a){
  return a+(1-a)*TRANSPARENCY_CUT*smooth(.012,.18,a);
}

// Project the 3D simulation around a movable optical centre. Both rendering
// paths consume the same perspective coordinates and calibrated sprite sizes.
export function pointRenderer(host,capacity){
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  const gl=canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,depth:false,antialias:false});
  const xyz=new Float32Array(capacity*3),rgb=new Float32Array(capacity*3),style=new Float32Array(capacity*2);
  const backend=gl?gpu(canvas,gl,xyz,rgb,style):cpu(canvas,xyz,rgb,style);
  host.replaceChildren(canvas);
  host.dataset.renderer=gl?'webgl2':'canvas2d';
  let n=0,cx=0,cy=0,d=1;
  // Copy the last projected object only at a switch. Dust is drawn separately.
  // Reuse the same storage for both WebGL and the Canvas fallback.
  let saved,count=0;
  return {
    resize(w,h){
      const ratio=Math.min(devicePixelRatio||1,2,Math.sqrt(3150000/(w*h)));
      backend.resize(w,h,ratio);
    },
    begin(x,y,distance){n=0;cx=x;cy=y;d=distance},
    point(x,y,z,diam,light,gold=0,twinkle=0){
      if(!(light>.012&&diam>.13)||n>=capacity)return;
      const zoom=d/Math.max(d*.48,d-z),k=n*3;
      xyz[k]=cx+x*zoom;xyz[k+1]=cy-y*zoom;
      rgb[k]=light*(.976+.18*gold);
      rgb[k+1]=light*(.984-.335*gold);
      rgb[k+2]=light*(1-.796*gold);
      style[n*2]=diam*zoom*POINT_WEIGHT;style[n*2+1]=twinkle;n++;
    },
    get count(){return n},
    freeze(end){
      if(!saved)saved={pos:new Float32Array(xyz.length),color:new Float32Array(rgb.length),brush:new Float32Array(style.length)};
      count=end;
      saved.pos.set(xyz.subarray(0,3*end));
      saved.color.set(rgb.subarray(0,3*end));
      saved.brush.set(style.subarray(0,2*end));
    },
    gather(x,y,t,alpha){
      const {pos,color,brush}=saved;
      const gold=smooth(.04,.68,t);
      // Slightly stagger each point. Thin the dots as the cloud gets denser.
      for(let i=0;i<count&&n<capacity;i++){
        const k=3*i,j=2*i;
        const left=1-smooth(.16*((i*73)%127)/127,1,t);
        const light=alpha*smooth(.015,.55,left)*(.46+.54*left);
        if(light<.01)continue;
        const a=n*3,b=n*2;
        xyz[a]=x+(pos[k]-x)*left;
        xyz[a+1]=y+(pos[k+1]-y)*left;
        const red=color[k];
        rgb[a]=red*light;
        rgb[a+1]=(color[k+1]*(1-gold)+red*.56*gold)*light;
        rgb[a+2]=(color[k+2]*(1-gold)+red*.16*gold)*light;
        style[b]=brush[j]*(.22+.78*left);
        style[b+1]=brush[j+1]*left;
        n++;
      }
    },
    draw(){backend.draw(n)}
  };
}

const projection=`
  uniform vec2 screenSize;
  vec4 screenPoint(vec3 p){
    return vec4(p.xy/screenSize*vec2(2.,-2.)+vec2(-1.,1.),p.z,1.);
  }`;
function gpu(canvas,gl,xyz,rgb,style){
  const engine=new T.WebGLRenderer({canvas,context:gl,alpha:true,premultipliedAlpha:true,depth:false,antialias:false});
  engine.setClearColor(0,0);
  const scene=new T.Scene(),camera=new T.Camera();
  const screenSize={value:new T.Vector2()},ratio={value:1};
  const cut={value:TRANSPARENCY_CUT};
  const buffer=(a,c)=>new T.BufferAttribute(a,c).setUsage(T.DynamicDrawUsage);
  const geom=new T.BufferGeometry();
  geom.setAttribute('position',buffer(xyz,3));
  geom.setAttribute('tint',buffer(rgb,3));
  geom.setAttribute('shape',buffer(style,2));
  const points=new T.Points(geom,new T.ShaderMaterial({
    uniforms:{screenSize,ratio,cut},
    vertexShader:projection+`
      attribute vec3 tint;
      attribute vec2 shape;
      uniform float ratio;
      varying vec3 light;
      varying vec2 brush;
      void main(){
        gl_Position=screenPoint(position);
        brush=vec2(3.9+8.*shape.y,shape.y);
        float diameter=shape.x*ratio;
        gl_PointSize=max(2.,brush.x*diameter);
        light=tint*min(1.,diameter*1.75);
      }`,
    fragmentShader:`
      varying vec3 light;
      varying vec2 brush;
      uniform float cut;
      void main(){
        vec2 p=(gl_PointCoord-.5)*brush.x;
        float r=length(p);
        float aa=clamp(fwidth(r)*.57,.06,.48);
        float core=1.-smoothstep(.43-aa,.43+aa,r);
        float haze=.155*exp(-2.75*r*r)+.028*exp(-.85*r*r);
        float crossLight=brush.y*(.96*exp(-min(abs(p.x),abs(p.y))*7.-r*.55)+.055*exp(-r*r*.23));
        vec3 c=light*(core+haze+crossLight);
        float a=min(1.,max(c.r,c.b)*.94);
        float extra=(1.-a)*cut*smoothstep(.012,.18,a);
        vec3 tint=c/max(.001,max(c.r,c.b));
        gl_FragColor=vec4(c+tint*extra*.56,a+extra);
      }`,
    transparent:true,depthWrite:false,depthTest:false,blending:T.CustomBlending,
    blendEquation:T.AddEquation,blendSrc:T.OneFactor,blendDst:T.OneFactor
  }));
  points.frustumCulled=false;points.renderOrder=1;scene.add(points);

  // A quarter-resolution separable bloom works on virtual lights only.
  const sceneRT=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  const xRT=new T.WebGLRenderTarget(1,1,{depthBuffer:false}),yRT=xRT.clone();
  const pass=new T.Scene(),quad=new T.Mesh(new T.PlaneGeometry(2,2));
  quad.frustumCulled=false;pass.add(quad);
  const vertexShader='varying vec2 tc; void main(){tc=uv;gl_Position=vec4(position.xy,0.,1.);}';
  const blur=new T.ShaderMaterial({vertexShader,depthTest:false,depthWrite:false,uniforms:{
    feed:{value:null},stepUV:{value:new T.Vector2()},offsetUV:{value:new T.Vector2()}},
    fragmentShader:`
      varying vec2 tc;
      uniform sampler2D feed;
      uniform vec2 stepUV,offsetUV;
      vec3 samplePair(float k){
        vec2 p=tc+stepUV*k;
        return .5*(texture2D(feed,p-offsetUV).rgb+texture2D(feed,p+offsetUV).rgb);
      }
      void main(){
        vec3 c=samplePair(0.)*.227;
        c+=(samplePair(1.3846)+samplePair(-1.3846))*.3162;
        c+=(samplePair(3.2308)+samplePair(-3.2308))*.0703;
        gl_FragColor=vec4(c,1.);
      }`});
  const combine=new T.ShaderMaterial({vertexShader,depthTest:false,depthWrite:false,uniforms:{
    source:{value:sceneRT.texture},glow:{value:yRT.texture}},
    fragmentShader:`
      varying vec2 tc;
      uniform sampler2D source,glow;
      void main(){
        vec4 mainColor=texture2D(source,tc);
        vec3 g=texture2D(glow,tc).rgb;
        g*=vec3(.39,.345,.28);
        gl_FragColor=vec4(mainColor.rgb+g,mainColor.a+max(g.r,g.b)*.87);
      }`});

  return {
    resize(w,h,r){
      screenSize.value.set(w,h);ratio.value=r;
      engine.setPixelRatio(r);engine.setSize(w,h,false);
      sceneRT.setSize(canvas.width,canvas.height);
      xRT.setSize(Math.ceil(canvas.width/4),Math.ceil(canvas.height/4));yRT.setSize(xRT.width,xRT.height);
    },
    draw(n){
      geom.setDrawRange(0,n);
      for(const attr of Object.values(geom.attributes))attr.needsUpdate=true;
      if(n<1000){engine.setRenderTarget(null);engine.render(scene,camera);return}
      engine.setRenderTarget(sceneRT);engine.render(scene,camera);
      quad.material=blur;
      const u=blur.uniforms;
      u.feed.value=sceneRT.texture;u.stepUV.value.set(1/xRT.width,0);u.offsetUV.value.set(0,1/canvas.height);
      engine.setRenderTarget(xRT);engine.render(pass,camera);
      u.feed.value=xRT.texture;u.stepUV.value.set(0,1/xRT.height);u.offsetUV.value.set(0,0);
      engine.setRenderTarget(yRT);engine.render(pass,camera);
      quad.material=combine;engine.setRenderTarget(null);engine.render(pass,camera);
    }
  };
}

function sprite(gold,star){
  const c=document.createElement('canvas');c.width=c.height=64;
  const ctx=c.getContext('2d'),t=gold?'255,166,40':'255,255,255';
  const radius=star?6:16;
  const g=ctx.createRadialGradient(32,32,0,32,32,radius*2);
  for(const [r,a] of [[0,1],[.16,1],[.26,.78],[.33,.14],[.65,.027],[1,0]])g.addColorStop(r,'rgba('+t+','+a+')');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
  if(star){
    for(let i=0;i<2;i++){
      ctx.translate(32,32);ctx.rotate(Math.PI/2);ctx.translate(-32,-32);
      const f=ctx.createLinearGradient(0,0,64,0);
      for(const [k,a] of [[0,0],[.5,.87],[1,0]])f.addColorStop(k,'rgba('+t+','+a+')');
      ctx.fillStyle=f;ctx.fillRect(0,31,64,2);
    }
  }
  return c;
}
function cpu(canvas,xyz,rgb,style){
  const ctx=canvas.getContext('2d',{alpha:true});
  const sprites=[sprite(0,0),sprite(1,0),sprite(0,1),sprite(1,1)];
  let w,h;
  return {
    resize(width,height,r){
      w=width;h=height;canvas.width=w*r;canvas.height=h*r;
      ctx.setTransform(r,0,0,r,0,0);
    },
    draw(n){
      ctx.clearRect(0,0,w,h);
      ctx.globalCompositeOperation='lighter';
      for(let i=0;i<n;i++){
        const k=i*3,x=xyz[k],y=xyz[k+1],star=style[i*2+1]>.38;
        const d=Math.max(.85,style[2*i])*(star?10:4);
        const gold=rgb[k+2]<rgb[k]*.65;
        ctx.globalAlpha=denser(clamp(rgb[k]));ctx.drawImage(sprites[+gold+2*star],x-d/2,y-d/2,d,d);
      }
    }
  };
}
