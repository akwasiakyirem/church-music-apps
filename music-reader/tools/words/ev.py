import subprocess,glob,sys
from concurrent.futures import ThreadPoolExecutor
def ed(a,b):
    p=list(range(len(b)+1))
    for i,x in enumerate(a,1):
        q=[i]
        for j,y in enumerate(b,1): q.append(min(p[j]+1,q[-1]+1,p[j-1]+(x!=y)))
        p=q
    return p[-1]
L=[p[:-4] for p in sorted(glob.glob('ev/*.png'))][:120]
def go(b): return subprocess.run(['tesseract',b+'.png','-','--tessdata-dir','out','-l','twi','--psm','13'],capture_output=True,text=True,env={'OMP_THREAD_LIMIT':'1','PATH':'/usr/bin'}).stdout.strip(), open(b+'.gt.txt').read().strip()
R=list(ThreadPoolExecutor(3).map(go,L)); e=sum(ed(a,b) for a,b in R); n=sum(len(b) for a,b in R); print('CER %.2f%%'%(100*e/n), 'perfect',sum(a==b for a,b in R),len(R))
for a,b in [x for x in R if x[0]!=x[1]][:14]: print(' ',a,'|',b)
