const INK='#1A1410',PAPER='#EFE3C8',OCRE='#D99A2B',TERRA='#6B3E26',MAR='#2F6F73',CEU='#8FB8C9',RED='#C2412D',YEL='#F4C543',SKIN='#E2B48C',SKIN_D='#BE8660',NIGHT='#1F2A3A',NIGHT2='#2B3A4E',GREY='#7C8A8E',DRED='#7A2A1F';
const sw=(w)=>`stroke="${INK}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"`;
const ease=x=>x<0?0:x>1?1:x*x*(3-2*x);
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const rnd=n=>{const x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)};
const lerp=(a,b,p)=>a+(b-a)*p;
const cam=(p,z0,z1,x0,x1,y0,y1,cx=540,cy=960)=>{const z=lerp(z0,z1,p),x=lerp(x0,x1,p),y=lerp(y0,y1,p);return `translate(${cx+x} ${cy+y}) scale(${z}) translate(${-cx} ${-cy})`};
const shk=(t,a)=>`translate(${Math.sin(t*61)*a} ${Math.cos(t*53)*a})`;
const R=(x,y,w,h,f,s=10)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}" ${s?sw(s):''}/>`;
const C=(x,y,r,f,s=0)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" ${s?sw(s):''}/>`;
const PG=(pts,f,s=10,o=1)=>`<polygon points="${pts}" fill="${f}" ${s?sw(s):''} opacity="${o}"/>`;
const TX=(x,y,txt,sz,f,anchor='middle',extra='')=>`<text x="${x}" y="${y}" text-anchor="${anchor}" font-family="Poppins,Arial Black,sans-serif" font-weight="800" font-size="${sz}" fill="${f}" ${extra}>${txt}</text>`;

/* ---------- peças reutilizáveis ---------- */
function snow(t,n,sp,col=PAPER){return [...Array(n)].map((_,i)=>{const x=(rnd(i+3)*1200-60+Math.sin(t*1.5+i)*30+1200)%1200,y=((rnd(i+90)*2000+t*sp*(0.6+rnd(i)))%2000)-40;return C(x,y,4+rnd(i+5)*8,col).replace('/>',' opacity=".85"/>')}).join('')}
function embers(t,n,col=YEL){return [...Array(n)].map((_,i)=>{const x=rnd(i)*1080+Math.sin(t*2+i)*40,y=1920-((rnd(i+50)*1920+t*240*(0.5+rnd(i+3)))%1920);return C(x,y,3+rnd(i+9)*6,col).replace('/>',` opacity="${0.4+rnd(i+2)*.5}"/>`)}).join('')}
function dust(t,n,col=YEL){return [...Array(n)].map((_,i)=>{const x=(rnd(i)*1080+t*18*(i%3+1))%1080,y=(rnd(i+40)*1920-t*50*(1+i%2)+1920)%1920;return C(x,y,4+rnd(i+9)*6,col).replace('/>',' opacity=".55"/>')}).join('')}
function bands(cols,y0,y1){const h=(y1-y0)/cols.length;return cols.map((c,i)=>R(-20,y0+i*h,1120,h+2,c,0)).join('')}
function windows(x,y,w,h,col,t,seed=0){let g='';for(let wy=y+50;wy<y+h-70;wy+=105)for(let wx=x+28;wx<x+w-60;wx+=88){const on=rnd(wx*7+wy+seed)>.45;g+=R(wx,wy,46,64,on?(rnd(wx+wy+Math.floor(t*3))>.97?INK:col):INK,5)}return g}
function building(x,w,h,base,col,t,seed){return R(x,base-h,w,h+800,col==='x'?TERRA:col,10)+windows(x,base-h,w,h,YEL,t,seed)}
/* homem andando (3/4) — visual simples e reconhecível no celular */
function man(x,y,s,t,o={}){const {coat=MAR,hat=null,walk=1,sack=false,hunch=0,head=SKIN,helmet=false,spd=7}=o;const sp=Math.sin(t*spd)*walk,ab=Math.abs(Math.sin(t*spd))*walk*10;
 return `<g transform="translate(${x} ${y-ab}) scale(${s})">
  <path d="M-30 0 L-34 ${200+sp*34}" ${sw(26)} fill="none"/><path d="M30 0 L34 ${200-sp*34}" ${sw(26)} fill="none"/>
  <rect x="-52" y="${200+sp*34}" width="46" height="22" fill="${INK}"/><rect x="8" y="${200-sp*34}" width="46" height="22" fill="${INK}"/>
  <path d="M-70 10 Q-78 -190 ${-5+hunch} -230 Q80 -190 74 10Z" fill="${coat}" ${sw(12)}/>
  <path d="M-62 -150 L${-100-sp*14} -30" ${sw(34)} fill="none"/><path d="M62 -150 L${100+sp*14} -30" ${sw(34)} fill="none"/>
  ${sack?`<ellipse cx="-90" cy="-190" rx="62" ry="78" fill="${TERRA}" ${sw(11)}/>`:''}
  <ellipse cx="${hunch}" cy="-285" rx="58" ry="66" fill="${head}" ${sw(11)}/>
  ${helmet?`<path d="M${hunch-70} -290 Q${hunch} -400 ${hunch+70} -290 Z" fill="${GREY}" ${sw(11)}/>`:hat?`<path d="M${hunch-72} -300 L${hunch+72} -300 L${hunch+50} -372 L${hunch-50} -372Z" fill="${hat}" ${sw(11)}/>`:`<path d="M${hunch-58} -300 Q${hunch} -370 ${hunch+58} -296 Q${hunch+10} -320 ${hunch-58} -300Z" fill="${INK}"/>`}
 </g>`}
