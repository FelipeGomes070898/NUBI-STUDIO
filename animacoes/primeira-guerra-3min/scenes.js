/* ===== Cenas — Primeira Guerra Mundial ===== */
const SOL={de:{c:'#6f7570',h:'#59605c'},fr:{c:'#4f7096',h:'#3d5b7d'},uk:{c:'#8a7a45',h:'#6e6338'},us:{c:'#7d7a4a',h:'#5f5d38'}};
const num=n=>Math.floor(n).toLocaleString('pt-BR');
function sol(x,y,s,t,o={}){const {k='uk',walk=1,spd=7,dir=1,prone=false,aim=false}=o,P=SOL[k],sp=Math.sin(t*spd)*walk,ab=Math.abs(Math.sin(t*spd))*walk*8;
 if(prone)return `<g transform="translate(${x} ${y}) scale(${s*dir} ${s})"><ellipse cx="0" cy="-22" rx="120" ry="34" fill="${P.c}" ${sw(9)}/><circle cx="-112" cy="-36" r="32" fill="${SKIN}" ${sw(8)}/><path d="M-138 -52 Q-112 -92 -84 -52Z" fill="${P.h}" ${sw(8)}/></g>`;
 const helm=k==='de'?`<path d="M-62 -292 Q0 -372 62 -292Z" fill="${P.h}" ${sw(10)}/><rect x="-6" y="-396" width="12" height="40" fill="${INK}"/>`:`<path d="M-70 -290 Q0 -386 70 -290Z" fill="${P.h}" ${sw(10)}/><rect x="-82" y="-296" width="164" height="14" fill="${P.h}" ${sw(8)}/>`;
 return `<g transform="translate(${x} ${y-ab}) scale(${s*dir} ${s})"><path d="M-28 0 L-32 ${190+sp*32}" ${sw(26)} fill="none"/><path d="M28 0 L32 ${190-sp*32}" ${sw(26)} fill="none"/><rect x="-54" y="${190+sp*32}" width="48" height="22" fill="${INK}"/><rect x="8" y="${190-sp*32}" width="48" height="22" fill="${INK}"/>
 <path d="M-66 10 Q-72 -190 0 -228 Q76 -190 70 10Z" fill="${P.c}" ${sw(12)}/>${R(-70,-60,140,16,INK,0)}
 <path d="M${aim?30:60} -180 L${aim?190:130} ${aim?-200:-20}" ${sw(26)} fill="none"/><path d="M40 -150 L${aim?230:150} ${aim?-210:-300}" ${sw(9)} fill="none"/>
 <ellipse cx="0" cy="-270" rx="54" ry="62" fill="${SKIN}" ${sw(11)}/>${helm}</g>`}
const cloud=(x,y,s,c=PAPER,o=.9)=>`<g transform="translate(${x} ${y}) scale(${s})" opacity="${o}">${C(0,0,60,c)}${C(70,10,50,c)}${C(-70,14,44,c)}${R(-100,10,200,50,c,0)}</g>`;
const wave=(t,y0,col,amp,sp=1,ph=0)=>{let d=`M-20 2000 L-20 ${y0}`;for(let x=-20;x<=1120;x+=40)d+=` L${x} ${y0+Math.sin(x*.012+t*sp+ph)*amp}`;return `<path d="${d} L1120 2000Z" fill="${col}" ${sw(7)}/>`};
const ship=(x,y,s,col=INK,t=0,flag=null)=>`<g transform="translate(${x} ${y}) scale(${s})"><path d="M-300 0 L300 0 L240 90 L-250 90Z" fill="${col}" ${sw(12)}/>${R(-130,-100,230,100,PAPER,11)}${R(-90,-170,80,70,PAPER,11)}${R(-60,-280,50,110,RED,10)}${flag?`<rect x="-300" y="30" width="540" height="22" fill="${flag[0]}"/><rect x="-300" y="52" width="540" height="22" fill="${flag[1]}"/>`:''}${[0,1,2].map(i=>C(-20+i*60+Math.sin(t*2+i)*8,-330-i*70,40+i*14,GREY,0).replace('/>',' opacity=".5"/>')).join('')}</g>`;
function biplane(x,y,s,rot,t,col=RED){return `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${s})"><path d="M-150 0 L-230 -50 L-230 30Z" fill="${col}" ${sw(10)}/><ellipse cx="0" cy="0" rx="130" ry="30" fill="${col}" ${sw(11)}/><rect x="-90" y="-100" width="190" height="16" fill="${PAPER}" ${sw(9)}/><rect x="-100" y="30" width="190" height="16" fill="${PAPER}" ${sw(9)}/><path d="M-50 -90 L-50 34 M60 -90 L60 34" ${sw(7)}/>${C(20,-22,22,SKIN,8)}<ellipse cx="136" cy="0" rx="${5+Math.abs(Math.sin(t*40))*6}" ry="60" fill="${INK}" opacity=".7"/></g>`}
function tokenGeo(){return {uk:[230,320,'INGLATERRA'],be:[410,500,'BÉLGICA'],fr:[260,730,'FRANÇA'],de:[600,560,'ALEMANHA'],au:[720,830,'ÁUSTRIA'],sr:[790,1060,'SÉRVIA'],ru:[900,360,'RÚSSIA'],us:[130,1100,'EUA']}}
function token(x,y,label,col,pop=1,shake=0){const sz=Math.min(32,150/label.length*1.45);return `<g transform="translate(${x+Math.sin(shake*50)*shake*8} ${y}) scale(${pop})"><circle cx="0" cy="0" r="80" fill="${col}" ${sw(12)}/>${TX(0,sz*.35,label,sz,PAPER,'middle',`stroke="${INK}" stroke-width="6" paint-order="stroke"`)}</g>`}
function arrow(a,b,c,prog,col=YEL,w=26){if(prog<=0)return'';const pts=[];const N=24;for(let i=0;i<=N*prog;i++){const u=i/N;pts.push([(1-u)*(1-u)*a[0]+2*(1-u)*u*c[0]+u*u*b[0],(1-u)*(1-u)*a[1]+2*(1-u)*u*c[1]+u*u*b[1]])}
 const l=pts[pts.length-1],p=pts[Math.max(0,pts.length-3)],ang=Math.atan2(l[1]-p[1],l[0]-p[0])*180/Math.PI;
 return `<polyline points="${pts.map(q=>q.join(',')).join(' ')}" fill="none" stroke="${INK}" stroke-width="${w+12}" stroke-linecap="round"/><polyline points="${pts.map(q=>q.join(',')).join(' ')}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/><g transform="translate(${l[0]} ${l[1]}) rotate(${ang})"><polygon points="-6,-46 70,0 -6,46" fill="${col}" ${sw(12)}/></g>`}
function mapBase(t,o={}){return `${R(-20,-20,1120,2000,o.sea||MAR,0)}${[0,1,2,3].map(i=>`<path d="M-20 ${180+i*300} Q300 ${150+i*300+Math.sin(t+i)*14} 600 ${190+i*300} T1120 ${170+i*300}" fill="none" stroke="${CEU}" stroke-width="5" opacity=".25"/>`).join('')}
 <path d="M130 180 L420 130 L700 190 L1000 120 L1050 600 L990 900 L880 1190 L560 1130 L300 1010 L160 780 L190 480Z" fill="${o.land||'#cdb98b'}" ${sw(12)}/>
 <path d="M150 250 L300 215 L330 330 L290 430 L190 420Z" fill="${o.land||'#cdb98b'}" ${sw(12)}/>`}
const ENT=MAR,CEN=RED;
function tokenMap(t,d,cfg){const p=t/d,G=tokenGeo();let g=mapBase(t,cfg);
 if(cfg.pre)g+=cfg.pre(p,t,G);
 Object.entries(cfg.tokens).forEach(([k,v])=>{const [x,y,l]=G[k]||[v.x,v.y,v.l];const pop=v.at?ease((p-v.at)/.08):1;if(pop<=0)return;g+=token(x,y,v.l||l,v.c,pop*(v.s||1),v.shake?v.shake(p):0)});
 if(cfg.post)g+=cfg.post(p,t,G);return `<g transform="${cam(p,1,1.06,0,0,0,-10)}">${g}${dust(t,6)}</g>`}
