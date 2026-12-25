import {focusSearch} from './focus.js';
import {projection} from './tracking.js';
import {posture} from './gestures.js';
import {detector} from '../shared/detector.js';
import {debouncer} from '../shared/hand.js';
import {preview,startStream} from '../shared/stream.js';

const $=id=>document.getElementById(id);
const messages={
  connecting:'Connecting to NEO…',waiting:'Waiting for video from NEO…',offline:'NEO is offline.\nCheck the USB cable and network. Retrying…',
  occupied:'NEO is in use.\nClose other camera apps.\nRetrying…',
  sdk:'NEO SDK not found.\nInstall the SDK and restart.\nPress 1 or 2 for the demo.',
  codec:'Video decoder unavailable.\nInstall PyAV and restart.',
  server:'Local server disconnected.\nRun python server.py --ar again.'
};

export function connect(events){
  const gate=debouncer(events.gesture),search=focusSearch();
  const prompt=$('prompt').querySelector('span'),hint=prompt.textContent;
  const hand=detector('ar',missing=>{
    prompt.textContent=missing?'Enable WebGL or run python prepare.py --cpu on Windows x64.':hint;
  });
  let viewport,lastSeen=0;
  const raw=$('world'),full=raw.getContext('2d',{alpha:false});
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{alpha:false});
  const badge=document.querySelector('.connection');
  let rotation=0,generation=0,status='',detecting=false,fit=false;
  try{
    rotation=Number(localStorage.getItem('neoARRotation'))||0;
    fit=localStorage.getItem('neoARFit')==='1';
  }catch{}
  function reset(){gate.reset();search.reset();generation++;events.lost()}
  function display(){
    const box=projection(raw.width,raw.height,innerWidth,innerHeight,fit);
    Object.assign(raw.style,{width:box.width+'px',height:box.height+'px',left:box.left+'px',top:box.top+'px'});
    viewport=box;events.projection(box);
    $('fit').setAttribute('aria-pressed',String(fit));
    $('fit').title=fit?'Fill screen (V)':'Show full frame (V)';
  }
  function rotate(){
    rotation=(rotation+90)%360;reset();
    try{localStorage.setItem('neoARRotation',rotation)}catch{}
    $('rotate').title='Rotate 90° clockwise (R). Current rotation '+rotation+'°';
    return rotation;
  }
  function toggleFit(){
    fit=!fit;
    try{localStorage.setItem('neoARFit',fit?'1':'0')}catch{}
    reset();display();return fit;
  }
  function state(value){
    if(value===status)return;
    status=value;
    const live=value==='live',init=value==='connecting'||value==='waiting';
    badge.dataset.state=live?'live':init?'connecting':'offline';
    $('linkText').textContent=live?'NEO connected':init?'Connecting…':value==='occupied'?'NEO in use':'NEO offline';
    $('notice').hidden=live;
    $('notice').textContent=messages[value]||'';
    if(!live){
      reset();
      const feed=$('feed');
      feed.getContext('2d').clearRect(0,0,feed.width,feed.height);
      full.clearRect(0,0,raw.width,raw.height);
    }
    events.state(value);
  }
  // Let the display run at the source cadence even during slow CPU inference.
  // No frame queue: keep only the most recent image and one inference in flight.
  async function recognize(current){
    detecting=true;
    try{
      const scale=640/Math.max(raw.width,raw.height);
      const w=Math.round(raw.width*scale),h=Math.round(raw.height*scale);
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      ctx.drawImage(raw,0,0,w,h);
      const {points:lm,commit}=await search.read(hand,canvas,viewport);
      if(current!==generation||document.hidden)return;
      const now=performance.now();
      const valid=events.hand(lm,now);commit(valid);
      if(valid&&lastSeen&&now-lastSeen>760)gate.reset();
      if(valid)lastSeen=now;
      const label=valid?posture(lm,w/h):null;
      gate.push(label,now);
      if(!$('monitor').hidden)preview(canvas,lm);
    }catch(e){console.warn('NEO recognition',String(e))}
    finally{detecting=false}
  }
  async function processImage(r,current){
    const image=await createImageBitmap(await r.blob());
    try{
      if(generation!==current||document.hidden)return;
      const turn=rotation%180!==0,w=turn?image.height:image.width,h=turn?image.width:image.height;
      if(raw.width!==w||raw.height!==h){raw.width=w;raw.height=h;display()}
      full.save();full.translate(w*.5,h*.5);full.rotate(rotation*Math.PI/180);
      full.drawImage(image,-image.width*.5,-image.height*.5);
      full.restore();
      state('live');
      if(!detecting)recognize(current);
    }finally{image.close()}
  }
  window.addEventListener('resize',()=>{reset();display()});
  display();
  startStream({
    generation:()=>generation,processImage,state,
    onHide(){reset();ctx.clearRect(0,0,canvas.width,canvas.height)}
  });
  return {reset:gate.reset,rotate,toggleFit};
}
