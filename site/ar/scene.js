import {geometry,rng} from '../shared/shapes.js';
import {handTracker,clamp,smooth,place,TREE_SCALE} from './tracking.js';
import {pointRenderer} from './points.js';

const {PI,max,min,cos,sin,abs,pow,exp}=Math;
const TAU=PI*2;
const GATHER_SECONDS=.55;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const $=id=>document.getElementById(id);
const mix=(a,b,x)=>a+(b-a)*x;
const studio=(w,h,scale)=>{
  const portrait=w/h<=1.1;
  const size=(portrait?min(h*.48,w*.89):min(h*.718,w*.565))*scale;
  const x=portrait?w*.5:min(w*.695,w-size*.444);
  const y=portrait?h*.431+size*.5:max(h*.48+size*.5,size+.027*h);
  return {x,y,size,roll:0,yaw:0};
};

// Flight is reversible. Every index has an original tree position and a
// matching NEO LED from shapes.js. A height wave only offsets the timing.
export async function startScene(host,onTap){
  const points=await geometry(),random=rng(41);
  const tracker=handTracker();
  const dust=Array.from({length:740},(_,i)=>({
    x:random(),y:random(),depth:random(),speed:random(),seed:random()*TAU,
    size:.45+pow(random(),4)*1.8,light:.12+random()*.8,
    hero:i%39===0,gold:i%8===0?1:0
  }));
  const motes=Array.from({length:900},(_,i)=>({
    phase:random()*TAU,r:random(),s:random(),elevation:2*random()-1,vel:.32+random()*.9,
    blink:random()*5,size:.6+random()**2*2.2,spark:i%23===0,gold:i%3===0
  }));
  const render=pointRenderer(host,points.length+4500);
  const shade=$('shade'),reflection=$('reflection'),ambient=$('ambient');
  const body=document.body;
  let w,h,box,live=false,active=false,manual=false,hold=0;
  let gather=null,view=null;
  let mode='tree',progress=0,formation=1,arrival=1,opacity=1,burst=5;
  let morphAge=10,last=performance.now(),clock=0,oldPose=0,shapeReady=false;
  let spin=0,pitch=0,rx=0,ry=0,pointer=null,travel=0,downX=0,downY=0,span=400;

  function layout(){
    w=host.clientWidth;h=host.clientHeight;
    if(w&&h)render.resize(w,h);
  }
  layout();new ResizeObserver(layout).observe(host);
  function text(key,value){if(body.dataset[key]!==value)body.dataset[key]=value}
  function clear(){
    gather=view=null;
    tracker.clear();oldPose=0;manual=false;active=false;shapeReady=false;burst=5;
    arrival=0;formation=0;opacity=0;morphAge=10;hold=0;
    text('hand','none');text('scene','idle');
  }
  function source(state){
    const next=state==='live';
    if(live!==next){
      clear();live=next;
      if(!live){mode='tree';progress=0;formation=1;opacity=1}
    }
    text('source',state);
    if(!live){
      $('offline').textContent=({
        connecting:'Connecting to NEO…',waiting:'Waiting for video from NEO…',demo:'Press Space to switch between the tree and NEO.',
        occupied:'Close other apps using the NEO camera.',server:'Server offline. Run python server.py --ar again.',
        sdk:'Install the NEO SDK for live AR. Press Space to switch shapes.',codec:'Install PyAV with python -m pip install av and restart.'
      })[state]||'Connect NEO to use hand gestures.';
    }
  }
  function select(next,byKey=false){
    if(!byKey&&performance.now()<hold)return false;
    if(byKey){
      hold=performance.now()+1200;
      manual=!tracker.current||performance.now()-tracker.current.now>460;
      if(manual&&live){arrival=1;opacity=1;active=true}
    }
    if(next==='ball'){
      // One return for every gesture. The source stays where it was drawn,
      // even when the board was pinned to the fingertip or still forming.
      if(view?.count){
        render.freeze(view.count);
        gather={...view,t:0,resume:0};view=null;
      }
      formation=0;progress=0;burst=5;morphAge=10;
    }else if(!shapeReady&&live){
      if(gather)gather.resume=gather.t;
      progress=next==='neo'?1:0;
      formation=0;burst=5;morphAge=10;
    }else if(mode!==next){
      morphAge=0;burst=5;
    }
    mode=next;shapeReady=next!=='ball';
    if(mode==='neo')ry=clamp(ry,-.45,.45);
    text('scene',mode);
    host.setAttribute('aria-label',mode==='ball'?'Floating energy ball':mode==='neo'?'Floating NEO board':'Floating Christmas tree');
    return true;
  }
  function hand(lm,now){
    if(!live||!box||!lm)return false;
    const p=tracker.track(lm,box,w,h,now);
    if(!p)return false;
    if(!active){
      active=true;arrival=0;formation=0;opacity=0;shapeReady=false;
      burst=5;morphAge=10;oldPose=0;
    }
    manual=false;
    text('hand','visible');
    return true;
  }
  host.addEventListener('pointerdown',e=>{
    if(pointer!==null||e.button!==0)return;
    pointer=e.pointerId;host.setPointerCapture(pointer);travel=0;downX=e.clientX;downY=e.clientY;
  });
  host.addEventListener('pointermove',e=>{
    if(e.pointerId!==pointer)return;
    const dx=e.clientX-downX,dy=e.clientY-downY;
    travel+=abs(dx)+abs(dy);downX=e.clientX;downY=e.clientY;
    const limit=mode==='neo'?.7:TAU;
    ry=clamp(ry+dx/span*(mode==='neo'?2.4:4.7),-limit,limit);
    rx=clamp(rx+dy/span*2,-.46,.46);
  });
  host.addEventListener('pointerup',e=>{
    if(e.pointerId===pointer&&travel<6)onTap();
    if(e.pointerId===pointer)pointer=null;
  });
  host.addEventListener('lostpointercapture',()=>{pointer=null});

  // The same coordinates drive the real-world vignette, the pool of light on
  // the hand, and the pivot of the virtual object.
  function illumination(a,value,energy,glow){
    shade.style.opacity=live?String(.055+.69*value):'0';
    ambient.style.opacity=String(live?value:0);
    ambient.style.transform='translate3d('+a.x+'px,'+(a.y-span*.46)+'px,0) translate(-50%,-50%) scale('+span/600+')';
    reflection.style.opacity=String(clamp(glow*(.54+energy*.66)));
    reflection.style.transform='translate3d('+a.x+'px,'+(a.y-.02*span)+'px,0) translate(-50%,-50%) scale('+span/520+')';
  }

  function frame(now){
    requestAnimationFrame(frame);
    if(document.hidden||!w||!h)return;
    const dt=clamp((now-last)/1000,0,.085);last=now;
    if(!reduced)clock+=dt;
    const t=clock;
    let pose=tracker.current;
    const elapsed=pose?(now-pose.now)/1000:99;
    if(pose&&elapsed>.32)text('hand','none');
    const show=(!live||manual||(active&&elapsed<.34));
    if(!live){
      active=true;shapeReady=true;arrival=1;formation=1;opacity=1;
      text('scene',mode);
    }else{
      opacity=clamp(opacity+dt*(show?5.6:-2.2));
      if(active)arrival+=dt;
      if(gather){
        // Accept a new pose right away. Finish the remaining contraction
        // faster and use the new anchor before growing the next shape.
        gather.t+=dt*(shapeReady?2.5:1)/(reduced?.2:GATHER_SECONDS);
        if(gather.t>=1)gather=null;
      }
      if(shapeReady&&!gather&&arrival>(reduced?.04:.39)){
        const prev=formation;
        formation=clamp(formation+dt/(reduced?.35:mode==='tree'?1.34:1.04));
        if(prev<.935&&formation>=.935)burst=0;
      }
      if(!show&&active&&opacity===0){clear();pose=null}
    }
    const target=mode==='neo'?1:0;
    morphAge+=dt;burst+=dt;
    const previous=progress;
    const step=dt/(reduced?.32:1.29);
    progress+=clamp(target-progress,-step,step);
    if(morphAge<1.6&&((previous<.91&&progress>=.91&&target)||(previous>.09&&progress<=.09&&!target)))burst=0;
    const returning=gather?gather.t:1;
    const align=gather?smooth(gather.resume,1,returning):1;
    const reveal=smooth(.24,.88,returning);
    const morph=smooth(0,1,progress)*align;
    const treeAmount=shapeReady?align-morph:0;
    const scale=mix(1,TREE_SCALE,treeAmount);
    const pin=live&&pose&&!manual&&shapeReady?morph:0;
    let a;
    if(!live)a=studio(w,h,scale);
    else if(pose&&!manual){
      a=place(pose,w,h,morph,treeAmount);
      // Damp sudden size changes when a fist hides knuckles, without lagging behind lateral movement.
      if(oldPose){a.x=mix(oldPose.x,a.x,1-exp(-dt*40));a.size=mix(oldPose.size,a.size,1-exp(-dt*14));a.y=mix(oldPose.y,a.y,1-exp(-dt*24))}
      oldPose=a;
    }else{
      const size=min(h*.62,w*.84)*scale;
      a={x:w*.5,y:max(h*.52+min(h*.30,w*.4),size+.035*h),size,roll:0,yaw:0};
    }
    span=a.size;
    const bw=min(span*1.055,w*.87);
    const lift=sin(t*1.58)*(span/scale)*.011;
    const energy=sin(PI*formation),flux=sin(PI*morph);
    // In board space place the centre of the PCB on the index tip, including
    // during formation. No palm offset or bobbing is applied to its centre.
    const yBoard=live?.346:.5;
    const pinOffset=pin*yBoard*span;
    const baseX=pin?mix(a.x,pose.tipX,pin):a.x;
    const baseY=pin?mix(a.y-lift,pose.tipY,pin):a.y-lift;
    const lightOrigin=pin?{x:baseX+sin(a.roll)*pinOffset,y:baseY+cos(a.roll)*pinOffset}:a;
    const distance=span*4.1;
    const strobe=exp(-((burst-.08)**2)*38)*(reduced?0:1);
    const dim=smooth(.02,.86,formation);
    const glow=gather?{x:mix(gather.x,lightOrigin.x,reveal),y:mix(gather.y,lightOrigin.y,reveal)}:lightOrigin;
    illumination(glow,opacity*(gather?gather.dim*(1-reveal):dim),energy+flux*.45+strobe,opacity);
    render.begin(baseX,baseY,distance);
    if(pointer===null){
      rx*=exp(-dt*2.25);ry*=exp(-dt*(target?1.9:1.23));
      if(abs(ry)<.0001)ry=0;
    }
    const follow=1-exp(-dt*13);
    spin+=(ry-spin)*follow;pitch+=(rx-pitch)*follow;
    const turn=t*.277+spin+a.yaw;
    const ax=-.015+.023*sin(t*.45)+pitch;
    const yaw=.169*sin(t*.91)+clamp(spin+a.yaw,-.84,.84);
    const tilt=.033*sin(t*.66+.5)+pitch,roll=.042*sin(t*.92+.37);
    const ca=cos(turn),sa=sin(turn),cx=cos(ax),sx=sin(ax);
    const cb=cos(yaw),sb=sin(yaw),cp=cos(tilt),sp=sin(tilt),cr=cos(roll),sr=sin(roll);
    const cR=cos(a.roll),sR=sin(a.roll);
    const treeSize=span*.5,diam=max(1.32,span*.00564),led=max(1.17,bw/118);
    const boardSweep=(t*.121)%1.9-.93;

    function dot(x,y,z,size,light,gold,spark){
      y-=pinOffset;
      const u=cR*x-sR*y,v=sR*x+cR*y;
      render.point(u,v,z,size,light*opacity*reveal,gold,spark);
    }

    if(opacity>.003&&formation>0){
      for(const p of points){
        const {a:pt,b,phase,freq}=p;
        const star=pt.kind===2;
        const height=clamp((pt.y+1)*.5);
        const fade=smooth(.18*p.u,.82+.18*p.u,progress);
        const flight=reduced?0:sin(PI*fade);
        const x0=star?pt.x*cos(.17*sin(.87*t)):ca*pt.x+sa*pt.z;
        const z0=star?pt.x*.17*sin(.87*t):ca*pt.z-sa*pt.x;
        const y0=cx*pt.y-sx*z0,za=cx*z0+sx*pt.y;
        const x1=cb*b.x+sb*b.z,z1=cb*b.z-sb*b.x;
        const y1=cp*b.y-sp*z1,zb=sp*b.y+cp*z1;
        const xb=cr*x1-sr*y1,yb=sr*x1+cr*y1;
        const depth=star?1:clamp(.57+1.2*za,.185,1.21);
        const twinkle=sin(t*freq+phase);
        const v=star?1+.065*twinkle:depth*(.94+twinkle*.195);
        const gleam=pow(max(0,cos(t*freq*.94+phase*3)),65);
        const treeLight=pt.light*v+(!star?gleam*.33:0);
        const sweep=max(0,1-abs(b.x+.23*b.y-boardSweep)*7);
        const neoLight=b.light*(1.05+.045*twinkle+.3*sweep*sweep)+(b.gold?.06:0);
        let x=mix(x0*treeSize,xb*bw,fade);
        let y=mix((y0+1)*treeSize,yb*bw+yBoard*span,fade);
        let z=mix(za*treeSize,zb*bw,fade);
        let size=mix(diam*pt.size,led*b.size,fade);
        let bright=mix(treeLight,neoLight,fade);
        let gold=mix(star?1:0,b.gold,fade);
        let glint=(!star&&p.u>.954?gleam*.83:0)*(1-fade);
        if(flight>.0001){
          const bend=flight*span,angle=fade*3.84+p.sweep;
          x+=bend*(p.cx*cos(angle)+p.cz*sin(angle));
          y+=bend*(p.cy+.047*sin(phase+fade*TAU));
          z+=bend*(p.cz*cos(angle)-p.cx*sin(angle));
          bright=mix(bright,.32+gleam*.67+twinkle*.17,flight);
          size*=1-flight*(.2+.39*p.u);
          gold=mix(gold,p.u>.63?1:.12,flight);
          glint+=flight*gleam*.83;
        }
        if(formation<1){
          const delay=mix(height*.655+p.u*.065,p.u*.55,fade);
          const grow=smooth(delay,delay+(target?.45:.28),formation);
          if(grow<.008)continue;
          const angle=phase+(1-grow)*3+t*2.4;
          const swirl=span*(.06+.19*p.u)*(1-grow)*mix(1,sin(PI*grow),pin);
          x=x*grow+cos(angle)*swirl;
          y=mix(mix(.125,yBoard,pin)*span,y,grow)+sin(PI*grow)*p.cy*span*.21;
          z=z*grow+sin(angle)*swirl;
          bright=mix(.32+.45*p.u,bright,grow)*smooth(0,.18,grow);
          size*=.6+.4*grow;gold=mix(.84,gold,grow);
          glint+=sin(PI*grow)*gleam;
        }
        dot(x,y,z,size,bright,gold,glint);
      }
      const gleam=1-smooth(0,.25,progress);
      dot(0,span*.918,0,span*.046,(.093+.018*sin(t*2.4)+.11*strobe)*gleam*smooth(.83,1,formation),1,1);
    }
    // Recalculate the destination from the current hand every frame.
    const ballY=span*mix(.197,yBoard,pin);
    if(gather){
      const offset=ballY-pinOffset;
      render.gather(baseX-sR*offset,baseY-cR*offset,returning,opacity/gather.opacity);
    }
    // Three inclined orbits contract into the spark from which the form grows.
    const charge=(1-smooth(.06,.52,formation))*opacity;
    if(charge>.005){
      const radius=span*(.195+.026*sin(4*t))*(1-.64*smooth(.02,.30,formation));
      const y=ballY;
      for(let k=0;k<3;k++){
        const angle=t*.73+k*PI/3,cc=cos(angle),ss=sin(angle);
        for(let j=0;j<176;j++){
          const u=j/176,q=u*TAU+1.92*t+k*2.15;
          const i=radius*cos(q),v=radius*.42*sin(q);
          dot(i*cc-v*ss,y+i*ss+v*cc,sin(q)*radius*.9,1.1+u*u*1.6,charge*(.22+u*u*.75),1,u>.984?.85:0);
        }
      }
      dot(0,y,0,span*.073,charge*.6,1,.32);
      dot(0,y,1,span*.018,charge*1.4,.42,1);
    }
    // Sparse, broken halos under the tree, with a wandering spiral during growth.
    if(opacity>.01){
      const liftWave=smooth(.06,.95,formation);
      const wave=energy+flux*.74;
      const ring=clamp(.47+.56*wave+.47*strobe)*smooth(0,.36,arrival);
      const spinSpeed=t*1.62;
      const r=span*(.16+.066*wave+.015*sin(t*1.2));
      for(let j=0;j<450;j++){
        const q=j/450*TAU+spinSpeed,second=j%3===0;
        const u=q*(second?2:1),rr=r*(second?.78:1),light=(.52+.48*cos(q*3.0))**3;
        const size=span*.0038+(j%71===0?1.48:0);
        dot(cos(u)*rr,rr*.165*sin(u)+span*.003,sin(u)*rr,size,ring*(.23+light),.87,j%71===0?.88:0);
      }
      if(energy>.01&&!target){
        for(let i=0;i<350;i++){
          const p=i/350,y=max(0,liftWave-p*.24);
          const rad=(.428-.358*y)*span;
          const angle=y*TAU*3.35+t*1.25;
          dot(rad*cos(angle),y*span+rad*.083*sin(angle),rad*sin(angle),1.42+(1-p)*1.35,
              energy*(1-p)**1.55,.91,i%85===0?.92:.08);
        }
      }
      for(let i=0;i<motes.length;i++){
        const b=motes[i],shine=(.5+.5*sin(t*b.blink+b.phase))**3;
        if(i<240){
          const life=(b.r+t*(.17+.18*b.s))%1;
          const angle=b.phase+life*TAU+t*.26;
          const r=span*((.12+.26*b.s)*(.65+.35*life)+flux*.11);
          const pulse=sin(PI*life)*(.17+.46*shine+wave*.39+charge*.45);
          dot(cos(angle)*r,span*(life*(.32+.33*wave)-.08),r*sin(angle),
            b.size,pulse,b.gold||life<.52?1:.08,b.spark?shine:0);
        }
        if(burst<2.22&&!reduced){
          const life=clamp((burst-b.r*.095)/2.08);
          if(life===0||life===1)continue;
          const reach=(1-pow(1-life,3.3))*b.vel*1.78*span;
          const pos=reach*Math.sqrt(1-b.elevation*b.elevation);
          const drift=life*life*span*.28;
          const lit=(.32+.68*shine)*(1-smooth(.16,1,life))*.96;
          dot(pos*cos(b.phase),reach*b.elevation+span*(target?.30:.52)-drift,pos*sin(b.phase)*.66,
             b.size*(1.16+strobe),lit*1.24,b.gold,b.spark?.95:shine*.38);
        }
      }
    }
    view=live&&shapeReady&&formation>0&&!gather&&opacity>.01
      ?{count:render.count,x:lightOrigin.x,y:lightOrigin.y,opacity,dim}:null;
    for(let i=0;i<dust.length;i++){
      if(i>100&&opacity<.03)break;
      const s=dust[i],depth=s.depth;
      const y=((s.y+t*(.005+depth*.027))%1.04-.02)*h;
      const x=s.x*w+sin(t*.45+s.seed)*11*(1+depth);
      const tw=pow(.5+.5*sin(t*(.45+s.speed)+s.seed),2);
      const amount=i<100?.53+opacity*.21:opacity*.62;
      const light=s.light*(.37+.63*tw)*amount;
      const size=(s.hero?3.75:s.size*1.10)*clamp(h/820,.75,1.42);
      render.point(x-baseX,baseY-y,0,size,light,s.gold,s.hero?.75:0);
      if(depth>.965&&opacity>.05)render.point(x-baseX,baseY-y,0,10+s.size*8,.065*opacity*tw,s.gold,0);
    }
    render.draw();
  }
  requestAnimationFrame(frame);
  return {
    projection:b=>box=b,hand,state:source,lost(){if(live)clear()},
    gesture:mode=>select(mode),manual(next){select(next||(mode==='tree'?'neo':'tree'),true)},
    automatic(){if(live)clear()}
  };
}
