import {startScene} from './scene.js';
import {connect} from './camera.js';

const $=id=>document.getElementById(id);
const body=document.body;
let scene,bridge,timer;
function toast(msg,ms=1700){
  $('toast').textContent=msg;$('toast').hidden=false;
  clearTimeout(timer);timer=setTimeout(()=>$('toast').hidden=true,ms);
}
function monitor(open){
  if(open)clean(false);
  $('camera').setAttribute('aria-expanded',String(open));
  $('monitor').hidden=!open;
  if(!open){
    const c=$('feed');c.getContext('2d').clearRect(0,0,c.width,c.height);
  }
}
function clean(hide){
  if(hide)monitor(false);
  body.classList.toggle('minimal',hide);
  $('camera').parentElement.inert=hide;
  $('toast').hidden=true;
}
async function fullscreen(){
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{clean(!body.classList.contains('minimal'))}
}
document.addEventListener('fullscreenchange',()=>{
  $('full').title=document.fullscreenElement?'Exit fullscreen (F)':'Enter fullscreen (F)';
  $('full').setAttribute('aria-label',$('full').title);
});
function rotate(){if(bridge)toast('Camera rotation '+bridge.rotate()+'°')}
function fit(){if(bridge)toast(bridge.toggleFit()?'Full frame':'Fill screen')}
function choose(next){bridge?.reset();scene?.manual(next)}
$('camera').onclick=()=>monitor($('monitor').hidden);
$('close').onclick=()=>monitor(false);
$('full').onclick=fullscreen;
$('clean').onclick=()=>clean(true);
$('rotate').onclick=rotate;
$('fit').onclick=fit;
document.addEventListener('pointerdown',e=>{
  if(!$('monitor').hidden&&!$('monitor').contains(e.target)&&!$('camera').contains(e.target))monitor(false);
});
window.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||e.repeat)return;
  switch(e.key.toLowerCase()){
    case '1':choose('tree');break;
    case '2':choose('neo');break;
    case ' ':e.preventDefault();choose();break;
    case 'f':fullscreen();break;
    case 'h':clean(!body.classList.contains('minimal'));break;
    case 'c':if(bridge)monitor($('monitor').hidden);break;
    case 'v':fit();break;
    case 'r':rotate();break;
    case 'escape':
      clean(false);monitor(false);bridge?.reset();scene?.automatic();break;
  }
});
try{
  scene=await startScene($('stage'),()=>{if(body.classList.contains('minimal'))clean(false)});
  if(new URL(location.href).searchParams.get('demo')==='1'){
    scene.state('demo');$('camera').hidden=true;
  }else bridge=connect(scene);
}catch(e){
  console.error(e);
  $('camera').hidden=true;
  $('offline').setAttribute('role','alert');
  $('offline').textContent='AR failed to load. Run python prepare.py and restart the server.';
}
