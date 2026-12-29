import json,glob,random,collections as C,statistics as st
D='/pantheon/scratch/sosia/brand/panel/';DIM=['idea','distinct','small','craft','feel','own'];J=[]
for f in glob.glob(D+'r*.json'):
    j=json.load(open(f));k=json.load(open(f"{D}k{j['i']}.json"));J.append(dict(i=j['i'],n=j['n'],m=j['m'],c=(j['i']-1)//5,s={k[l]:v for l,v in j['logos'].items() if l in k},t=[k[x] for x in j['top3']],w=k[j['worst']],why=j['why'],fix=j['fix'],pos={v:list(k).index(l) for l,v in k.items()}))
J.sort(key=lambda x:x['i']);N=list(J[0]['s']);avg=lambda js,n:st.mean(st.mean(j['s'][n][d] for d in DIM) for j in js)
bor=lambda js,n:sum({0:3,1:2,2:1}[j['t'].index(n)] for j in js if n in j['t'])
R=[dict(n=n,mean=avg(J,n),pts=bor(J,n),first=sum(j['t'][0]==n for j in J),top=sum(n in j['t'] for j in J),worst=sum(j['w']==n for j in J),d={d:st.mean(j['s'][n][d] for j in J) for d in DIM},m={m:avg([j for j in J if j['m']==m],n) for m in sorted({j['m'] for j in J})},c=[avg([j for j in J if j['c']==c],n) for c in range(6)],sees=[j['s'][n]['sees'] for j in J]) for n in N]
random.seed(1);w=C.Counter();wb=C.Counter()
for _ in range(2000):
    b=[random.choice(J) for _ in J];w[max(N,key=lambda n:avg(b,n))]+=1;wb[max(N,key=lambda n:bor(b,n))]+=1
if __name__=='__main__':
    print(len(J),'judges')
    for r in sorted(R,key=lambda r:-r['mean']): print(f"{r['n']:7}{r['mean']:.2f} pts{r['pts']:3} 1st{r['first']:3} top3{r['top']:3} worst{r['worst']:3} |",' '.join(f'{d}{v:.1f}' for d,v in r['d'].items()),'|',' '.join(f"{m.split('/')[0][:3]}{v:.1f}" for m,v in r['m'].items()),'|',' '.join(f'{v:.1f}' for v in r['c']))
    print('resampled winner score',w.most_common(4),'points',wb.most_common(4))
    print('first place by position on sheet',sorted(C.Counter(j['pos'][j['t'][0]] for j in J).items()))
    for n in [r['n'] for r in sorted(R,key=lambda r:-r['mean'])]: print(n,C.Counter(s.lower() for s in next(r for r in R if r['n']==n)['sees']).most_common(30))
    for j in J: print(j['i'],j['n'],j['m'][:6],j['t'],'worst',j['w'],'|',j['why'],'| FIX',j['fix'])