/* silhueta de multidão */
function crowd(y,n,t,o={}){const {col=INK,s=1,spread=1080,x0=0,arms=false,seed=0}=o;let g='';for(let i=0;i<n;i++){const x=x0+(i+0.5+(rnd(i+seed)-.5)*.6)*spread/n,yy=y+rnd(i+seed+7)*60+Math.sin(t*4+i*1.7)*5,k=s*(.85+rnd(i+seed+3)*.35);
  g+=`<g transform="translate(${x} ${yy}) scale(${k})"><circle cx="0" cy="-92" r="32" fill="${col}"/><path d="M-46 80 Q-50 -52 0 -58 Q50 -52 46 80Z" fill="${col}"/>${arms&&(Math.sin(t*5+i*2.3)>.2)?`<path d="M40 -30 L62 -118" stroke="${col}" stroke-width="22" stroke-linecap="round"/>`:''}</g>`}return g}
/* nota de dinheiro */
function bill(x,y,r,s,t,txt='1.000.000'){return `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})">${R(-120,-60,240,120,PAPER,8)}${C(0,0,34,OCRE,6)}${TX(0,-22,txt,26,INK).replace('text-anchor','text-anchor')}${R(-104,38,208,10,TERRA,0)}</g>`}
/* rosto de Hitler (estilizado, jovem/adulto) */
function face(x,y,s,o={}){const {mood='stern',look=0,blink=0,hair=INK,rot=0}=o;
 const eyeH=blink>0.5?3:15;
 const brows=mood==='shout'?`<path d="M-100 -52 L-26 -22 M100 -52 L26 -22" ${sw(15)} fill="none"/>`:mood==='calm'?`<path d="M-96 -36 Q-60 -52 -22 -36 M96 -36 Q60 -52 22 -36" ${sw(14)} fill="none"/>`:`<path d="M-100 -46 L-24 -28 M100 -46 L24 -28" ${sw(16)} fill="none"/>`;
 const mouth=mood==='shout'?`<ellipse cx="0" cy="112" rx="44" ry="${34+Math.abs(Math.sin(s*0+look*0))*0}" fill="${INK}"/><rect x="-30" y="92" width="60" height="14" fill="${PAPER}"/>`:`<path d="M-30 112 Q0 122 30 110" ${sw(11)} fill="none"/>`;
 return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})">
  <ellipse cx="-148" cy="10" rx="24" ry="40" fill="${SKIN}" ${sw(10)}/><ellipse cx="148" cy="10" rx="24" ry="40" fill="${SKIN}" ${sw(10)}/>
  <ellipse cx="0" cy="0" rx="146" ry="184" fill="${SKIN}" ${sw(14)}/>
  <path d="M-152 -30 Q-170 -190 0 -198 Q172 -190 150 -20 Q110 -128 30 -138 Q-60 -116 -96 -50 Q-130 -30 -152 -30Z" fill="${hair}"/>
  ${brows}
  <ellipse cx="-62" cy="4" rx="22" ry="${eyeH}" fill="${INK}"/><ellipse cx="62" cy="4" rx="22" ry="${eyeH}" fill="${INK}"/>
  <circle cx="${-62+look}" cy="0" r="6" fill="${PAPER}"/><circle cx="${62+look}" cy="0" r="6" fill="${PAPER}"/>
  <path d="M6 16 L-16 84 L22 88" fill="none" ${sw(10)}/>
  <rect x="-40" y="90" width="80" height="24" fill="${INK}"/>
  ${mouth.replace('y="92"','y="120"').replace('cy="112"','cy="140"').replace('M-30 112 Q0 122 30 110','M-26 138 Q0 148 26 136')}
 </g>`}
function suitedBody(x,y,s,col=INK,tie=RED){return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-300 900 L-260 150 Q0 20 260 150 L300 900Z" fill="${col}" ${sw(14)}/><path d="M-60 40 L0 300 L60 40Z" fill="${PAPER}" ${sw(10)}/><path d="M-18 100 L18 100 L26 340 L0 380 L-26 340Z" fill="${tie}" ${sw(8)}/></g>`}
const PRES_HEAD=(x,y,s)=>`<g transform="translate(${x} ${y}) scale(${s})"><ellipse cx="0" cy="0" rx="130" ry="165" fill="${SKIN}" ${sw(13)}/><path d="M-130 -20 Q-130 -150 0 -165 Q130 -150 130 -20 Q110 -90 0 -100 Q-110 -90 -130 -20Z" fill="${PAPER}" ${sw(9)}/><path d="M-100 80 Q0 50 100 80 Q60 130 0 112 Q-60 130 -100 80Z" fill="${PAPER}" ${sw(9)}/><path d="M-84 -26 L-28 -14 M84 -26 L28 -14" ${sw(14)} fill="none"/><ellipse cx="-52" cy="8" rx="16" ry="11" fill="${INK}"/><ellipse cx="52" cy="8" rx="16" ry="11" fill="${INK}"/></g>`;