const nrm=(p,a,b)=>clamp((p-a)/(b-a));
const SC={};
SC.capEyes=(t,d)=>eyesScene(t,d)+`<g>${PG('-20,-20 1100,-20 1100,330 760,430 540,380 300,440 -20,330',INK,0)}${PG('-20,330 300,440 540,380 760,430 1100,330 1100,400 700,520 300,520 -20,420',MAR,0)}</g>`;

SC.sarajevo=(t,d)=>{const p=t/d,fl=p>.55&&p<.68,shake=fl?shk(t,16):'';
 const carX=lerp(-250,620,ease(p*1.05));
 const birds=p>.58?[...Array(10)].map((_,i)=>{const q=(p-.58)*5,x=700+rnd(i)*300+q*(rnd(i+3)-.5)*400,y=1000-q*(300+rnd(i+1)*300);return `<path d="M${x-26} ${y} q26 -26 52 0 q-26 -10 -52 0" fill="${PAPER}" ${sw(5)}/>`}).join(''):'';
 return `<g transform="${cam(p,1,1.08,0,-20,0,0)} ${shake}">${bands([CEU,'#b9cfd6',PAPER],0,950)}${[0,1,2].map(i=>building(60+i*380-(p*40),300,520+i*60,1000,i%2?'#a98f68':'#b99b72',t,i)).join('')}${R(-20,1000,1120,900,'#b9a37a',0)}${PG('-20,1030 1100,1030 1100,1090 -20,1120',INK,0,.2)}
  ${crowd(1170,11,t,{col:'#3a2a1e',s:.9,seed:3})}
  <g transform="translate(${carX} 1260)">${R(-250,-130,500,120,INK,12)}${R(-120,-250,170,120,PAPER,10)}${C(-150,10,64,INK,12)}${C(150,10,64,INK,12)}${C(-150,10,26,GREY,0)}${C(150,10,26,GREY,0)}${R(-60,-170,40,40,SKIN_D,0)}${C(-60,-190,30,SKIN,8)}${C(20,-190,30,SKIN,8)}${R(-84,-250,50,70,MAR,0)}</g>
  ${crowd(1400,12,t,{col:INK,s:1.2,seed:8})}
  ${fl?`<g transform="translate(700 1180)"><polygon points="0,-130 30,-40 120,-60 50,10 110,90 20,50 -10,140 -40,50 -120,80 -60,0 -110,-70 -30,-40" fill="${YEL}" ${sw(8)}/></g>`+R(0,0,1080,1920,PAPER,0).replace('/>',' opacity=".35"/>'):''}${birds}</g>`};

SC.powder=(t,d)=>{const p=t/d,sp=lerp(1080,60,ease(nrm(p,.1,.82)));const names=['ÁUS','SÉR','RÚS','ALE','FRA','ING'];
 const barrels=names.map((n,i)=>{const x=170+i*150,hit=sp<x;return `<g transform="translate(${x} ${1030-(i%2)*30}) scale(${1+(hit?Math.sin(t*30+i)*.03:0)})">${R(-62,-170,124,180,TERRA,12)}${R(-62,-120,124,14,INK,0)}${R(-62,-50,124,14,INK,0)}${TX(0,-62,n,38,PAPER)}${hit?`<polygon points="0,-300 36,-210 -36,-210" fill="${YEL}" ${sw(7)} opacity=".95" transform="translate(0 ${Math.sin(t*20+i)*10})"/>`:''}</g>`}).join('');
 const boom=p>.86?`${R(0,0,1080,1920,YEL,0).replace('/>',` opacity="${Math.max(0,.7-(p-.86)*4)}"/>`)}`:'';
 return `<g transform="${cam(p,1,1.12,0,-30,0,-20)} ${p>.86?shk(t,18):''}">${bands([INK,NIGHT,DRED],0,1150)}${R(-20,1150,1120,800,'#3b2a20',0)}${PG('-20,1150 1100,1150 1100,1200 -20,1240',INK,0,.5)}
  <path d="M1100 1160 Q700 1180 ${sp} 1160" fill="none" stroke="${PAPER}" stroke-width="9" stroke-dasharray="14 10"/>${barrels}<g transform="translate(${sp} 1160)">${C(0,0,26+Math.sin(t*40)*6,YEL)}${C(0,0,12,PAPER)}${[...Array(8)].map((_,i)=>`<path d="M0 0 l${Math.cos(i)*70} ${Math.sin(i)*70}" stroke="${YEL}" stroke-width="6"/>`).join('')}</g>${embers(t,16)}${boom}</g>`};

SC.dominoes=(t,d)=>{const p=t/d,names=['ÁUS','SÉR','RÚS','ALE','FRA','BÉL','ING'];
 return `<g transform="${cam(p,1.05,1,0,0,-10,10)}">${R(-20,-20,1120,2000,'#2b3a4e',0)}${R(-20,1140,1120,800,PAPER,0)}${PG('-20,1140 1100,1140 1100,1200 -20,1230',TERRA,0,.4)}
  ${names.map((n,i)=>{const x=60+i*148,a=ease((p*1.25-.12-i*.1)/.16)*84;return `<g transform="translate(${x+104} 1140) rotate(${a})"><g transform="translate(-104 0)">${R(0,-360,104,360,PAPER,13)}${R(0,-360,104,60,i<3?RED:MAR,13)}${C(52,-215,14,INK)}${C(52,-165,14,INK)}${C(52,-115,14,INK)}<g transform="translate(52 -70) rotate(-90)">${TX(0,12,n,32,INK)}</g></g></g>`}).join('')}
  ${t>.6?`<g transform="translate(540 380)">${TX(0,0,'1914',150,YEL,'middle',`stroke="${INK}" stroke-width="12" paint-order="stroke"`)}</g>`:''}${dust(t,10)}</g>`};

SC.mapA=(t,d)=>tokenMap(t,d,{tokens:{au:{c:CEN},sr:{c:ENT},ru:{c:ENT,at:.45},de:{c:CEN,at:.0},fr:{c:ENT,at:.0}},
 post:(p,t,G)=>arrow([G.au[0],G.au[1]+70],[G.sr[0]-10,G.sr[1]-90],[G.au[0]+160,G.au[1]+160],nrm(p,.1,.4),RED)+arrow([G.ru[0],G.ru[1]+80],[G.au[0]+70,G.au[1]-90],[G.ru[0]+30,G.au[1]-120],nrm(p,.55,.9),CEU)+(p>.38&&p<.5?`<g transform="translate(${G.sr[0]} ${G.sr[1]})" opacity="${1-nrm(p,.38,.5)}">${C(0,0,70+nrm(p,.38,.5)*120,YEL)}</g>`:'')});
SC.mapB=(t,d)=>tokenMap(t,d,{tokens:{au:{c:CEN},sr:{c:ENT},ru:{c:ENT},de:{c:CEN},fr:{c:ENT},be:{c:'#8b8b52'}},
 post:(p,t,G)=>arrow([G.de[0]+40,G.de[1]-80],[G.au[0]+20,G.au[1]-100],[G.de[0]+160,G.au[1]-210],nrm(p,.05,.3),RED)+arrow([G.de[0]-90,G.de[1]+10],[G.be[0]+40,G.be[1]+30],[G.de[0]-60,G.be[1]-60],nrm(p,.35,.62),RED)+arrow([G.be[0]-40,G.be[1]+80],[G.fr[0]+50,G.fr[1]-70],[G.be[0]-100,G.fr[1]-110],nrm(p,.62,.9),RED)});
SC.mapC=(t,d)=>tokenMap(t,d,{tokens:{au:{c:CEN},sr:{c:ENT},ru:{c:ENT},de:{c:CEN},fr:{c:ENT},be:{c:ENT},uk:{c:ENT,at:.05}},
 pre:(p,t,G)=>'',post:(p,t,G)=>arrow([G.uk[0]+60,G.uk[1]+70],[G.be[0]-40,G.be[1]-60],[G.uk[0]+180,G.uk[1]+90],nrm(p,.1,.4),CEU)+(p>.55?Object.values(G).slice(0,7).map((v,i)=>{const q=nrm(p,.55+i*.04,.7+i*.04);return q>0&&q<1?`<g transform="translate(${v[0]} ${v[1]})" opacity="${1-q}">${C(0,0,80+q*100,YEL,0)}</g>`:''}).join(''):'')});

