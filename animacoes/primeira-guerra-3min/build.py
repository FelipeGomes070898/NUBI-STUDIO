"""Gera timeline.js (legendas sincronizadas) e narracao-mix.wav (voz + tambor + drone)."""
import json,wave,re,sys,os
import numpy as np
SEG=sys.argv[1]; OUT=sys.argv[2]
segs=json.load(open('roteiro.json')); SR=44100
def load(p):
    w=wave.open(p);a=np.frombuffer(w.readframes(w.getnframes()),dtype='<i2').astype(float)/32768;r=w.getframerate()
    return np.interp(np.arange(0,len(a),r/SR),np.arange(len(a)),a)
LEAD,GAP,HOLD=0.4,0.25,1.8
shots=[];t=LEAD;voices=[]
for s in segs:
    a=load(f"{SEG}/s{s['id']:02d}.wav");a=a/np.max(np.abs(a))*0.9
    # corta silêncio final longo
    idx=np.where(np.abs(a)>0.02)[0];a=a[:idx[-1]+int(0.12*SR)]
    sd=len(a)/SR;d=sd+GAP+(HOLD if s['id']==len(segs) else 0)
    # legendas de 2–4 palavras, tempo proporcional às letras
    words=s['t'].split();chunks=[];cur=[]
    for i,wd in enumerate(words):
        cur.append(wd)
        end=bool(re.search(r'[.,:;!?]$',wd))
        if (len(cur)>=3 and end) or len(cur)>=4 or (end and len(cur)>=2) or i==len(words)-1:
            chunks.append(' '.join(cur));cur=[]
    # funde um chunk de 1 palavra com o anterior
    ch2=[]
    for c in chunks:
        if ch2 and len(c.split())==1 and len(ch2[-1].split())<4: ch2[-1]+=' '+c
        else: ch2.append(c)
    tot=sum(len(c) for c in ch2);acc=0;cl=[]
    for c in ch2:
        a0=0.05+acc/tot*sd;acc+=len(c);a1=0.05+acc/tot*sd;cl.append({'a':round(a0,3),'b':round(a1,3) if c is not ch2[-1] else round(d,3),'txt':c})
    shots.append({'id':s['id'],'sc':s['sc'],'s':round(t,3),'e':round(t+d,3),'chunks':cl});voices.append((t+0.05,a));t+=d
total=round(t,3)
open('timeline.js','w').write('const TL='+json.dumps({'fps':12,'total':total,'shots':shots},ensure_ascii=False)+';')
n=int((total+0.5)*SR);mix=np.zeros(n)
for st,a in voices:
    i=int(st*SR);mix[i:i+len(a)]+=a[:max(0,n-i)]
# tambor em cada corte (+ impactos extras)
def drum(at,g):
    L=int(.5*SR);tt=np.arange(L)/SR;f=42+(150-42)*np.exp(-tt/.06);ph=2*np.pi*np.cumsum(f)/SR
    k=np.sin(ph)*np.minimum(tt/.012,1)*np.exp(-tt/.12)*g
    i=int(at*SR);k=k[:max(0,n-i)];mix[i:i+len(k)]+=k
for sh in shots: drum(sh['s'],0.42)
for sc,fr in [('sarajevo',.55),('powder',.86),('versailles',.52),('sub',.62),('telegram',.8),('clock',.62),('mapA',.2),('dominoes',.3),('tank',.3)]:
    s=[x for x in shots if x['sc']==sc][0];drum(s['s']+(s['e']-s['s'])*fr,0.7)
# drone grave sob a narração
tt=np.arange(n)/SR;dr=(np.sin(2*np.pi*55*tt)+.6*np.sin(2*np.pi*82.4*tt+1)+.3*np.sin(2*np.pi*110.5*tt))*(0.5+0.5*np.sin(2*np.pi*tt/9))*0.05
dr*=np.minimum(tt/2,1)*np.clip((total+0.3-tt)/2.5,0,1);mix+=dr
mix=np.clip(mix,-1,1)
w=wave.open(OUT,'wb');w.setnchannels(1);w.setsampwidth(2);w.setframerate(SR);w.writeframes((mix*32767).astype('<i2').tobytes());w.close()
print('total',total,'segundos');[print(s['id'],s['s'],s['e']) for s in shots]
