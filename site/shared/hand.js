// Scale-independent finger curl in image space. No left/right or up/down assumptions.
export function measureHand(lm,aspect=1){
  if(!lm?.length)return null;
  const p=lm.map(({x,y,z})=>[x*aspect,y,z*aspect*.68]);
  const distance=(a,b)=>Math.hypot(...p[a].map((v,i)=>v-p[b][i]));
  const span=(distance(0,9)+distance(5,17))*.5;
  if(!isFinite(span)||span<.018)return null;
  let straight=0,curled=0;
  for(const root of [5,9,13,17]){
    const pip=root+1,tip=root+3;
    const finger=distance(root,pip)+distance(pip,pip+1)+distance(pip+1,tip);
    const reach=distance(tip,root)/finger;
    const extension=(distance(0,tip)-distance(0,pip))/span;
    if(reach>.83 && extension>.14)straight++;
    if(reach<.74 || extension<.01)curled++;
  }
  return {distance,span,straight,curled};
}

// Only distinct frames pass this gate. Loss of tracking keeps the last shape.
export function debouncer(onChange){
  let seen=null,count=0,first=0,last=0,latched=null;
  const reset=()=>{seen=null;count=0;first=0;last=0;latched=null};
  return {reset,push(next,now){
    if(!next){seen=null;count=0;if(now-last>650)latched=null;return}
    if(next!==seen || now-last>1450){seen=next;count=0;first=now}
    last=now;count++;
    if(count>=2 && now-first>=125 && latched!==next){
      if(onChange(next)!==false)latched=next;
    }
  }};
}