SC.train=(t,d)=>{const p=t/d,x=lerp(-40,420,ease(p)),sm=[...Array(6)].map((_,i)=>{const q=(t*.9+i*.3)%1.8;return C(300-q*190+x*.2,420-q*220,40+q*60,PAPER,0).replace('/>',` opacity="${.7-q*.35}"/>`)}).join('');
 return `<g transform="${cam(p,1,1.1,20,-20,0,0)}">${bands([CEU,'#b9cfd6',PAPER],0,1150)}${building(-120-p*60,360,600,1150,'#a98f68',t,1)}${building(700-p*80,420,760,1150,'#b99b72',t,2)}${R(-20,1150,1120,800,'#8a7a5a',0)}${R(-20,1150,1120,36,INK,0)}
  ${sm}<g transform="translate(${x} 1060)">${R(-80,-320,980,340,TERRA,13)}${R(-80,-340,980,34,INK,0)}${[0,1,2].map(i=>`<g transform="translate(${i*320} 0)">${R(0,-260,240,170,CEU,11)}${C(120,-170,48,SKIN,9)}<path d="M78 -190 Q120 -250 162 -190Z" fill="${SOL.fr.h}" ${sw(7)}/><path d="M${40} -100 L${-20+Math.sin(t*9+i)*28} -250" ${sw(20)} fill="none"/>${C(-24+Math.sin(t*9+i)*28,-262,22,RED,0)}</g>`).join('')}${[0,1,2,3].map(i=>C(40+i*270,40,52,INK,12)).join('')}</g>
  ${crowd(1560,9,t,{col:INK,s:1.2,seed:2,arms:true})}${R(-20,1150,1120,18,INK,0)}</g>`};

function crossField(t,p,o={}){let g='';for(let r=7;r>=0;r--){const y=520+r*r*17,s=.3+r*.18,n=Math.ceil(1500/(150*s))+2;for(let i=0;i<n;i++){const x=(i*150*s+(r%2)*75*s)-80;g+=`<g transform="translate(${x} ${y}) scale(${s})">${R(-12,-130,24,170,PAPER,9)}${R(-60,-94,120,24,PAPER,9)}</g>`}}return g}
SC.crosses=(t,d)=>{const p=t/d;return `<g transform="${cam(p,1,1.12,0,0,0,-20)}">${bands([DRED,RED,OCRE,'#e8b768'],0,620)}${C(540,560,160,YEL).replace('/>',' opacity=".9"/>')}${R(-20,620,1120,1400,'#3d4a2e',0)}${PG('-20,620 1100,620 1100,700 -20,720',INK,0,.3)}${crossField(t,p)}${[...Array(26)].map((_,i)=>`<g transform="translate(${rnd(i)*1080} ${760+rnd(i+5)*700})">${C(0,0,9,RED,0)}${R(-2,0,4,40,'#2d3a22',0)}</g>`).join('')}${dust(t,8)}</g>`};

SC.mapD=(t,d)=>tokenMap(t,d,{tokens:{de:{c:CEN},fr:{c:ENT},be:{c:ENT},uk:{c:ENT}},
 post:(p,t,G)=>arrow([G.de[0]-80,G.de[1]+20],[G.fr[0]+100,G.fr[1]-110],[G.de[0]-60,G.fr[1]-130],nrm(p,.05,.4),RED)+(p>.42?`<g transform="translate(${G.fr[0]+110} ${G.fr[1]-110})">${C(0,0,50+Math.sin(t*20)*8,YEL,10)}${TX(0,-86,'MARNE',54,PAPER,'middle',`stroke="${INK}" stroke-width="9" paint-order="stroke"`)}</g>`:'')+arrow([G.fr[0]+100,G.fr[1]-110],[G.de[0]-30,G.de[1]+40],[G.fr[0]+260,G.fr[1]-60],nrm(p,.5,.9),CEU)});

SC.dig=(t,d)=>{const p=t/d;
 return `<g transform="${cam(p,1,1.1,20,-20,0,0)}">${bands([RED,OCRE,'#e8b768',CEU],0,760).replace(/<rect/g,'<rect opacity=".95"')}${R(-20,760,1120,1200,'#5a4630',0)}${PG('-20,760 1100,760 1100,820 -20,850',INK,0,.3)}
  ${R(-20,1230,1120,330,INK,0)}${R(-20,1560,1120,400,'#5a4630',0)}${PG('-20,1230 1100,1230 1100,1260 -20,1280',TERRA,0)}${R(-20,1230,1120,12,GREY,0).replace('/>',' opacity=".4"/>')}
  ${[0,1,2].map(i=>{const x=240+i*300,a=Math.sin(t*7+i)*34;return `<g transform="translate(${x} 1240)"><path d="M0 0 L-4 160" ${sw(26)}/>${C(0,-60,0,INK)}${man(0,40,1.15,t+i,{coat:SOL.uk.c,helmet:true,walk:0,spd:1}).replace('</g>','</g>')}<g transform="rotate(${-40+a} 40 -120)"><rect x="30" y="-120" width="12" height="190" fill="${TERRA}" ${sw(7)}/>${PG('10,70 62,70 36,130',GREY,8)}</g></g>`}).join('')}
  ${[...Array(18)].map((_,i)=>{const q=((t*1.4+i*.17)%1),x=180+(i%3)*300+(rnd(i)-.5)*100,y=1180-Math.sin(q*Math.PI)*220;return C(x+q*80,y,10+rnd(i+2)*8,TERRA,0)}).join('')}${dust(t,10,OCRE)}</g>`};

SC.trenchLine=(t,d)=>{const p=t/d,pr=ease(nrm(p,.08,.82)),pts=[];const N=44;for(let i=0;i<=N*pr;i++){const u=i/N;pts.push([lerp(190,860,u)+Math.sin(u*30)*34,lerp(220,1100,u)+Math.cos(u*22)*20])}
 const l=pts[pts.length-1];return `<g transform="${cam(p,1,1.06,0,0,0,-10)}">${mapBase(t,{sea:MAR,land:'#cdb98b'})}${pts.length>1?`<polyline points="${pts.map(q=>q.join(',')).join(' ')}" fill="none" stroke="${INK}" stroke-width="30" stroke-linejoin="round"/><polyline points="${pts.map(q=>q.join(',')).join(' ')}" fill="none" stroke="${TERRA}" stroke-width="16" stroke-linejoin="round"/>`:''}${C(l[0],l[1],24,YEL,8)}
  ${TX(200,170,'MAR DO NORTE',44,PAPER,'middle',`stroke="${INK}" stroke-width="8" paint-order="stroke"`)}${pr>.95?TX(880,1220,'SUÍÇA',52,PAPER,'middle',`stroke="${INK}" stroke-width="8" paint-order="stroke"`):''}${dust(t,6)}</g>`};

SC.trenchLife=(t,d)=>{const p=t/d,hit=(t%2.2)<.18,rat=((t*220)%1500)-200;
 return `<g transform="${cam(p,1,1.08,0,0,0,0)} ${hit?shk(t,10):''}">${R(-20,-20,1120,2000,'#2a2118',0)}${[...Array(12)].map((_,i)=>R(-20+i*100,0,90,1500,i%2?'#3b2d1f':'#33271b',6)).join('')}${R(-20,1150,1120,800,'#4a3a26',0)}${PG('-20,1150 1100,1150 1100,1220 -20,1260',INK,0,.5)}
  ${R(-20,0,1120,180,'#6b5a3e',10)}${[...Array(8)].map((_,i)=>`<ellipse cx="${60+i*150}" cy="90" rx="78" ry="56" fill="#8a7a55" ${sw(9)}/>`).join('')}
  ${[0,1,2].map(i=>{const x=250+i*310;return `<g transform="translate(${x} 1090)"><path d="M-110 120 Q-120 -80 0 -110 Q120 -80 110 120Z" fill="${i%2?SOL.uk.c:'#5a6050'}" ${sw(12)}/>${C(0,-170,56,SKIN,11)}<path d="M-68 -176 Q0 -270 68 -176Z" fill="${SOL.uk.h}" ${sw(10)}/>${i===1?`<path d="M-30 -160 Q0 -140 30 -160" ${sw(7)} fill="none"/>`:''}</g>`}).join('')}
  <g transform="translate(540 780)"><rect x="-8" y="0" width="16" height="70" fill="${PAPER}" ${sw(7)}/>${PG('0,-70 -26,0 26,0',YEL,0).replace('/>',` opacity="${.7+Math.sin(t*17)*.2}"/>`)}${C(0,-10,200,YEL,0).replace('/>',' opacity=".1"/>')}</g>
  <g transform="translate(${rat} 1480)"><ellipse cx="0" cy="0" rx="70" ry="34" fill="${GREY}" ${sw(9)}/><circle cx="62" cy="-8" r="26" fill="${GREY}" ${sw(8)}/><path d="M-70 0 Q-150 20 -190 -20" ${sw(8)} fill="none"/></g>
  ${[...Array(36)].map((_,i)=>{const x=(rnd(i)*1080+t*20)%1080,y=((rnd(i+7)*1920+t*900)%1920);return `<path d="M${x} ${y} l-6 40" stroke="${CEU}" stroke-width="4" opacity=".5"/>`}).join('')}${hit?R(0,0,1080,1920,YEL,0).replace('/>',' opacity=".2"/>'):''}${hit?`<g>${[...Array(10)].map((_,i)=>C(rnd(i)*1080,200+((t%2.2)*900)+rnd(i+3)*60,10,TERRA,0)).join('')}</g>`:''}</g>`};

