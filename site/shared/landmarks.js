// Keep the synchronous MediaPipe inference off the animation thread.
let model;
(async()=>{
  const {HandLandmarker,FilesetResolver}=await import('../vendor/vision_bundle.mjs');
  const wasm=await FilesetResolver.forVisionTasks(new URL('../vendor/wasm',location.href).href);
  const create=delegate=>HandLandmarker.createFromOptions(wasm,{
    baseOptions:{modelAssetPath:new URL('../vendor/hand_landmarker.task',location.href).href,delegate},
    ...(delegate==='GPU'?{canvas:new OffscreenCanvas(1,1)}:{}),
    runningMode:'VIDEO',numHands:1,minTrackingConfidence:.5,minHandDetectionConfidence:.46,minHandPresenceConfidence:.5
  });
  const backend=new URL(location.href).searchParams.has('cpu')?'CPU':'GPU';
  model=await create(backend);
  postMessage({ready:true,backend});
})().catch(error=>postMessage({error:String(error)}));

let inset;
function paddedHand(image){
  // A narrow border leaves room for the palm detector when fingertips reach an edge.
  const w=image.width,h=image.height;
  const x=Math.round(w*.085),y=Math.round(h*.085);
  if(!inset||inset.width!==w+2*x||inset.height!==h+2*y)inset=new OffscreenCanvas(w+2*x,h+2*y);
  const ctx=inset.getContext('2d',{alpha:false});
  ctx.fillStyle='#727272';ctx.fillRect(0,0,inset.width,inset.height);
  ctx.drawImage(image,x,y);
  return model.detectForVideo(inset,performance.now()).landmarks[0]?.map(p=>({
    x:(p.x*inset.width-x)/w,y:(p.y*inset.height-y)/h,z:p.z*inset.width/w
  }))||null;
}

self.onmessage=({data})=>{
  const {image}=data;
  try {
    postMessage({landmarks:paddedHand(image)});
  }catch(error){postMessage({error:String(error)})}
  finally{image.close()}
};
