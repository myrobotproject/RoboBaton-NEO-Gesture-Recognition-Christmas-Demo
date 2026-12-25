import {startScene} from './scene.js';

const $=id=>document.getElementById(id);
let mode='tree',morph=null,toastId,manualUntil=0;
let resetGesture=()=>{},rotateCamera=()=>{};
const showMessage=(msg,delay=2400)=>{
  $('toast').textContent=msg;
  $('toast').hidden=false;
  clearTimeout(toastId);
  toastId=setTimeout(()=>$('toast').hidden=true,delay);
};

function setMode(next,manual=false) {
  if(manual){manualUntil=performance.now()+950;resetGesture()}
  else if(performance.now()<manualUntil)return false;
  if(mode===next)return true;
  mode=next;
  document.body.dataset.scene=next;
  morph?.(next);
  return true;
}
function showCamera(open) {
  if(open&&document.body.classList.contains('minimal'))minimal(false);
  $('camera').setAttribute('aria-expanded',String(open));
  $('monitor').hidden=!open;
  if(!open) {
    const c=$('feed');
    c.getContext('2d').clearRect(0,0,c.width,c.height);
  }
}
function minimal(hide) {
  if(hide)showCamera(false);
  document.body.classList.toggle('minimal',hide);
  $('camera').parentElement.inert=hide;
  if(hide)showMessage('Click or press H to show controls',1800);
}
async function fullscreen() {
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{minimal(!document.body.classList.contains('minimal'))}
}
document.addEventListener('fullscreenchange',()=>{
  $('full').title=document.fullscreenElement?'Exit fullscreen (F)':'Enter fullscreen (F)';
  $('full').setAttribute('aria-label',$('full').title);
});
$('camera').onclick=()=>showCamera($('monitor').hidden);
$('close').onclick=()=>showCamera(false);
$('full').onclick=fullscreen;
$('clean').onclick=()=>minimal(true);
$('rotate').onclick=()=>rotateCamera();
window.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.repeat)return;
  switch(e.key.toLowerCase()){
    case '1':setMode('tree',true);break;
    case '2':setMode('neo',true);break;
    case ' ':
      e.preventDefault();setMode(mode==='tree'?'neo':'tree',true);break;
    case 'f':fullscreen();break;
    case 'h':minimal(!document.body.classList.contains('minimal'));break;
    case 'c':if(!$('camera').hidden)showCamera($('monitor').hidden);break;
    case 'escape':minimal(false);showCamera(false);break;
  }
});
document.addEventListener('pointerdown',e=>{
  if(!$('monitor').hidden&&!$('monitor').contains(e.target)&&!$('camera').contains(e.target))showCamera(false);
});
startScene($('stage'),()=>{
  if(document.body.classList.contains('minimal'))minimal(false);
}).then(fn=>{morph=fn;morph(mode)}).catch(e=>{
  console.error(e);
  showMessage('Could not load the scene. Reload the page.',20000);
});
if(new URL(location.href).searchParams.get('demo')==='1'){
  $('camera').hidden=true;
}else import('./camera.js').then(({connect})=>{
  const bridge=connect(setMode,showMessage);
  resetGesture=bridge.reset;
  rotateCamera=bridge.rotate;
}).catch(e=>{
  console.error(e);
  $('linkText').textContent='NEO disconnected';
  $('notice').textContent='Camera failed to load.\nReload the page.';
  document.querySelector('.connection').dataset.state='offline';
});