function noMansLand(t,p,o={}){return `${bands([NIGHT,NIGHT2,'#3d4f6a'],0,900)}${R(-20,900,1120,1100,'#5c5444',0)}${PG('-20,900 1100,900 1100,960 -20,1000',INK,0,.35)}${[...Array(5)].map((_,i)=>{const x=100+i*230;return `<path d="M${x} 1000 L${x} 930 M${x-60} 960 L${x+60} 980" ${sw(8)} fill="none"/>`}).join('')}${PG('-20,1180 400,1130 800,1180 1100,1130 1100,1250 -20,1250',INK,0,.5)}`}
SC.truce=(t,d)=>{const p=t/d,ball=Math.abs(Math.sin(t*5))*160;
 return `<g transform="${cam(p,1,1.12,0,0,0,-10)}">${noMansLand(t,p)}${C(540,1000,260,YEL,0).replace('/>',' opacity=".07"/>')}
  <g transform="translate(150 960)">${PG('0,-250 -90,-80 90,-80',MAR,10)}${PG('0,-170 -130,40 130,40',MAR,10)}${R(-14,40,28,90,TERRA,8)}${[[0,-260],[-60,-90],[60,-90],[-90,20],[90,20]].map(([x,y],i)=>`<g transform="translate(${x} ${y})">${R(-4,-4,8,26,PAPER,0)}${C(0,-14,10+Math.sin(t*16+i)*3,YEL,0)}</g>`).join('')}</g>
  ${sol(400,1500,1.3,t,{k:'de',walk:0,dir:1})}${sol(700,1500,1.3,t,{k:'uk',walk:0,dir:-1})}
  <path d="M470 1280 L560 1300" ${sw(30)}/>${C(540,1300,22,SKIN,8)}
  <g transform="translate(540 ${1580-ball})">${C(0,0,38,PAPER,10)}${PG('0,-18 18,-4 10,16 -10,16 -18,-4',INK,0)}</g>
  ${snow(t,40,200)}</g>`};
SC.truceEnd=(t,d)=>{const p=t/d,boom=(t%1.6)<.2;
 return `<g transform="${cam(p,1.1,1,0,0,0,0)} ${boom?shk(t,12):''}">${bands([INK,DRED,RED],0,900)}${R(-20,900,1120,1100,'#3d3426',0)}${PG('-20,900 1100,900 1100,960 -20,1000',INK,0,.5)}${[...Array(5)].map((_,i)=>{const x=100+i*230;return `<path d="M${x} 1000 L${x} 930 M${x-60} 960 L${x+60} 980" ${sw(8)} fill="none"/>`}).join('')}
  ${[0,1,2].map(i=>{const q=((t*.7+i*.33)%1);return `<g transform="translate(${220+i*300} ${900-q*600})"><path d="M0 0 L0 60" stroke="${PAPER}" stroke-width="9"/>${C(0,-6,24+q*30,YEL,0).replace('/>',` opacity="${1-q}"/>`)}</g>`}).join('')}
  <g transform="translate(540 1560)">${C(0,0,38,PAPER,10)}${PG('0,-18 18,-4 10,16 -10,16 -18,-4',INK,0)}</g>${boom?`<g transform="translate(${300+rnd(Math.floor(t))*500} 1100)">${C(0,0,140,YEL,0)}${C(0,0,80,PAPER,0)}</g>`:''}${embers(t,22,OCRE)}</g>`};

SC.gallipoli=(t,d)=>{const p=t/d;
 return `<g transform="${cam(p,1,1.1,20,-20,0,0)}">${bands([CEU,'#b9cfd6',PAPER],0,700)}${PG('-20,700 -20,260 220,200 360,360 520,330 640,700',OCRE,12)}${PG('640,700 760,420 1100,380 1100,700',TERRA,12)}
  ${wave(t,700,MAR,12,1.2)}${wave(t,820,'#2a6064',14,1.5,1)}${wave(t,980,'#245a5e',16,1.8,2)}
  ${ship(300,900,.8,GREY,t)}${ship(780,1060,.65,GREY,t)}
  ${[0,1,2,3].map(i=>{const x=((i*300+t*50)%1300)-100;return `<g transform="translate(${x} ${1130+Math.sin(t*3+i)*8})">${PG('-70,0 70,0 50,40 -50,40',TERRA,9)}${[0,1,2].map(j=>C(-34+j*34,-24,16,SOL.uk.h,7)).join('')}</g>`}).join('')}
  ${[0,1,2,3].map(i=>{const q=((t*1.5+i*.25)%1);return `<g transform="translate(${100+i*150+rnd(i)*80} ${300+rnd(i+4)*300})" opacity="${1-q}">${C(0,0,30+q*110,i%2?YEL:RED,0)}</g>`}).join('')}${embers(t,10)}</g>`};

SC.machinegun=(t,d)=>{const p=t/d,stop=p>.45,fl=Math.floor(t*14)%2;
 return `<g transform="${cam(p,1,1.08,0,0,0,0)} ${stop?shk(t,4):''}">${bands([GREY,'#97a3a4','#aab4b2'],0,780)}${R(-20,780,1120,1200,'#6a6a44',0)}${PG('-20,780 1100,780 1100,840 -20,880',INK,0,.3)}
  ${[0,1,2,3].map(i=>{const row=i%2,base=1060+row*150,x0=((t*120+i*210)%700)-120,x=stop?Math.min(x0,380+i*50):x0;return stop&&x>=380+i*50-5?sol(380+i*50,base+90,1,t,{k:'uk',prone:true}):sol(x,base,.95,t,{k:'uk',walk:1.2,spd:10})}).join('')}
  ${[0,1,2].map(i=>{const x=-80+((t*140+i*400)%800);return stop?'':sol(x,1520,1.05,t+i,{k:'uk',walk:1.2,spd:10})}).join('')}
  <g transform="translate(930 1220)">${R(-60,-70,160,60,INK,10)}${R(-250,-52,200,22,INK,9)}${PG('-60,-10 100,-10 40,100 -40,100',INK,0)}${C(-40,100,0,INK)}${fl?`<polygon points="-250,-41 -400,-90 -330,-41 -400,10" fill="${YEL}" ${sw(7)}/>`:''}</g>
  ${[...Array(5)].map((_,i)=>`<path d="M690 1180 L${60+((t*900+i*180)%600)} ${1180+i*7}" stroke="${YEL}" stroke-width="5" opacity=".8"/>`).join('')}${fl?R(0,0,1080,1920,YEL,0).replace('/>',' opacity=".07"/>'):''}${embers(t,10,OCRE)}</g>`};

