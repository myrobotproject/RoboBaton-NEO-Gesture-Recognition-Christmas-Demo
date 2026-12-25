// Browser MediaPipe uses WebGL to read frames, even with its CPU delegate.
// In environments without WebGL, send a bounded RGBA buffer to this PC's
// loopback service. The model and all camera data stay on the same PC.
export function detector(mode,onCpuStatus){
  let worker,ready=false,waiting,timer,local=false,backoff=0;
  let buffer,context,cpuMissing=false;
  function fallback(){
    if(local)return;
    local=true;
    console.info('NEO | Local MediaPipe CPU');
  }
  function recover(active, cpu){
    if(active!==worker)return;
    ready=false;
    worker?.terminate();worker=null;
    clearTimeout(timer);waiting?.(null);waiting=null;
    if(!cpu)start(true);
    else fallback();
  }
  function start(cpu){
    let active;
    try{
      active=new Worker(new URL('./landmarks.js'+(cpu?'?cpu=1':''),import.meta.url));
      worker=active;active.cpu=cpu;active.frames=0;
      timer=setTimeout(()=>recover(active,cpu),12000);
      active.onerror=e=>{e.preventDefault();recover(active,cpu)};
      active.onmessage=({data})=>{
        if(worker!==active)return;
        if(data.error)return recover(active,cpu);
        clearTimeout(timer);
        if(data.ready){ready=true;return}
        active.frames++;
        waiting?.(data.landmarks);waiting=null;
      };
    }catch(e){fallback()}
  }
  async function native(canvas){
    if(performance.now()<backoff)return null;
    if(!buffer){
      buffer=document.createElement('canvas');
      context=buffer.getContext('2d',{alpha:false,willReadFrequently:true});
    }
    const scale=448/Math.max(canvas.width,canvas.height);
    const w=Math.round(canvas.width*scale),h=Math.round(canvas.height*scale);
    const x=Math.round(w*.085),y=Math.round(h*.085),W=w+2*x,H=h+2*y;
    if(buffer.width!==W||buffer.height!==H){buffer.width=W;buffer.height=H}
    context.fillStyle='#727272';context.fillRect(0,0,W,H);
    context.drawImage(canvas,x,y,w,h);
    try{
      const r=await fetch('/api/hand',{
        method:'POST',mode:'same-origin',cache:'no-store',signal:AbortSignal.timeout(5000),
        headers:{'Content-Type':'application/octet-stream','X-Width':String(W),'X-Height':String(H),'X-NEO-Mode':mode},
        body:context.getImageData(0,0,W,H).data
      });
      if(!r.ok)throw Error('CPU '+r.status);
      const {points,state}=await r.json();
      const missing=state==='cpu-missing';
      if(missing!==cpuMissing){
        cpuMissing=missing;
        onCpuStatus(missing);
      }
      if(missing){
        backoff=performance.now()+5000;
        return null;
      }
      return points?.map(p=>({x:(p[0]*W-x)/w,y:(p[1]*H-y)/h,z:p[2]*W/w}))||null;
    }catch(e){
      console.warn('NEO | Local detection',String(e));
      backoff=performance.now()+1800;
      return null;
    }
  }
  let hasGL=false;
  try{hasGL=!!new OffscreenCanvas(1,1).getContext('webgl2')}catch{}
  if(!hasGL||new URL(location.href).searchParams.get('cpu')==='1')fallback();
  else start(false);
  return {
    async detect(canvas){
      if(local)return native(canvas);
      if(!ready)return null;
      const image=await createImageBitmap(canvas);
      if(!ready){image.close();return null}
      return new Promise(resolve=>{
        waiting=resolve;
        const active=worker;
        // First GPU inferences can include shader compilation. Keep the short
        // watchdog for subsequent frames, once the backend is hot.
        const timeout=!active.cpu&&active.frames<4?10000:3500;
        timer=setTimeout(()=>recover(active,active.cpu),timeout);
        try{active.postMessage({image},[image])}
        catch{image.close();recover(active,active.cpu)}
      });
    }
  };
}
