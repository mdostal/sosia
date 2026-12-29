// Draws the Sosia logo films. render(t) is a pure function of time (seconds).
// The shapes are traced from the chosen logo and are never altered: every last frame is the logo itself.
window.SosiaFilm=function(svg,S,{film='A',dark=false,aspect=1}={}){
const C=dark?{you:'#f2b632',twin:'#20696c',src:'#FF93AC',paper:'#111917'}:{you:'#F6BB35',twin:'#0D5257',src:'#A0123C',paper:'#F2F5F4'};
const NS='http://www.w3.org/2000/svg';
svg.setAttribute('viewBox','-90 -100 1180 1180');svg.innerHTML='';
const el=(n,a={},p=svg)=>{const e=document.createElementNS(NS,n);for(const k in a)e.setAttribute(k,a[k]);p.appendChild(e);return e};
const id=film+(dark?'d':'l')+(window.__sosiaFilms=(window.__sosiaFilms||0)+1);
const cl=(x,a=0,b=1)=>Math.min(b,Math.max(a,x)),seg=(t,a,b)=>cl((t-a)/(b-a)),mix=(a,b,k)=>a+(b-a)*k;
const io=x=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2,out=x=>1-Math.pow(1-x,3),sin=x=>.5-.5*Math.cos(Math.PI*x),smooth=x=>x*x*(3-2*x);
const flat=(d,n)=>{const p=document.createElementNS(NS,'path');p.setAttribute('d',d);const L=p.getTotalLength(),o=[];for(let i=0;i<n;i++){const q=p.getPointAtLength(L*i/n);o.push([q.x,q.y])}return o};
const D=(P,close=true)=>'M'+P.map(p=>p[0].toFixed(2)+' '+p[1].toFixed(2)).join('L')+(close?'Z':'');
const [NX,NY]=S.nose,BOT=S.bottom,
// aspect is width / height of the element: in a wide window people come from further away, in a tall one the stream does
TOP=530-590/Math.min(1,aspect)-40-40,FROM=590*Math.max(1,aspect)+50;
const dec0=flat(S.decanter,900);
// ---- the decanter outline runs along the two faces, from the bridge of the nose down
function profile(d,tipFn,low){const P=flat(d,1400);const n=P.length;let tip=0,b=0,bd=1e9;P.forEach((p,i)=>{if(tipFn(p,P[tip]))tip=i;const q=Math.hypot(p[0]-low[0],p[1]-low[1]);if(q<bd){bd=q;b=i}});
 const walk=s=>{const o=[];for(let i=tip;;i=(i+s+n)%n){o.push(P[i]);if(i===b)break}return o};const f=walk(1),g=walk(-1);const down=f.length<g.length?f:g,s=down===f?-1:1;
 const lip=[];let len=0;for(let i=tip;len<128;i=(i+s+n)%n){const j=(i+s+n)%n;len+=Math.hypot(P[j][0]-P[i][0],P[j][1]-P[i][1]);lip.unshift(P[j])}return lip.concat(down)}
const minx=Math.min(...dec0.map(p=>p[0])),maxx=Math.max(...dec0.map(p=>p[0]));
const L=profile(S.you,(p,q)=>p[0]>q[0],[minx,BOT]),R=profile(S.twin,(p,q)=>p[0]<q[0],[maxx,BOT]);
const RIM=Math.max(L[0][1],R[0][1]);for(const P of[L,R])while(P[1][1]<=RIM)P.shift();for(const P of[L,R]){const k=(RIM-P[0][1])/(P[1][1]-P[0][1]);P[0]=[mix(P[0][0],P[1][0],k),RIM]}
const body=L.concat([...R].reverse());
// ---- the decanter: how high the liquid stands for a given amount
const dec=body,rows=[];let vol=0;
for(let y=BOT;y>NY+4;y-=2){const xs=[];for(let i=0;i<dec.length;i++){const a=dec[i],b=dec[(i+1)%dec.length];if((a[1]>y)!==(b[1]>y))xs.push(a[0]+(y-a[1])/(b[1]-a[1])*(b[0]-a[0]))}
 const w=xs.length>1?Math.max(...xs)-Math.min(...xs):0;vol+=w*2;rows.push([vol,y])}
const levelFor=v=>{if(v<=0)return BOT+6;let p=[0,BOT];for(const r of rows){if(r[0]>=v)return mix(p[1],r[1],(v-p[0])/(r[0]-p[0]));p=r}return p[1]};
const FULL=rows.find(r=>r[1]<=718)[0];
// ---- the book opens like a fan from its lowest point; k=1 is the exact traced drawing
const HX=NX,HY=552,N=260,parts=['lowL','lowR','upL','upR'];
const polar=P=>P.map(([x,y])=>[Math.atan2(x-HX,HY-y),Math.hypot(x-HX,y-HY)]);
const resample=(P,n)=>{const l=[0];for(let i=1;i<P.length;i++)l.push(l[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]));const T=l.at(-1),o=[];let j=0;for(let i=0;i<n;i++){const s=T*i/n;while(l[j+1]<s)j++;const k=(s-l[j])/((l[j+1]-l[j])||1);o.push([mix(P[j][0],P[j+1][0],k),mix(P[j][1],P[j+1][1],k)])}return o};
// same three landmarks on both books (lowest point, top of the spine, outer top corner) so one can turn into the other
const lands=(d,part)=>{const P=flat(d,1600),left=part.endsWith('L'),up=part.startsWith('up');const best=f=>{let b=0;P.forEach((p,i)=>{if(f(p)>f(P[b]))b=i});return b};
 const a=up?best(p=>p[1]-Math.abs(p[0]-NX)):best(p=>p[1]),c=best(p=>(left?-p[0]:p[0])-p[1]*(up?1.5:1)),e=up?null:best(p=>-p[1]*.6-Math.abs(p[0]-NX)*1.6);
 let I=e===null?[a,c]:[a,e,c];const n=P.length,arc=(i,j,s)=>{const o=[];for(let q=i;;q=(q+s+n)%n){o.push(P[q]);if(q===j)break}return o};
 const dir=I.length===3?(((I[1]-a+n)%n)<((c-a+n)%n)?1:-1):((arc(a,c,1).reduce((m,p)=>m+p[1],0)/arc(a,c,1).length<arc(a,c,-1).reduce((m,p)=>m+p[1],0)/arc(a,c,-1).length)?1:-1);
 const o=[];I.forEach((i,k)=>o.push(...resample(arc(i,I[(k+1)%I.length],dir),N)));return o};