SC.gas=(t,d)=>{const p=t/d,br=1+Math.sin(t*5)*.025;
 return `<g transform="${cam(p,1,1.12,0,0,0,-20)}">${R(-20,-20,1120,2000,'#5b6a2d',0)}${bands(['#6b7a35','#7d8c3f','#98a54c'],0,1920).replace(/<rect/g,'<rect opacity=".6"')}
  ${[...Array(10)].map((_,i)=>`<g transform="translate(${((rnd(i)*1500+t*90*(1+rnd(i+2)))%1500)-200} ${200+rnd(i+6)*1300})" opacity=".55">${C(0,0,130+rnd(i)*80,'#c9d36a',0)}${C(90,40,100,'#b8c45a',0)}</g>`).join('')}
  <g transform="translate(540 760) scale(${br})"><path d="M-80 380 Q-300 360 -310 -40 Q-300 -330 0 -380 Q300 -330 310 -40 Q300 360 80 380Z" fill="#6f7570" ${sw(15)}/>
   <path d="M-250 -260 Q0 -380 250 -260" fill="none" ${sw(14)}/>${[-1,1].map(s=>`<g transform="translate(${s*130} -60)">${C(0,0,112,INK,14)}${C(0,0,84,'#9ac8c4',0)}${C(-24,-26,24,PAPER,0).replace('/>',' opacity=".8"/>')}</g>`).join('')}
   ${R(-60,80,120,170,'#59605c',11)}${[0,1,2,3].map(i=>R(-46,100+i*34,92,10,INK,0)).join('')}
   <path d="M0 250 Q0 480 -60 560 Q-130 640 -60 760" fill="none" stroke="${INK}" stroke-width="34" stroke-linecap="round"/><path d="M0 250 Q0 480 -60 560 Q-130 640 -60 760" fill="none" stroke="#59605c" stroke-width="18" stroke-linecap="round"/><rect x="-110" y="740" width="100" height="110" fill="#59605c" ${sw(11)}/></g>
  ${[0,1,2,3,4].map(i=>sol(120+i*210,1760,.75,t,{k:'uk',walk:0})).join('')}${dust(t,16,'#d8e07a')}</g>`};

SC.planes=(t,d)=>{const p=t/d;
 return `<g transform="${cam(p,1,1.06,0,0,0,0)}">${bands([CEU,'#a9c6d2','#c9dbe0','#e6e1c7'],0,1920)}${[...Array(6)].map((_,i)=>cloud(((i*340-t*(60+i*25))%1500+1500)%1500-200,200+i*200,1.3+rnd(i),PAPER,.9)).join('')}
  ${biplane(lerp(1250,-250,ease(p*1.1)),760+Math.sin(t*3)*30,2.1,-8+Math.sin(t*3)*5,t,RED)}${biplane(lerp(-300,1350,ease(p*.95)),1060+Math.sin(t*2.4)*40,1.8,6,t,MAR).replace('scale(1.8)','scale(-1.8 1.8)')}
  ${[...Array(10)].map((_,i)=>{const x=lerp(200,900,((t*1.2+i*.1)%1));return C(x,760+Math.sin(i)*20+(x-200)*.1,6,YEL,0)}).join('')}
  ${[...Array(8)].map((_,i)=>C(900-i*70-((t*200)%70),800+i*8,40+i*8,GREY,0).replace('/>',` opacity="${.5-i*.05}"/>`)).join('')}</g>`};

SC.women=(t,d)=>{const p=t/d;
 return `<g transform="${cam(p,1,1.1,20,-20,0,0)}">${R(-20,-20,1120,2000,'#3a2c24',0)}${[0,1,2].map(i=>R(60+i*340,100,260,520,CEU,12).replace(CEU,'#e3b86b')).join('')}${[0,1,2].map(i=>R(60+i*340,360,260,10,INK,0)).join('')}
  ${R(-20,1120,1120,800,'#4a3a2e',0)}${R(-20,1120,1120,50,GREY,10)}${[...Array(10)].map((_,i)=>{const x=((i*180+t*160)%1400)-150;return `<g transform="translate(${x} 1080)">${R(-34,-120,68,120,OCRE,10)}${PG('-34,-120 34,-120 0,-170',OCRE,10)}${R(-34,-80,68,10,INK,0)}</g>`}).join('')}
  ${[0,1,2].map(i=>{const x=240+i*300,a=Math.sin(t*7+i)*26;return `<g transform="translate(${x} 1400)"><path d="M-90 320 Q-100 -60 0 -90 Q100 -60 90 320Z" fill="${i%2?MAR:DRED}" ${sw(12)}/><ellipse cx="0" cy="-160" rx="56" ry="64" fill="${SKIN}" ${sw(11)}/><path d="M-60 -170 Q0 -270 60 -170 Q40 -150 0 -154 Q-40 -150 -60 -170Z" fill="${i%2?RED:PAPER}" ${sw(10)}/><path d="M-40 -40 L${-110} ${-130+a}" ${sw(26)} fill="none"/><path d="M40 -40 L${110} ${-130-a}" ${sw(26)} fill="none"/></g>`}).join('')}
  ${[0,1,2].map(i=>`<g transform="translate(${160+i*380+Math.sin(t*3+i)*6} ${230+i%2*30}) rotate(${t*60+i*40})">${C(0,0,70,GREY,11)}${[0,1,2,3,4,5].map(k=>`<rect x="-9" y="-92" width="18" height="30" fill="${GREY}" ${sw(7)} transform="rotate(${k*60})"/>`).join('')}${C(0,0,22,INK,0)}</g>`).join('')}${dust(t,10,OCRE)}</g>`};

function counterScene(t,d,o){const p=t/d,n=ease(nrm(p,.08,.78))*o.n;
 return `${o.bg(t,p)}${R(70,150,940,330,INK,0).replace('/>',' opacity=".72"/>')}${TX(540,330,num(n),170,YEL,'middle',`stroke="${INK}" stroke-width="12" paint-order="stroke"`)}${TX(540,430,o.label,56,PAPER)}`}
SC.verdun=(t,d)=>counterScene(t,d,{n:300000,label:'MORTOS EM 10 MESES',bg:(t,p)=>`<g transform="${cam(p,1,1.1,0,0,0,-20)} ${(t%1.3)<.15?shk(t,10):''}">${bands([INK,DRED,RED,OCRE],0,980)}${PG('-20,980 -20,760 300,700 560,820 900,640 1100,760 1100,980',INK,12)}${R(300,640,380,240,'#4a4a52',12)}${R(380,560,60,90,'#4a4a52',10)}${R(530,560,60,90,'#4a4a52',10)}${R(-20,980,1120,1000,'#4a3a2a',0)}${[...Array(7)].map((_,i)=>`<ellipse cx="${100+i*160}" cy="${1100+(i%3)*160}" rx="110" ry="36" fill="#2a2018" ${sw(9)}/>`).join('')}${[0,1,2,3].map(i=>{const q=((t*1.2+i*.27)%1);return `<g transform="translate(${180+i*230} ${900+(i%2)*200})" opacity="${1-q}">${C(0,0,50+q*130,i%2?YEL:RED,0)}${C(0,0,26+q*60,PAPER,0)}</g>`}).join('')}${embers(t,18,OCRE)}</g>`});
SC.somme=(t,d)=>counterScene(t,d,{n:57000,label:'BAIXAS NO 1º DIA',bg:(t,p)=>`<g transform="${cam(p,1,1.08,0,0,0,0)}">${bands([GREY,'#97a3a4','#aab4b2'],0,980)}${R(-20,980,1120,1000,'#5f5a3a',0)}${PG('-20,980 1100,980 1100,1040 -20,1090',INK,0,.3)}${R(-20,1300,1120,260,INK,0)}${[0,1,2,3].map(i=>{const x=120+i*270,climb=Math.min(1,((t*.6+i*.12)%1.1));return `<g transform="translate(${x} 1300)">${R(-4,-200,10,200,TERRA,0)}${R(40,-200,10,200,TERRA,0)}${[0,1,2,3].map(k=>R(-4,-k*50,54,8,TERRA,0)).join('')}${sol(20,-climb*220+80,.85,t+i,{k:'uk',walk:.3,spd:12})}</g>`}).join('')}${[0,1,2].map(i=>sol(((t*130+i*380)%1300)-100,1650+i%2*60,.9,t+i,{k:'uk',walk:1.2,spd:10})).join('')}${[0,1,2].map(i=>{const q=((t*1.1+i*.31)%1);return `<g transform="translate(${200+i*330} ${1000+q*100})" opacity="${1-q}">${C(0,0,40+q*100,YEL,0)}</g>`}).join('')}${embers(t,14,OCRE)}</g>`});

