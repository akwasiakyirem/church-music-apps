import json,random,sys,os,re,numpy as np
from PIL import Image,ImageDraw,ImageFont,ImageFilter
seed=int(sys.argv[1]); n=int(sys.argv[2]); out=sys.argv[3]; os.makedirs(out,exist_ok=True); R=random.Random(seed); D='../hy/hymn/data/'
tw=[];en=[]
def walk(o,L):
    if isinstance(o,str): L.extend(x.strip() for x in o.split('\n') if x.strip())
    elif isinstance(o,list): [walk(x,L) for x in o]
    elif isinstance(o,dict): [walk(x,L) for x in o.values()]
walk(json.load(open(D+'twi.json')),tw); walk(json.load(open(D+'nk_words.json')),tw); walk(json.load(open(D+'words.json')),en)
import subprocess
F=[]
for l in subprocess.run(['fc-list',':charset=25b 254 190 186','file','style','family'],capture_output=True,text=True).stdout.split('\n'):
    p=l.split(':')[0]
    if re.search('Liberation(Serif|Sans)-|FreeSerif|FreeSans|Carlito|DejaVuS(ans|erif)(-Bold)?\\.|Inter',p): F.append(p)
W=[8 if 'LiberationSerif' in f else 7 if 'LiberationSans' in f else 4 if 'Free' in f else 2 if 'Carlito' in f else 1 for f in F]
W=[w*(0.5 if re.search('Ital|Obl',f) else 0.8 if 'Bold' in f else 1) for f,w in zip(F,W)]
V='aeiouɛɔAEIOUƐƆ'
def syl(w):
    c=[i for i in range(1,len(w)-1) if w[i] not in V and w[i-1] in V and any(x in V for x in w[i:])]
    c=[i for i in c if R.random()<.8]; o=[];a=0
    for i in c: o.append(w[a:i]);a=i
    return o+[w[a:]]
for i in range(n):
    t=R.choice(tw if R.random()<.68 else en); t=re.sub('[“”]','"',t).replace('–','-').replace('—','-')
    if R.random()<.06: t=t.replace('n','ŋ')
    if R.random()<.05: t=t.upper()
    ws=t.split(); k=R.randint(3,9); a=R.randint(0,max(0,len(ws)-k)); ws=ws[a:a+k]
    if R.random()<.6: ws=[' - '.join(syl(w)) for w in ws]
    if R.random()<.15: ws[0]=f'{R.randint(1,6)}.'+(' ' if R.random()<.5 else '')+ws[0]
    t=re.sub(r'\s+',' ',' '.join(ws)).strip()
    t=''.join(c for c in t if c.isalnum() and c.isascii() or c in " -.,;:!?'’\"()ɛɔƐƆŋŊ")
    if len(t)<3: t='Yɛ wɔ dwom'
    em=R.choice([64,80,96]); f=ImageFont.truetype(R.choices(F,W)[0],em); x=em; im=Image.new('L',(int(f.getlength(t)*1.6)+em*4,em*2),255); d=ImageDraw.Draw(im)
    for w in re.split('( )',t):
        if w==' ': x+=em*R.uniform(.22,.55); continue
        d.text((x,em*.4),w,font=f,fill=0); x+=f.getlength(w)
    im=im.crop((int(em*.8),0,int(x+em*.2),em*2)); tgt=R.uniform(17,44); s=tgt/em
    if R.random()<.3: im=im.rotate(R.uniform(-.5,.5),fillcolor=255,resample=3)
    im=im.resize((max(20,int(im.width*s)),int(im.height*s)),R.choice([1,2,3]))
    r=R.random()
    if r<.35: im=im.filter(ImageFilter.GaussianBlur(R.uniform(.3,1.0)*tgt/28))
    a=np.asarray(im,float); rng=np.random.default_rng(seed*100000+i)
    if R.random()<.4: a=a+rng.normal(0,R.uniform(3,22),a.shape)
    if R.random()<.3: th=R.uniform(110,190); a=np.where(a+rng.normal(0,12,a.shape)<th,0,255)
    if R.random()<.12:   # a speck or a piece of a slur near the words
        for _ in range(R.randint(1,3)): y0=R.randint(0,a.shape[0]-3);x0=R.randint(0,a.shape[1]-4); a[y0:y0+R.randint(1,3),x0:x0+R.randint(1,4)]=0
    m=im.height; ink=np.where((a<128).any(1))[0]
    top,bot=(max(0,ink[0]-R.randint(1,5)),min(m,ink[-1]+R.randint(2,6))) if len(ink) else (0,m)
    a=np.clip(a[top:bot],0,255).astype('uint8'); im=Image.fromarray(a); b=f'{out}/{seed}_{i}'
    im.save(b+'.png',dpi=(300,300)); open(b+'.gt.txt','w').write(t+'\n'); w,h=im.size
    open(b+'.box','w').write(''.join(f'{c} 0 0 {w} {h} 0\n' for c in t)+f'\t 0 0 {w} {h} 0\n')
