import * as THREE from '../vendor/three.module.min.js';
import {geometry,rng} from '../shared/shapes.js';

const {PI,max,min,cos,sin,abs,pow,exp} = Math;
const clamp=(x,a=0,b=1)=>min(b,max(a,x));
const smooth=v=>(v=clamp(v))*v*(3-2*v);
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;

function pointRenderer(host,count){
  const positions=new Float32Array(count*3), rgb=new Float32Array(count*3);
  const sizes=new Float32Array(count), sparks=new Float32Array(count);
  let renderer,scene,camera,geometry,mat,ctx,w,h,d,cx,cy,ratio;
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  host.append(canvas);
  const gl=canvas.getContext('webgl2',{alpha:false,antialias:false,powerPreference:'low-power'});
  if(gl){
    renderer=new THREE.WebGLRenderer({canvas,context:gl,antialias:false,alpha:false});
    renderer.setClearColor(0x020202,1);
    geometry=new THREE.BufferGeometry();
    for(const [name,arr,n] of [['position',positions,3],['tint',rgb,3],['diameter',sizes,1],['spark',sparks,1]]){
      geometry.setAttribute(name,new THREE.BufferAttribute(arr,n).setUsage(THREE.DynamicDrawUsage));
    }
    mat=new THREE.ShaderMaterial({
      uniforms:{pixelRatio:{value:1}},
      vertexShader:`
        attribute vec3 tint;
        attribute float diameter, spark;
        uniform float pixelRatio;
        varying vec3 light;
        varying float glint;
        void main(){
          vec4 mv=modelViewMatrix * vec4(position,1.0);
          gl_Position=projectionMatrix * mv;
          light=tint;
          glint=spark;
          gl_PointSize=max(1.5,diameter*pixelRatio*(3.6+6.4*spark)*cameraPosition.z/(-mv.z));
        }`,
      fragmentShader:`
        varying vec3 light;
        varying float glint;
        void main(){
          vec2 p=(gl_PointCoord-.5)*(3.6+6.4*glint);
          float r=length(p);
          float aa=clamp(fwidth(r)*.62,.085,.42);
          float dotLight=1.-smoothstep(.428-aa,.428+aa,r);
          float halo=.178*exp(-2.3*r*r) + .034*exp(-.78*r*r);
          float flare=glint*(.82*exp(-min(abs(p.x),abs(p.y))*6.6)*exp(-r*.61)+.08*exp(-r*r*.24));
          gl_FragColor=vec4(light*(dotLight+halo+flare),1.);
        }`,
      blending:THREE.AdditiveBlending,transparent:true,depthWrite:false,depthTest:false
    });
    scene=new THREE.Scene();
    const cloud=new THREE.Points(geometry,mat);
    cloud.frustumCulled=false;
    scene.add(cloud);
    camera=new THREE.PerspectiveCamera();
  } else {
    ctx=canvas.getContext('2d');
  }
  return {
    resize(width,height,centerX,centerY,distance){
      w=width;h=height;cx=centerX;cy=centerY;d=distance;
      ratio=clamp(window.devicePixelRatio||1,1,2);
      if(gl){
        renderer.setPixelRatio(ratio);renderer.setSize(w,h,false);
        mat.uniforms.pixelRatio.value=ratio;
        camera.fov=360/PI*Math.atan(.5*h/d);
        camera.aspect=w/h;camera.position.z=d;camera.near=d*.05;camera.far=d*4;
        camera.setViewOffset(w,h,.5*w-cx,.5*h-cy,w,h);
      } else {
        canvas.width=w*ratio;canvas.height=h*ratio;ctx.setTransform(ratio,0,0,ratio,0,0);
      }
    },
    point(i,x,y,z,size,light,gold,spark=0){
      const k=i*3;
      positions[k]=x;positions[k+1]=y;positions[k+2]=z;
      sizes[i]=size;sparks[i]=spark;
      rgb[k]=light*(.985+.12*gold);
      rgb[k+1]=light*(.99-.359*gold);
      rgb[k+2]=light*(1.-.86*gold);
    },
    draw(){
      if(gl) {
        for(const attr of Object.values(geometry.attributes))attr.needsUpdate=true;
        renderer.render(scene,camera);
      } else {
        ctx.globalCompositeOperation='source-over';ctx.fillStyle='#020202';ctx.fillRect(0,0,w,h);
        ctx.globalCompositeOperation='lighter';
        for(let i=0;i<count;i++){
          const k=3*i,zoom=d/(d-positions[k+2]);
          ctx.fillStyle='rgba('+[0,1,2].map(j=>min(255,(rgb[k+j]*255)|0)).join(',')+',1)';
          ctx.beginPath();ctx.arc(cx+positions[k]*zoom,cy-positions[k+1]*zoom,max(.45,sizes[i]*.46*zoom),0,PI*2);ctx.fill();
        }
      }
    }
  };
}

