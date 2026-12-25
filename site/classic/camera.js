import {posture} from './gestures.js';
import {detector} from '../shared/detector.js';
import {debouncer} from '../shared/hand.js';
import {preview,startStream} from '../shared/stream.js';

const $=id=>document.getElementById(id);
const messages={
  connecting:'Connecting to NEO…',
  waiting:'Waiting for video…',
  offline:'NEO disconnected.\nCheck the connection.\nRetrying…',
  occupied:'NEO is in use.\nClose other camera apps.\nRetrying…',
  sdk:'NEO SDK not found.\nSet NEO_SDK and restart.\nPress 1 or 2 for the demo.',
  codec:'This format needs PyAV.\nInstall PyAV and restart.',
  server:'Local service disconnected.\nRestart the local server.'
};

export function connect(change,showMessage){
  const gate=debouncer(change);
  const hand=detector('classic',missing=>{
    if(missing)showMessage('Enable WebGL or run python prepare.py --cpu on Windows x64.',8000);
  });
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{alpha:false});
  const badge=document.querySelector('.connection');
  let rotation=0,generation=0,status='';
  try{rotation=Number(localStorage.getItem('neoRotation'))||0}catch{}
  function reset(){gate.reset();generation++}
  function rotate(){
    rotation=(rotation+90)%360;reset();
    try{localStorage.setItem('neoRotation',rotation)}catch{}
    $('rotate').title='Current rotation: '+rotation+'°';
  }
  function state(value){
    if(value===status)return;
    status=value;
    const live=value==='live',init=value==='connecting';
    badge.dataset.state=live?'live':init?'connecting':'offline';
    $('linkText').textContent=live?'NEO connected':init?'Connecting to NEO…':value==='occupied'?'NEO in use':'NEO disconnected';
    $('notice').hidden=live;
    $('notice').textContent=messages[value]||'';
    if(!live){
      reset();
      const feed=$('feed');
      feed.getContext('2d').clearRect(0,0,feed.width,feed.height);
    }
  }
  async function processImage(r,current) {
    const bitmap=await createImageBitmap(await r.blob());
    const turn=rotation%180!==0,ratio=640/Math.max(bitmap.width,bitmap.height);
    const width=Math.round(ratio*(turn?bitmap.height:bitmap.width));
    const height=Math.round(ratio*(turn?bitmap.width:bitmap.height));
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
    ctx.save();ctx.translate(width/2,height/2);ctx.rotate(rotation*Math.PI/180);
    const w=turn?height:width,h=turn?width:height;
    ctx.drawImage(bitmap,-w/2,-h/2,w,h);
    ctx.restore();bitmap.close();
    const lm=await hand.detect(canvas);
    if(generation!==current||document.hidden)return;
    state('live');
    const shape=posture(lm,width/height);
    gate.push(shape==='tree'||shape==='neo'?shape:null,performance.now());
    if(!$('monitor').hidden)preview(canvas,lm);
  }
  startStream({
    generation:()=>generation,processImage,state,
    onHide(){reset();ctx.clearRect(0,0,canvas.width,canvas.height)}
  });
  return {reset,rotate};
}