const book={},straight={};for(const p of parts){book[p]=lands(S['book_'+p],p);straight[p]=lands(S['straight_'+p],p)}
const pol={},polS={};for(const p of parts){pol[p]=polar(book[p]);polS[p]=polar(straight[p])}
const RM=Math.max(...pol.lowL.map(p=>p[1]));
function unfold(Q,t,up){ // t 0..1
 const grow=mix(sin(cl(t/.72)),out(cl(t/.72)),.35),base=cl((t-.06)/.94);
 return Q.map(([a,r])=>{const lag=.3*(r/RM)+(up?.1:0),k=cl((base-lag)/(1-.4));let o=io(k);
  const slim=mix(.17,1,o);return [HX+Math.sin(a*slim)*r*grow,HY-Math.cos(a*slim)*r*grow]})}
// ---- scene
const defs=el('defs');const clip=el('clipPath',{id:id+'c'},defs);el('path',{d:D(body)},clip);
const clipUp=el('clipPath',{id:id+'u'},defs),upRect=el('rect',{x:0,width:1000,y:NY-140,height:480},clipUp);
const clipRim=el('clipPath',{id:id+'r'},defs),rimRect=el('rect',{x:0,width:1000,y:RIM,height:500},clipRim);
const g=el('radialGradient',{id:id+'v',cx:'50%',cy:'50%',r:'72%'},defs);el('stop',{offset:'30%','stop-color':'#94a8a4'},g);el('stop',{offset:'100%','stop-color':'#4b5f5c'},g);
const FR={x:-1500,y:-1500,width:4000,height:4000};
const field=el('rect',{...FR,fill:film==='A'?C.twin:C.paper});
const light=el('circle',{cx:NX,cy:NY,r:0,fill:C.paper});
const room=el('rect',{...FR,fill:`url(#${id}v)`});
const line=el('path',{d:D(L,false),fill:'none',stroke:'#0a0e0d','stroke-width':26,'stroke-linejoin':'round','stroke-linecap':'butt'});
const line2=el('path',{d:D(R,false),fill:'none',stroke:'#0a0e0d','stroke-width':26,'stroke-linejoin':'round'});
const glass=el('path',{d:D(body),fill:film==='A'?C.paper:'#b3c2bf'});if(film==='A')glass.setAttribute('clip-path',`url(#${id}u)`);
for(const n of[line,line2])n.setAttribute('clip-path',`url(#${id}r)`);
const base=el('path',{stroke:'#0a0e0d','stroke-width':13,'stroke-linecap':'butt',fill:'none'});
const halo=el('path',{fill:C.paper,stroke:C.paper,'stroke-width':11});
const inG=el('g',{'clip-path':`url(#${id}c)`});const liq=el('path',{fill:C.src},inG);const drops=[0,1,2,3,4,5].map(()=>el('circle',{fill:C.src},inG));
const stream=el('path',{fill:C.src}),stem=el('path',{fill:C.src});
const pages={};for(const p of parts)pages[p]=el('path',{fill:C.src});
const youK=el('path',{d:S.you,fill:C.paper,stroke:C.paper,'stroke-linejoin':'round'}),twinK=el('path',{d:S.twin,fill:C.paper,stroke:C.paper,'stroke-linejoin':'round'});
const you=el('path',{d:S.you,fill:C.you}),twin=el('path',{d:S.twin,fill:C.twin});
const T=film==='A'?{see:[.15,1],pour:1,stop:3.1,step:[3.7,5.45],light:[5.3,6.5],bloom:[6.95,9.35],end:11.5}
                  :{see:[0,0],pour:.8,stop:2.9,bloom:[3.5,5.8],on:[6.1,6.75],step:[6.75,8.5],trim:[8.24,8.52],end:10.5};
