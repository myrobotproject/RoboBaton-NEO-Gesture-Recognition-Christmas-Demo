// All AR coordinates are CSS pixels, measured from the upper left of the viewport.
export const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
export const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a));return t*t*(3-2*t)};

export function projection(iw,ih,w,h,fit) {
  const scale=(fit?Math.min:Math.max)(w/iw,h/ih);
  const width=iw*scale,height=ih*scale;
  return {width,height,left:(w-width)*.5,top:(h-height)*.5};
}

// One Euro filter. Input velocity controls bandwidth, independently of frame rate.
class OneEuro {
  constructor(cutoff,beta){this.cutoff=cutoff;this.beta=beta}
  sample(x,dt){
    if(this.v===undefined || dt>.32 || dt<=0){this.speed=0;this.prev=x;return this.v=x}
    const alpha=hz=>1/(1+1/(Math.PI*2*dt*hz));
    this.speed+=alpha(1.65)*((x-this.prev)/dt-this.speed);
    this.prev=x;
    this.v+=alpha(this.cutoff+this.beta*Math.abs(this.speed))*(x-this.v);
    return this.v;
  }
}
export const TREE_SCALE=1.30;
const INDEX_FINGER_TIP=8;
export function handTracker(){
  let filters,last=0,pose=null;
  function clear(){
    last=0;pose=null;
    filters=[new OneEuro(2.4,.028),new OneEuro(2.4,.028),new OneEuro(1.8,.018),new OneEuro(1.3,1.7),new OneEuro(1.35,1.2),new OneEuro(3.0,3.5),
      new OneEuro(3.6,.038),new OneEuro(3.6,.038)];

  }
  clear();
  function track(lm,box,w,h,now){
    if(lm?.length!==21)return null;
    const dt=(now-last)*.001;
    const p=lm.map(({x,y,z})=>({x:x*box.width+box.left,y:y*box.height+box.top,z:z*box.width}));
    if(p.some(v=>!Number.isFinite(v.x+v.y+v.z)))return null;
    const len=(i,j)=>Math.hypot(p[i].x-p[j].x,p[i].y-p[j].y,(p[i].z-p[j].z)*.62);
    const span=(len(5,17)*.54+len(0,9)*.46);
    if(span<12)return null;
    const avg=(key)=>[5,9,13,17].reduce((s,i)=>s+p[i][key],0)/4;
    const mx=avg('x'),my=avg('y');
    if(mx<-.09*w||mx>1.09*w||my<-.08*h||my>1.13*h)return null;
    let reach=0;
    for(const i of [5,9,13,17])reach+=clamp((len(0,i+3)-len(0,i+1))/span/.54)*.25;
    const roll=clamp(Math.atan2(mx-p[0].x,Math.max(span*.32,p[0].y-my)),-1.25,1.25);
    const yaw=clamp((p[17].z-p[5].z)/span,-.85,.85);
    const px=mx*.73+p[0].x*.27,py=my*.73+p[0].y*.27;
    // The fingertip has its own filters. Moving only the index finger moves
    // the board while the other objects still use the original palm pivot.
    const tip=p[INDEX_FINGER_TIP];
    const [x,y,s,r,t,openness,tipX,tipY]=[px,py,span,roll,yaw,reach,tip.x,tip.y]
      .map((v,i)=>filters[i].sample(v,dt));

    last=now;pose={x,y,s,r,t,openness,tipX,tipY,now};
    return pose;
  }
  return {track,clear,get current(){return pose}};
}

// Palm placement for the tree and energy ball. The board takes its scale
// and tilt from this function, but uses the filtered fingertip as its centre.
export function place(p,w,h,blend,treeAmount=0){
  const {s,r,openness}=p;
  const lift=(.72+.36*openness)*s*(.75+.25*Math.cos(r));
  const fraction=1-.384*blend;
  const nominal=clamp(s*(3.38+.31*blend),Math.min(h*.26,w*.57),Math.min(h*.69,w*.89));
  const desired=clamp(p.y-lift,h*.13,h*.92);
  // Close hands can reach the top edge. Keep the full object readable by
  // allowing it to overlap the hand instead of clipping it or jumping sideways.
  const base=Math.min(nominal,Math.max(.78*nominal,(desired-.065*h)/fraction));
  const size=base*(1+(TREE_SCALE-1)*treeAmount);
  // Retain the palm anchor. Use only the minimum displacement necessary to
  // keep a larger crown in frame when the hand is near the top or sides.
  const y=Math.max(desired,base*fraction+.065*h,size*fraction+.012*h);
  const edge=Math.min(w*.5,Math.max(Math.min(w*.46,base*(.437+.108*blend)),size*.43));
  const x=clamp(p.x+Math.sin(r)*lift*.42,edge,w-edge);
  return {x,y,size,roll:-r*.153,yaw:p.t*.51};
}