function eyesScene(t,d){const p=t/d,look=Math.sin(t*2.2)*20+(t>1.1?14:0),blink=t>1.25&&t<1.5?Math.sin((t-1.25)/.25*Math.PI):0;
 const eyes=[[330,860],[760,880]].map(([cx,cy],i)=>{const e=`M${cx-175} ${cy+8} Q${cx} ${cy-95} ${cx+175} ${cy-6} Q${cx} ${cy+70} ${cx-175} ${cy+8}Z`;
  return `<clipPath id="e${i}"><path d="${e}"/></clipPath><path d="${e}" fill="${PAPER}" ${sw(14)}/><g clip-path="url(#e${i})">${C(cx+look,cy,74,CEU,9)}${C(cx+look,cy,30,INK)}${C(cx+look-18,cy-20,11,PAPER)}${R(cx-190,cy-130,380,blink*215,SKIN,0)}</g><path d="${e}" fill="none" ${sw(14)}/><path d="M${cx-170} ${cy-4} Q${cx} ${cy-130} ${cx+170} ${cy-10}" fill="none" ${sw(10)}/>`}).join('');
 const stripes=[...Array(6)].map((_,i)=>PG(`${-200+i*260+t*60},0 ${-80+i*260+t*60},0 ${520+i*260+t*60},1920 ${400+i*260+t*60},1920`,INK,0,.1)).join('');
 return `<g transform="${cam(p,1,1.14,0,0,0,-30)}">${R(-100,-100,1280,2120,SKIN,0)}${PG('520,640 640,640 700,1500 470,1500',SKIN_D,0,.9)}${PG('-100,1280 1180,1100 1180,2020 -100,2020',SKIN_D,0,.35)}
 <path d="M60 520 L620 560 L600 660 L90 640Z" fill="${INK}"/><path d="M1020 540 L520 570 L560 680 L1000 650Z" fill="${INK}" transform="translate(0 40)"/>${eyes}
 <path d="M560 940 Q540 1280 500 1380" fill="none" ${sw(13)}/><path d="M440 1440 Q540 1500 650 1430" fill="none" ${sw(14)}/>${stripes}</g>`}