const G=5200,fall=y=>Math.sqrt(2*(y-TOP)/G),hit=T.pour+fall(BOT),endHit=T.stop+fall(720);
const col=(y0,y1,w)=>{const a=[],b=[];for(let i=0;i<=40;i++){const y=mix(y0,y1,i/40),[x,h]=w(y,i/40);a.push([x-h,y]);b.unshift([x+h,y])}return D(a.concat(b))};
// a person walks in: two steps, a small rise with each, and a soft landing
function walk(node,keys,from,t){const p=seg(t,...T.step),dur=T.step[1]-T.step[0];let x,y=0,r=0;
 if(p>=1){const q=t-T.step[1];x=-Math.sign(from)*4*Math.exp(-q*6)*Math.sin(q*13);if(q>1.1)x=0}
 else{const s=p*2,i=Math.min(1,Math.floor(s)),f=s-i;const e=sin(f);x=from*(1-(i?mix(.56,1,e):mix(0,.56,e)));y=-Math.sin(Math.PI*f)*20;r=-Math.sign(from)*Math.sin(Math.PI*f)*1.7}
 const tr=`translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${r.toFixed(3)} ${from<0?270:730} 880)`;[node,...keys].forEach(n=>n.setAttribute('transform',tr))}
const show=(n,v)=>n.setAttribute('visibility',v?'visible':'hidden');
function render(t){
 const A=film==='A',done=t>=T.bloom[1];
 // liquid amount: in with the pour, out with the bloom
 const filled=smooth(seg(t,hit,endHit))*.35+seg(t,hit,endHit)*.65,b=seg(t,...T.bloom),drain=io(cl(b/.62));
 const V=FULL*filled*(1-drain),lev=levelFor(V),wob=3.2*seg(t,hit,hit+.3)*(t<endHit?1:Math.exp(-(t-endHit)*1.9))+2.2*Math.sin(Math.PI*cl(b/.62));
 const amp=wob*cl((BOT-lev)/14);const surf=[];for(let i=0;i<=80;i++){const x=240+i*6.5,d=Math.abs(x-NX);surf.push([x,lev+Math.sin(d*.075-t*11)*amp*Math.exp(-d/150)+Math.sin(x*.03+t*4.3)*amp*.45])}
 const wet=V>FULL*.004;show(liq,wet);if(wet)liq.setAttribute('d',D(surf.concat([[780,BOT+30],[230,BOT+30]])));
 drops.forEach((c,i)=>{const s=hit+.05+i*.33,q=t-s,vx=[-150,120,-80,170,-120,90][i],vy=[-330,-290,-360,-300,-280,-340][i],y=levelFor(FULL*(smooth(seg(s,hit,endHit))*.35+seg(s,hit,endHit)*.65))+vy*q+850*q*q;const on=q>0&&q<.75&&s<endHit-.25&&y<lev+8;show(c,on);if(on){c.setAttribute('cx',NX+vx*q);c.setAttribute('cy',y);c.setAttribute('r',[6,5,4.5,6,4,5][i])}});
 // the stream falls under gravity, so it thins on the way down
 const yF=Math.min(lev+3,TOP+.5*G*Math.max(0,t-T.pour)**2),yT=t<T.stop?TOP:TOP+.5*G*(t-T.stop)**2,on=t>T.pour&&yT<yF-2;show(stream,on);show(halo,on&&A&&yT<NY);
 if(on){const w=(y,i)=>{const n=mix(12.5,5.2,Math.pow((y-TOP)/(BOT-TOP),.55));const tail=t<T.stop?1:Math.sqrt(cl((y-yT)/60)),nose=Math.sqrt(cl((yF-y)/(yF>=lev?1:40)));const foot=yF>=lev?16*Math.exp(-(lev-y)/9):0;return [NX+Math.sin(y*.017-t*15)*1.1,(n+Math.sin(y*.05-t*24)*.5)*tail*nose+foot]};
  stream.setAttribute('d',col(yT,yF,w));if(yT<NY)halo.setAttribute('d',col(yT,Math.min(yF,NY-2),w))}
 // the liquid climbs out of the neck and becomes the book
 const rise=out(cl(b/.16)),leave=io(seg(b,.5,.74)),y0=mix(lev,HY-18,rise),y1=mix(Math.min(lev+4,BOT),HY-16,leave);const st=b>0&&leave<1;show(stem,st);
 if(st)stem.setAttribute('d',col(Math.min(y0,y1-1),y1,(y,i)=>{const f=leave>0?0:44*Math.exp(-(lev-y)/15)*(1-rise*.35);const tip=rise<1?Math.sqrt(cl((y-y0)/26)):1,tail=leave>0?Math.sqrt(cl((y1-y)/40)):1;return[NX+Math.sin(y*.04-t*9)*.9,(5.4*tip*tail+f*Math.sqrt(cl(b/.06)))]}));
 const bt=cl((b-.11)/.89),trim=A?1:sin(seg(t,...(T.trim||[0,1])));
 for(const p of parts){show(pages[p],bt>0);if(bt<=0)continue;
  let d;if(done&&trim>=1)d=S['book_'+p];else if(done&&trim<=0)d=S['straight_'+p];else if(done)d=D(straight[p].map((q,i)=>[mix(q[0],book[p][i][0],trim),mix(q[1],book[p][i][1],trim)]));else d=D(unfold((A?pol:polS)[p],bt,p.startsWith('up')));pages[p].setAttribute('d',d)}
 if(A){show(room,0);show(line,0);show(line2,0);show(base,0);show(youK,0);show(twinK,0);
  const s=out(seg(t,...T.see));const uy=BOT+4-(BOT-NY+130)*s;upRect.setAttribute('y',uy);upRect.setAttribute('height',Math.max(0,(wet?Math.min(lev+7,BOT+4):BOT+4)-uy));
  const l=seg(t,...T.light);field.setAttribute('fill',l<1?C.twin:C.paper);light.setAttribute('r',l<=0?0:1250*Math.pow(sin(l),1.35));walk(you,[],-FROM,t);show(you,t>=T.step[0]);
 }else{const l=sin(seg(t,...T.on));show(light,0);room.setAttribute('opacity',1-l);glass.setAttribute('fill',`rgb(${[[179,242],[194,245],[191,244]].map(([a,b])=>Math.round(mix(a,b,l)))})`);
  const landed=t>=T.step[0];for(const n of[you,twin,youK,twinK])show(n,landed);walk(you,[youK],-FROM,t);walk(twin,[twinK],FROM,t);
  const kw=34*(1-sin(seg(t,T.trim[1],T.trim[1]+.35)));youK.setAttribute('stroke-width',kw);twinK.setAttribute('stroke-width',kw);
  const gone=t>=T.step[1]-.07;rimRect.setAttribute('y',mix(RIM,NY+30,io(seg(t,T.step[1]-.42,T.step[1]-.14))));show(line,!gone);show(line2,!gone);
  const c=io(seg(t,T.step[1]-.55,T.step[1]-.07)),mL=mix(NX,minx-14,c),mR=mix(NX,maxx+14,c),y=BOT+6.5;show(base,c<1);base.setAttribute('d',c<=0?`M${minx-14} ${y}H${maxx+14}`:`M${minx-14} ${y}H${mL}M${mR} ${y}H${maxx+14}`)}
}
render(0);return{render,duration:T.end,marks:T}};
