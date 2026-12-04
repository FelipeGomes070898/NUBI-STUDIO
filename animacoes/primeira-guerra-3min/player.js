/* ---------- player ---------- */
const stage=document.getElementById('stage'),world=document.getElementById('world'),turb=document.getElementById('turb'),capEl=document.getElementById('cap'),flashEl=document.getElementById('flash');
function fit(){const s=Math.min(innerWidth/1080,innerHeight/1920);stage.style.transform=`scale(${s}) translate(-540px,-960px)`}
addEventListener('resize',fit);fit();
function render(t){
  const FPS=TL.fps;t=Math.max(0,Math.min(t,TL.total-0.001));
  const f=Math.floor(t*FPS);let S=TL.shots[0];for(const s of TL.shots)if(t>=s.s)S=s;
  const ts=Math.floor((t-S.s)*FPS)/FPS,d=S.e-S.s;
  turb.setAttribute('seed',(f%3)+1);
  world.innerHTML=(SC[S.sc]||SC.capEyes)(ts,d);
  const ch=S.chunks.find(c=>ts>=c.a&&ts<c.b);capEl.textContent=ch?ch.txt:'';
  const pop=ch?Math.max(0,1-(ts-ch.a)/.2):0;capEl.style.transform=`scale(${1+.25*pop*pop})`;
  flashEl.setAttribute('opacity',ts<2/FPS?(0.5-ts*FPS*.2):0);
  
  return S.id;
}
window.__render=render;
render(0);
document.getElementById('play').onclick=()=>{document.getElementById('ui').style.display='none';const t0=performance.now();let lf=-1;(function loop(now){const t=(now-t0)/1000,f=Math.floor(t*TL.fps);if(f!==lf){lf=f;render(t)}if(t<TL.total)requestAnimationFrame(loop)})(t0)};