export async function startScene(host,onTap){
  const points=await geometry(),random=rng(41);
  const dust=Array.from({length:690},(_,i)=>({
    x:random(),y:random(),z:random()-.5,depth:random(),speed:random(),seed:random()*2*PI,
    size:.34+pow(random(),4)*1.73,light:.12+pow(random(),2)*.72,
    hero:i<12,gold:i%18===0?1:0
  }));
  const render=pointRenderer(host,points.length+dust.length+1);
  let w,h,tx,ty,span,bw,distance,portrait;
  let spin=0,pitch=0,rx=0,ry=0,pointer=null,travel=0,downX=0,downY=0;
  let target=0,progress=0,last=performance.now(),clock=0;
  function layout(){
    w=host.clientWidth;h=host.clientHeight;portrait=w/h<=1.1;
    tx=w*(portrait?.5:.697);ty=h*(portrait?.439:.495);
    span=portrait?min(h*.49,w*.917):min(h*.766,w*.569);
    bw=portrait?min(.79*w,h*.85):min(.485*w,1.05*h);
    distance=max(span,bw)*3.8;
    render.resize(w,h,tx,ty,distance);
  }
  layout();
  window.addEventListener('resize',layout);
  new ResizeObserver(layout).observe(host);
  host.addEventListener('pointerdown',e=>{
    if(pointer!==null||e.button!==0)return;
    pointer=e.pointerId;host.setPointerCapture(pointer);travel=0;downX=e.clientX;downY=e.clientY;
  });
  host.addEventListener('pointermove',e=>{
    if(e.pointerId!==pointer)return;
    const dx=e.clientX-downX,dy=e.clientY-downY;
    travel+=abs(dx)+abs(dy);
    downX=e.clientX;downY=e.clientY;
    ry=clamp(ry+dx/(target?bw:span)*(target?2.4:4.7),target?-.7:-PI*2,target?.7:PI*2);
    rx=clamp(rx+dy/span*2,-.46,.46);
  });
  host.addEventListener('pointerup',e=>{
    if(e.pointerId===pointer && travel<6)onTap();
    if(e.pointerId===pointer)pointer=null;
  });
  host.addEventListener('lostpointercapture',()=>{pointer=null});

  function frame(now){
    requestAnimationFrame(frame);
    if(document.hidden)return;
    const dt=clamp((now-last)/1000,0,.08);last=now;
    if(!reduced)clock+=dt;
    const t=clock;
    progress=clamp(progress+(target?1:-1)*dt/(reduced?.32:1.68));
    if(pointer===null){
      rx*=exp(-dt*2.25);ry*=exp(-dt*(target?1.9:1.23));
      if(abs(ry)<.0001)ry=0;
    }
    const follow=1-exp(-dt*13);
    spin+=(ry-spin)*follow;pitch+=(rx-pitch)*follow;
    const turn=t*.277+spin;
    const ax=-.015+.023*sin(t*.45)+pitch;
    const yaw=.169*sin(t*.91)+clamp(spin,-.7,.7);
    const tilt=.033*sin(t*.66+.5)+pitch, roll=.042*sin(t*.92+.37);
    const ca=cos(turn),sa=sin(turn),cx=cos(ax),sx=sin(ax);
    const cb=cos(yaw),sb=sin(yaw),cp=cos(tilt),sp=sin(tilt),cr=cos(roll),sr=sin(roll);
    const treeSize=span*.5,diam=max(1.12,span*.00535),led=max(1.08,bw/118);
    const boardSweep=(t*.121)%1.9-.93;
    const base=sin(t*.8)*span*.003;
    let i=0;
    for(const p of points) {
      const {a,b,phase,freq}=p;
      const q=clamp((progress-.18*p.u)/.82);
      const fade=smooth(q),flight=reduced?0:sin(PI*fade);
      const star=a.kind===2;
      const x0=star?a.x*cos(.17*sin(.87*t)):ca*a.x+sa*a.z;
      const z0=star?a.x*.17*sin(.87*t):ca*a.z-sa*a.x;
      const y0=cx*a.y-sx*z0;
      const za=cx*z0+sx*a.y;
      const x1=cb*b.x+sb*b.z, z1=cb*b.z-sb*b.x;
      const y1=cp*b.y-sp*z1,zb=sp*b.y+cp*z1;
      const xb=cr*x1-sr*y1,yb=sr*x1+cr*y1;
      const depth=star?1:clamp(.57+1.2*za,.185,1.21);
      const twinkle=sin(t*freq+phase);
      const v=star?.96+.065*twinkle:depth*(.9+twinkle*.195);
      const gleam=pow(max(0,cos(t*freq*.94+phase*3)),65);
      const treeLight=a.light*v+(!star?gleam*.28:0);
      const sweep=max(0,1-abs(b.x+.23*b.y-boardSweep)*7);
      const neoLight=b.light*(.98+.045*twinkle+.28*sweep*sweep)+(b.gold?.05:0);
      let x=x0*treeSize*(1-fade)+xb*bw*fade;
      let y=y0*treeSize*(1-fade)+yb*bw*fade;
      let z=za*treeSize*(1-fade)+zb*bw*fade;
      let size=diam*a.size*(1-fade)+led*b.size*fade;
      let bright=treeLight*(1-fade)+neoLight*fade;
      let gold=(star?1:0)*(1-fade)+b.gold*fade;
      if(flight>0){
        const a=fade*3.84+p.sweep,bend=flight*span;
        x+=bend*(p.cx*cos(a)+p.cz*sin(a));
        y+=bend*(p.cy+.047*sin(phase+fade*6.28));
        z+=bend*(p.cz*cos(a)-p.cx*sin(a));
        bright+=flight*((.3+gleam*.5+twinkle*.16)-bright);
        size*=1-flight*(.2+.42*p.u);
        gold*=1-.8*flight;
      }
      render.point(i++,x,y+base,z,size,bright,gold,(!star && p.u>.952?gleam*.74:0)*(1-fade));
    }
    // An amber glow, projected at the centre of the point-matrix star.
    render.point(i++,0,treeSize*.835*cx+base,treeSize*.835*sx,span*.046,
      .091*(1-smooth(progress*3.5)),1,1);
    for(const s of dust) {
      const stretch=(s.y+t*(.0035+.009*s.speed))%1;
      const dx=(s.x-.5)*w+sin(t*.23+s.seed)*12;
      const x=dx+w*.5-tx,y=ty-h*stretch;
      const r=(x*x+y*y)/(span*span);
      const density=exp(-r*2.65);
      const dim=portrait?.9:(s.x<.41?.33:1);
      const tw=pow(.5+.5*sin(t*(.45+s.speed)+s.seed),2);
      const light=s.light*(.265+.735*tw)*(.4+.79*density)*dim;
      const size=(s.hero?2.8:s.size)*clamp(span/620,.7,1.3);
      const z=s.z*.28*distance;
      render.point(i++,x*(1-z/distance),y*(1-z/distance),z,size,light,s.gold,s.hero?.94:0);
    }
    render.draw();
  }
  requestAnimationFrame(frame);
  return (mode)=>{
    target=mode==='neo'?1:0;
    if(target)ry=clamp(ry,-.48,.48);
    host.setAttribute('aria-label',target?'NEO dot matrix camera. Drag to rotate.':'3D particle Christmas tree. Drag to rotate.');
  };
}
