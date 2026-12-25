import {clamp} from './tracking.js';

// Only one detector invocation per camera frame. When the hand is small,
// concentrate the next detection around it. On loss, alternate full-frame
// searches with overlapping square windows in the visible area of the image.
export function focusSearch(){
  const patch=document.createElement('canvas'),ctx=patch.getContext('2d',{alpha:false});
  let focus=null,scan=0,misses=0;
  const reset=()=>{focus=null;scan=0;misses=0};
  async function read(hand,input,view){
    const W=input.width,H=input.height;
    const sx=W/view.width,sy=H/view.height;
    const vx=Math.max(0,-view.left*sx),vy=Math.max(0,-view.top*sy);
    const vw=W-2*vx,vh=H-2*vy;
    const edge=Math.min(W,H,Math.max(Math.min(vw,vh)*1.08,Math.max(W,H)*.41));
    const crop=(x,y,s)=>({x:clamp(x-s/2,0,W-s),y:clamp(y-s/2,0,H-s),s});
    let area=focus;
    if(!area&&misses>0&&misses%2){
      const lane=[.5,.22,.78][scan++%3];
      const side=Math.min(edge,Math.min(W,H)*.88);
      area=vw>=vh?crop(vx+vw*lane,vy+vh*.64,side):crop(vx+vw*.5,vy+vh*lane,side);
    }
    if(area){
      const n=Math.round(area.s);
      if(patch.width!==n||patch.height!==n){patch.width=n;patch.height=n}
      ctx.drawImage(input,area.x,area.y,area.s,area.s,0,0,n,n);
    }
    const raw=await hand.detect(area?patch:input);
    const points=!area?raw:raw?.map(({x,y,z})=>({
      x:(area.x+x*area.s)/W,y:(area.y+y*area.s)/H,z:z*area.s/W
    }));
    // Keep all state updates in a separate commit so stale rotations never
    // overwrite the search window after an asynchronous inference.
    return {points,commit(valid){
      if(!valid){
        misses++;
        if(misses>=2)focus=null;
        return;
      }
      misses=0;scan=0;
      const palm=[0,5,9,13,17];
      const mean=k=>palm.reduce((s,i)=>s+points[i][k],0)/palm.length;
      const x=mean('x')*W,y=mean('y')*H;
      const len=(i,j)=>Math.hypot((points[i].x-points[j].x)*W,(points[i].y-points[j].y)*H);
      const scale=Math.max(len(5,17),len(0,9));
      const side=clamp(scale*4.55,edge*.66,Math.min(W,H));
      if(side<3.75*scale || side>.925*Math.max(W,H)){focus=null;return}
      const next=crop(x,y,side);
      if(!area)focus=next;
      else{
        const delta=Math.max(Math.abs(area.x-next.x),Math.abs(area.y-next.y));
        if(delta>.075*area.s||Math.abs(area.s-side)>.17*side)focus=next;
        else focus=area;
      }
    }};
  }
  return {read,reset};
}