SC.tank=(t,d)=>{const p=t/d,x=lerp(-60,70,p);
 return `<g transform="${cam(p,1,1.08,0,0,0,0)} ${shk(t,5)}">${bands(['#8a8a6a','#a3a07a','#c3bd96'],0,800)}${R(-20,800,1120,1200,'#4a3a26',0)}${PG('-20,800 1100,800 1100,860 -20,900',INK,0,.3)}${[...Array(6)].map((_,i)=>`<path d="M${i*200-60} 1380 L${i*200+30} 1300 M${i*200-100} 1320 L${i*200+80} 1350" ${sw(8)} fill="none"/>`).join('')}
  <g transform="translate(${540+x} 1130)">${PG('-420,170 420,170 360,-10 220,-110 -220,-110 -380,40',TERRA,15)}${R(-170,-230,340,130,'#59605c',14)}${R(160,-196,360,36,INK,10)}${PG('-420,170 -260,-40 340,-40 480,170',GREY,0).replace('/>',' opacity="0"/>')}
   ${PG('-440,230 -330,90 340,90 450,230 340,280 -330,280',INK,12)}${[...Array(11)].map((_,i)=>R(-400+i*74+((t*220)%74),246,40,22,TERRA,6)).join('')}${[-300,-100,100,300].map(xx=>C(xx,185,48,GREY,10)).join('')}${R(-60,-300,120,70,INK,9)}${C(-90,-120,0,INK)}</g>
  ${[...Array(10)].map((_,i)=>{const q=((t*1.5+i*.13)%1);return C(150+rnd(i)*150-q*60,1380-q*180,20+q*30,TERRA,0).replace('/>',` opacity="${1-q}"/>`)}).join('')}${[0,1,2].map(i=>sol(160+i*100,1500,.6,t,{k:'de',prone:true})).join('')}${embers(t,10,OCRE)}</g>`};

function seaBase(t,p,sky,y=860){return `${bands(sky,0,y)}${C(840,520,120,YEL,0).replace('/>',' opacity=".85"/>')}${wave(t,y,MAR,12,1.2)}${wave(t,y+160,'#2a6064',16,1.5,1)}${wave(t,y+340,'#245a5e',18,1.8,2)}${wave(t,y+520,'#1e4d51',20,2.1,3)}`}
SC.sub=(t,d)=>{const p=t/d,hit=p>.62,q=nrm(p,.62,1);
 return `<g transform="${cam(p,1,1.1,0,0,0,0)} ${hit&&q<.5?shk(t,9):''}">${seaBase(t,p,[DRED,RED,OCRE,'#e8b768'])}${ship(330,1000,1.0,INK,t)}
  <g transform="translate(${lerp(1200,880,ease(nrm(p,.05,.3)))} 1010)">${R(-14,-120,28,120,INK,0)}${R(-14,-120,70,22,INK,0)}${C(46,-109,10,RED,0)}${PG('-120,0 120,0 90,36 -90,36',INK,0).replace('/>',' opacity=".4"/>')}</g>
  ${p>.3?`<path d="M${lerp(880,420,nrm(p,.3,.62))} 1060 L880 1060" stroke="${PAPER}" stroke-width="10" stroke-dasharray="20 14" opacity=".8"/>`:''}
  ${hit?`<g transform="translate(400 ${1020-q*160})" opacity="${1-q*.7}">${PG('-60,200 60,200 90,-120 0,-260 -90,-120',PAPER,10)}${C(0,-260,70+q*80,PAPER,0)}</g>${R(0,0,1080,1920,PAPER,0).replace('/>',` opacity="${Math.max(0,.5-q*2)}"/>`)}`:''}${snow(t,0,0)}</g>`};
SC.convoy=(t,d)=>{const p=t/d;
 return `<g transform="${cam(p,1,1.08,-30,30,0,0)}">${seaBase(t,p,[CEU,'#b9cfd6','#e6e1c7'],900)}${ship(760-p*30,1000,.7,'#3a4a5c',t,[RED,PAPER])}${ship(330,1130,1.0,'#3a4a5c',t,[RED,PAPER])}
  ${[...Array(6)].map((_,i)=>`<g transform="translate(${130+i*60+Math.sin(t*5+i)*4} 960)">${C(0,0,22,SKIN,7)}<path d="M-26 -8 Q0 -48 26 -8Z" fill="${SOL.us.h}" ${sw(6)}/></g>`).join('')}
  <g transform="translate(540 330)">${R(-200,-90,400,170,INK,0).replace('/>',' opacity=".7"/>')}${TX(0,34,'EUA',140,YEL,'middle',`stroke="${INK}" stroke-width="12" paint-order="stroke"`)}</g></g>`};
SC.brazil=(t,d)=>{const p=t/d;
 return `<g transform="${cam(p,1,1.08,-30,30,0,0)}">${seaBase(t,p,['#7fc2a0','#a9d8b8','#e6e1c7'],900)}${ship(520,1060,1.25,'#2a4a3a',t,['#2d9a3f',YEL])}
  <g transform="translate(620 840)">${R(-70,-70,140,140,PAPER,12)}${R(-14,-50,28,100,RED,0)}${R(-50,-14,100,28,RED,0)}</g>
  <g transform="translate(540 340)">${R(-250,-90,500,170,INK,0).replace('/>',' opacity=".7"/>')}${TX(0,34,'BRASIL',140,YEL,'middle',`stroke="${INK}" stroke-width="12" paint-order="stroke"`)}</g></g>`};

SC.telegram=(t,d)=>{const p=t/d,lines=['A ALEMANHA PROPÕE','ALIANÇA AO MÉXICO','CONTRA OS EUA'],total=ease(nrm(p,.05,.7))*lines.join('').length;let rem=total;
 const txt=lines.map((l,i)=>{const n=Math.max(0,Math.min(l.length,rem));rem-=l.length;return TX(-300,-60+i*100,l.slice(0,Math.floor(n)),64,INK,'start').replace('font-family="Poppins,Arial Black,sans-serif"','font-family="Courier New,monospace"')}).join('');
 const st=nrm(p,.78,.86);
 return `<g transform="${cam(p,1,1.1,0,0,10,-20)} ${st>0&&st<1?shk(t,10*(1-st)):''}">${R(-20,-20,1120,2000,'#2a1d14',0)}${C(540,700,520,YEL,0).replace('/>',' opacity=".08"/>')}
  <g transform="translate(540 820) rotate(-3)">${R(-380,-440,760,860,'#e4d4a0',14)}${R(-380,-440,760,100,'#cdb97a',14)}${TX(0,-368,'TELEGRAMA',64,INK)}${R(-330,-300,660,8,INK,0)}${txt}${[...Array(4)].map((_,i)=>R(-300,190+i*44,400+(i%2)*120,10,INK,0).replace('/>',' opacity=".3"/>')).join('')}
   <g transform="translate(100 250) rotate(-12) scale(${st<=0?0:st<1?2.4-1.4*ease(st):1})">${R(-230,-70,460,140,'none',0).replace('fill="none"',`fill="none" stroke="${RED}" stroke-width="14"`)}${TX(0,34,'SECRETO',96,RED)}</g></g>${dust(t,12)}</g>`};

SC.russia=(t,d)=>{const p=t/d,crown=ease(nrm(p,.15,.6));
 return `<g transform="${cam(p,1,1.1,0,0,0,-20)}">${bands([GREY,'#97a3a4','#c9d0d0'],0,1150)}${[0,1,2].map(i=>`<g transform="translate(${160+i*340} 760)">${R(-80,0,160,400,PAPER,12)}<path d="M-100 0 Q-100 -150 0 -230 Q100 -150 100 0Z" fill="${i%2?MAR:RED}" ${sw(12)}/>${R(-8,-300,16,80,YEL,6)}</g>`).join('')}${R(-20,1150,1120,800,PAPER,0)}${PG('-20,1150 1100,1150 1100,1200 -20,1230',CEU,0,.5)}
  <g transform="translate(540 ${lerp(300,1000,crown*crown)}) rotate(${crown*160})">${R(-90,0,180,50,YEL,11)}${[-70,-35,0,35,70].map(x=>PG(`${x-18},0 ${x},-60 ${x+18},0`,YEL,9)).join('')}${C(0,-70,12,RED,0)}</g>
  ${crowd(1450,14,t,{col:INK,s:1.15,seed:4,arms:true})}${[0,1,2,3,4].map(i=>`<g transform="translate(${100+i*210+Math.sin(t*3+i)*10} 1230)">${R(-6,-230,12,300,INK,0)}<path d="M6 -230 Q${70+Math.sin(t*4+i)*14} -250 130 -210 L130 -120 Q70 -150 6 -130Z" fill="${RED}" ${sw(9)}/></g>`).join('')}${snow(t,50,280,'#fff')}</g>`};

