const $=id=>document.getElementById(id);
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const lines=[[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]];

// The outline is purely visual and comes from the same landmarks as the skeleton.
function outline(lm,width,height) {
  const xs=lm.map(p=>p.x*width), ys=lm.map(p=>p.y*height);
  const left=Math.min(...xs),right=Math.max(...xs);
  const top=Math.min(...ys),bottom=Math.max(...ys);
  const margin=Math.max(8,.11*Math.max(right-left,bottom-top));
  return [Math.max(2,left-margin),Math.max(2,top-margin),
    Math.min(width-2,right+margin),Math.min(height-2,bottom+margin)];
}

export function preview(canvas,landmarks) {
  const feed=$('feed'),ctx=feed.getContext('2d');
  if(feed.width!==canvas.width||feed.height!==canvas.height){
    feed.width=canvas.width;feed.height=canvas.height;
  }
  const {width:w,height:h}=feed;
  ctx.save();
  ctx.drawImage(canvas,0,0);
  if(landmarks){
    const [left,top,right,bottom]=outline(landmarks,w,h);
    ctx.strokeStyle='#ffab3f';ctx.lineWidth=3;
    const size=Math.max(0,Math.min(14,(right-left)/3,(bottom-top)/3));
    for(const x of [left,right]) for(const y of [top,bottom]){
      ctx.beginPath();
      ctx.moveTo(x+(x===left?size:-size),y);ctx.lineTo(x,y);
      ctx.lineTo(x,y+(y===top?size:-size));ctx.stroke();
    }
    ctx.strokeStyle='#fff9';ctx.lineWidth=2.2;ctx.lineJoin='round';ctx.fillStyle='#ffa730';
    for(const path of lines){
      ctx.beginPath();
      for(const k of path)ctx.lineTo(w*landmarks[k].x,h*landmarks[k].y);
      ctx.stroke();
    }
    for(const v of landmarks){ctx.beginPath();ctx.arc(w*v.x,h*v.y,3.8,0,Math.PI*2);ctx.fill()}
  }
  ctx.restore();
}

// Both pages read the same latest frame. Each has its own rotation and tracking state.
export function startStream({generation,processImage,state,onHide}){
  let seq=0,lastFrame=0,disconnected=false;
  async function info(){
    try{
      const r=await fetch('/api/info',{cache:'no-store'});
      const data=await r.json();
      $('ip').textContent=new URL(data.device).host;
    }catch{}
  }
  // Fetch the next frame while processing the current one.
  // Keep at most one request pending, and discard it if the user rotates the input.
  function requestFrame(){
    const current=generation();
    const url='/api/frame?after='+seq;
    return fetch(url,{cache:'no-store',signal:AbortSignal.timeout(4800)})
      .then(r=>({r,current}),error=>({error,current}));
  }
  async function loop(){
    let pending;
    while(true){
      if(document.hidden){pending=null;await sleep(350);continue}
      try{
        const {r,current,error}=await (pending||requestFrame());
        pending=null;
        if(error)throw error;
        if(current!==generation()||document.hidden){await r.body?.cancel();continue}
        if(!r.ok)throw Error('HTTP '+r.status);
        disconnected=false;
        if(r.headers.get('Content-Type')==='image/jpeg'){
          seq=Number(r.headers.get('X-Sequence'));
          lastFrame=performance.now();
          pending=requestFrame();
          await processImage(r,current);
        }else{
          const data=await r.json();
          if(data.state!=='waiting'||performance.now()-lastFrame>1800)state(data.state);
          await sleep(data.state==='waiting'?80:750);
        }
      }catch(e){
        if(!disconnected)console.warn('NEO stream',String(e));
        disconnected=true;
        pending=null;state('server');seq=0;
        await sleep(1200);
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      onHide();seq=0;
      state('connecting');
    }
  });
  state('connecting');info();loop();
}