SC.mapE=(t,d)=>tokenMap(t,d,{tokens:{de:{c:CEN},fr:{c:ENT},be:{c:ENT},uk:{c:ENT}},
 post:(p,t,G)=>arrow([G.de[0]-90,G.de[1]+10],[G.fr[0]+70,G.fr[1]-80],[G.de[0]-100,G.fr[1]-130],nrm(p,.1,.55),RED)+(p>.5?`<g transform="translate(${G.fr[0]+120} ${G.fr[1]-110})" opacity="${nrm(p,.5,.6)}"><path d="M0 -150 L0 150" stroke="${INK}" stroke-width="40"/><path d="M0 -150 L0 150" stroke="${YEL}" stroke-width="18" stroke-dasharray="30 20"/></g>`:'')+(p>.58?`<g transform="translate(${G.fr[0]+120} ${G.fr[1]-110})">${[...Array(8)].map((_,i)=>`<path d="M0 0 l${Math.cos(i*.8)*(70+nrm(p,.58,.8)*60)} ${Math.sin(i*.8)*(70+nrm(p,.58,.8)*60)}" stroke="${YEL}" stroke-width="9"/>`).join('')}</g>`:'')});

SC.hunger=(t,d)=>{const p=t/d;
 return `<g transform="${cam(p,1,1.08,20,-20,0,0)}">${R(-20,-20,1120,2000,NIGHT2,0)}${R(120,260,840,880,'#7a5a3a',14)}${R(120,260,840,150,DRED,14)}${TX(540,370,'PÃO',120,PAPER)}${R(260,500,560,640,'#3a2a1c',12)}${R(300,540,220,300,'#c9b98b',9)}${R(560,540,220,300,'#c9b98b',9)}${R(280,900,520,170,INK,0)}${TX(540,1030,'ACABOU',100,YEL)}
  ${R(-20,1160,1120,800,PAPER,0)}${PG('-20,1160 1100,1160 1100,1210 -20,1240',CEU,0,.5)}
  ${[0,1,2,3,4,5].map(i=>man(((i*190+90)),1500+(i%2)*60,.78+(i%2)*.1,t+i,{coat:i%2?GREY:TERRA,hat:i%3==0?INK:null,walk:.1,spd:3,hunch:-10})).join('')}${snow(t,50,260,'#fff')}</g>`};

SC.mapF=(t,d)=>tokenMap(t,d,{tokens:{de:{c:CEN,shake:p=>p>.5?.4:0},fr:{c:ENT},be:{c:ENT},uk:{c:ENT},us:{c:ENT}},
 post:(p,t,G)=>arrow([G.fr[0]+70,G.fr[1]-70],[G.de[0]-100,G.de[1]+30],[G.fr[0]+60,G.de[1]+10],nrm(p,.05,.5),CEU)+arrow([G.uk[0]+60,G.uk[1]+80],[G.de[0]-80,G.de[1]-50],[G.uk[0]+200,G.de[1]-120],nrm(p,.15,.6),CEU)+arrow([G.us[0]+40,G.us[1]-80],[G.fr[0]-30,G.fr[1]+80],[G.us[0]+40,G.fr[1]+160],nrm(p,.05,.4),CEU)+(p>.72?`<g transform="translate(${G.de[0]} ${G.de[1]-170}) rotate(${Math.sin(t*6)*8})">${R(-5,-30,10,220,INK,0)}<path d="M5 -30 Q70 -50 130 -20 L130 70 Q70 40 5 60Z" fill="${PAPER}" ${sw(9)}/></g>`:'')});

SC.flu=(t,d)=>{const p=t/d;
 return `<g transform="${cam(p,1,1.1,-30,30,0,0)}">${R(-20,-20,1120,2000,'#2e4a50',0)}${R(-20,1150,1120,800,'#c9d3d0',0)}${[0,1,2].map(i=>R(60+i*340,160,260,420,CEU,12).replace(CEU,'#9ec3cc')).join('')}${R(440,640,200,200,PAPER,12)}${R(520,660,40,160,RED,0)}${R(460,720,200,40,RED,0)}
  ${[0,1,2,3].map(i=>{const x=60+i*270,y=1000+(i%2)*40;return `<g transform="translate(${x} ${y})">${R(0,0,240,70,GREY,11)}${R(0,-20,40,90,GREY,0)}${R(240,-60,20,130,GREY,11)}${R(30,-40,180,50,PAPER,11)}${C(60,-52,34,SKIN,9)}${PG('90,-40 220,-40 220,10 90,10',i%2?CEU:'#c9d3d0',8)}${R(210,70,12,90,GREY,0)}${R(30,70,12,90,GREY,0)}</g>`}).join('')}
  ${[0,1].map(i=>{const x=((t*70+i*600)%1400)-150;return `<g transform="translate(${x} 1480)"><path d="M-90 300 Q-100 -60 0 -90 Q100 -60 90 300Z" fill="${PAPER}" ${sw(12)}/><ellipse cx="0" cy="-160" rx="56" ry="64" fill="${SKIN}" ${sw(11)}/>${R(-50,-150,100,60,PAPER,8)}<path d="M-60 -190 Q0 -280 60 -190Z" fill="${PAPER}" ${sw(10)}/>${R(-16,-60,32,12,RED,0)}</g>`}).join('')}${dust(t,18,PAPER)}</g>`};

SC.clock=(t,d)=>{const p=t/d,mm=lerp(-300,0,ease(nrm(p,.0,.6))),shakeB=p>.62?Math.sin(t*50)*(1-nrm(p,.62,1))*8:0;
 const min=(mm/60)*360,hr=(11-1+(mm+60)/60*0)*30;
 return `<g transform="${cam(p,1.1,1,0,0,0,0)} translate(${shakeB} 0)">${bands([NIGHT,'#3d4f6a','#e0a070','#f0c080'],0,1920)}${C(540,760,420,PAPER,18)}${C(540,760,380,'#f4ead0',8)}${[...Array(12)].map((_,i)=>{const a=i*30*Math.PI/180;return `<g transform="translate(${540+Math.sin(a)*310} ${760-Math.cos(a)*310})">${TX(0,26,i===0?12:i,76,INK)}</g>`}).join('')}
  <g transform="translate(540 760) rotate(${330+((mm+300)/300)*0+(-30)})">${R(-14,-210,28,230,INK,0)}</g><g transform="translate(540 760) rotate(${min})">${R(-10,-320,20,340,INK,0)}</g>${C(540,760,26,RED,8)}
  ${TX(540,1240,'11 NOV 1918',64,PAPER,'middle',`stroke="${INK}" stroke-width="9" paint-order="stroke"`)}
  ${p>.62?[0,1,2].map(i=>`<circle cx="540" cy="760" r="${440+i*50+nrm(p,.62,1)*60}" fill="none" stroke="${YEL}" stroke-width="8" opacity="${.6-i*.15}"/>`).join(''):''}${dust(t,10)}</g>`};

SC.deaths=(t,d)=>counterScene(t,d,{n:9700000,label:'SOLDADOS MORTOS',bg:(t,p)=>`<g transform="${cam(p,1,1.12,0,0,0,-20)}">${bands([GREY,'#97a3a4','#aab4b2','#c9d0d0'],0,620)}${R(-20,620,1120,1400,'#3d4a2e',0)}${PG('-20,620 1100,620 1100,700 -20,720',INK,0,.3)}${crossField(t,p)}${snow(t,24,160,'#fff')}</g>`});

SC.empires=(t,d)=>{const p=t/d,names=[['ALEMÃO',DRED],['AUSTRÍACO',OCRE],['RUSSO',MAR],['OTOMANO',RED]];
 return `<g transform="${cam(p,1,1.06,0,0,0,-10)}">${R(-20,-20,1120,2000,NIGHT,0)}${R(-20,1120,1120,800,'#3a2a20',0)}${R(60,1060,960,60,TERRA,12)}
  ${names.map(([n,c],i)=>{const f=ease(nrm(p,.18+i*.19,.34+i*.19)),x=160+i*250;return `<g transform="translate(${x+Math.sin(f*8)*8*(1-f)} ${1000+f*620}) rotate(${f*(i%2?40:-40)}) scale(1.7)" opacity="${1-Math.max(0,f-.8)*4}">${R(-90,-70,180,70,c,12)}${[-70,-35,0,35,70].map(xx=>PG(`${xx-20},-70 ${xx},-150 ${xx+20},-70`,c,10)).join('')}${C(0,-36,12,YEL,0)}</g><g transform="translate(${x} 1190)">${TX(0,0,n,38,PAPER)}</g>`}).join('')}${dust(t,12)}</g>`};

SC.mapG=(t,d)=>tokenMap(t,d,{tokens:{de:{c:'#9a8f70',s:.6},au:{c:'#9a8f70',s:.6},ru:{c:'#9a8f70',s:.6},pl:{x:800,y:560,l:'POLÔNIA',c:MAR,at:.12},cz:{x:600,y:700,l:'TCHECOSL.',c:'#8b5a9a',at:.32},yu:{x:810,y:1040,l:'IUGOSLÁVIA',c:'#c47a2a',at:.52}}});

SC.versailles=(t,d)=>{const p=t/d,stT=(p-.52)/.08,stS=stT<0?0:stT<1?2.6-1.6*ease(stT):1;
 return `<g transform="${cam(p,1,1.1,0,0,0,-20)} ${stT>0&&stT<1.4?shk(t,8*(1-stT/1.4)):''}">${R(-20,-20,1120,2000,'#2a2230',0)}${[0,1,2,3].map(i=>R(40+i*270,100,150,820,PAPER,12).replace(PAPER,'#cbbf9f')).join('')}${R(-20,980,1120,1000,'#4a2c1c',0)}${PG('-20,980 1100,980 1100,1040 -20,1080',INK,0,.4)}
  <g transform="translate(540 1110) rotate(-2)">${R(-390,-440,780,880,PAPER,14)}${TX(0,-340,'TRATADO DE',66,INK)}${TX(0,-266,'VERSALHES',78,INK)}${[0,1,2,3].map(i=>R(-300,-190+i*54,600-(i%2)*90,14,INK,0).replace('/>',' opacity=".7"/>')).join('')}${TX(0,300,'28 JUN 1919',56,TERRA)}
   <g transform="translate(150 190) rotate(-10) scale(${stS})" opacity="${stT<0?0:1}">${C(0,0,120,RED,13)}${C(0,0,90,'none').replace('fill="none"',`fill="none" stroke="${PAPER}" stroke-width="8"`)}</g></g>
  ${[0,1,2,3].map(i=>`<g transform="translate(${80+i*70} ${1560-i*14})">${C(0,0,50,OCRE,11)}${C(0,0,28,YEL,0)}${TX(0,12,'$',34,INK)}</g>`).join('')}${[0,1,2].map(i=>`<g transform="translate(${830+i*60} ${1590-i*16})">${C(0,0,46,OCRE,11)}${C(0,0,24,YEL,0)}</g>`).join('')}${dust(t,10)}</g>`};

SC.dove=(t,d)=>{const p=t/d,land=ease(nrm(p,.1,.7)),fx=lerp(1200,540,land),fy=lerp(260,820,land)+Math.sin(t*9)*(1-land)*30,wing=Math.sin(t*16)*(1-land*.9)*60;
 return `<g transform="${cam(p,1.05,1,0,0,0,0)}">${bands([CEU,'#b9cfd6','#f0d9a0','#f6e2a8'],0,1100)}${C(540,950,230,YEL,0).replace('/>',' opacity=".85"/>')}${R(-20,1100,1120,900,'#4d6636',0)}${PG('-20,1100 1100,1100 1100,1160 -20,1200',INK,0,.3)}${crossField(t,p).replace(/<g transform="translate\(([\d.\-]+) ([\d.\-]+)\) scale\(([\d.]+)\)">/g,(m,x,y,s)=>`<g transform="translate(${x} ${+y+380}) scale(${s})">`)}
  <g transform="translate(540 1280)">${R(-12,-30,24,420,PAPER,10)}${R(-120,60,240,24,PAPER,10)}<g transform="translate(0 -10)"><path d="M-130 20 Q-130 -150 0 -170 Q130 -150 130 20Z" fill="${SOL.fr.h}" ${sw(12)}/>${R(-150,10,300,22,SOL.fr.h,10)}</g></g>
  <g transform="translate(${fx} ${fy}) scale(1.5)"><path d="M-30 0 L-110 -20 L-100 30Z" fill="${PAPER}" ${sw(9)}/><ellipse cx="0" cy="0" rx="60" ry="34" fill="${PAPER}" ${sw(10)}/><circle cx="56" cy="-24" r="26" fill="${PAPER}" ${sw(9)}/><polygon points="78,-26 104,-20 78,-12" fill="${OCRE}" ${sw(6)}/><path d="M-10 -8 Q20 ${-80-wing} 70 ${-70-wing*.4} Q40 -20 0 0Z" fill="${PAPER}" ${sw(9)}/><path d="M92 -10 Q130 30 160 10 M120 20 l14 -26 M142 14 l16 -22" stroke="#4d8a3a" stroke-width="9" fill="none" stroke-linecap="round"/></g>${dust(t,8)}</g>`};

SC.calendar=(t,d)=>{const p=t/d,yr=1919+Math.floor(ease(nrm(p,.1,.82))*20),flip=(ease(nrm(p,.1,.82))*20)%1;
 return `<g transform="${cam(p,1,1.08,0,0,0,-10)}">${bands([INK,DRED,RED],0,1250)}${[...Array(9)].map((_,i)=>{const x=((i*160+t*40)%1300)-100;return `<g transform="translate(${x} ${1010-p*0})">${R(-30,-60,60,60,'#0e0a08',0)}${PG('-30,-60 -50,-90 -10,-90',INK,0)}</g>`}).join('')}
  ${[0,1,2].map(i=>biplane(((t*160+i*480)%1500)-200,320+i*120,1.1,-4,t,INK)).join('')}${R(-20,1000,1120,900,INK,0)}
  <g transform="translate(540 620)">${R(-330,-300,660,620,PAPER,16)}${R(-330,-300,660,130,RED,16)}${TX(0,-190,'ANO',70,PAPER)}<g transform="translate(0 ${flip<.15?flip*400:0})" opacity="${flip<.15?1-flip*4:1}">${TX(0,170,String(yr),210,INK)}</g>${[...Array(8)].map((_,i)=>C(-250+i*72,-300,12,GREY,5)).join('')}</g>
  ${p>.9?R(0,0,1080,1920,INK,0).replace('/>',` opacity="${nrm(p,.9,1)*.5}"/>`):''}${embers(t,12,RED)}</g>`};

SC.poppies=(t,d)=>{const p=t/d;
 return `<g transform="${cam(p,1.25,1,0,0,-60,0,540,1100)}">${bands([CEU,'#b9cfd6','#f0d9a0','#f6e2a8'],0,1000)}${C(540,900,200,YEL,0).replace('/>',' opacity=".9"/>')}${R(-20,1000,1120,1000,'#4d6636',0)}${PG('-20,1000 1100,1000 1100,1060 -20,1100',INK,0,.3)}
  ${[...Array(70)].map((_,i)=>{const row=i%5,x=(rnd(i)*1200-60),y=1080+row*120+rnd(i+3)*60,s=.7+row*.22,sway=Math.sin(t*2+i)*8*s;return `<g transform="translate(${x} ${y}) scale(${s})"><path d="M0 0 Q${sway} -80 ${sway*1.5} -150" stroke="#2d4a22" stroke-width="10" fill="none"/><g transform="translate(${sway*1.5} -160)">${C(0,0,34,RED,8)}${C(0,0,10,INK,0)}</g></g>`}).join('')}
  <g transform="translate(540 1330) scale(1.5)"><path d="M-130 20 Q-130 -150 0 -170 Q130 -150 130 20Z" fill="${SOL.fr.h}" ${sw(12)}/>${R(-150,10,300,22,SOL.fr.h,10)}</g>${dust(t,16)}</g>`};
