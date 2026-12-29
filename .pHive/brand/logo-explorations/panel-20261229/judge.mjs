import fs from 'node:fs';const D='/pantheon/scratch/sosia/brand/panel/',key=process.env.K;
const P=[...fs.readFileSync(process.env.HOME+'/.claude/skills/ariadne-ui-overhaul/personas-30.md','utf8').matchAll(/^(\d+)\. \*\*(.+?)\*\* — (.+)$/gm)].map(m=>[+m[1],m[2],m[3]]);if(P.length!==30)throw new Error('personas '+P.length);
const M=['anthropic/claude-sonnet-5.6','openai/gpt-6.2-sol','google/gemini-4-hydrogen'],DIM=['idea','distinct','small','craft','feel','own'];
const ask=async(i,n,w,m)=>{const L=Object.keys(JSON.parse(fs.readFileSync(`${D}k${i}.json`)));
const t=`You are one judge on a panel. Judge only as this person: ${n}. How they usually look at software: ${w} Here you judge logos, not a screen: use this person's taste, needs and eyesight.

The product is Sosia, a desktop and phone app. It is your digital twin: it holds what you know, your notes, talks and papers, talks it over with you, and always shows which source it got something from. The name comes from a comedy character who meets his own double; its Greek root means safe and whole.

The picture has 17 logo candidates with letters ${L.join(' ')}. The order is random and means nothing. For each: large on top; below, from left to right: at 48 px, at 18 px shown enlarged (a browser tab), on a dark background, and in one colour.

Score every letter from 1 to 10, using the whole range; no more than three logos may get the same score in one column:
idea: how well it says what Sosia is, without a caption
distinct: you would not mix it up with another company's logo
small: still itself at 48 and 18 px
craft: balance, clean shapes, works on dark and in one colour
feel: warm and trustworthy, nothing unpleasant or misread
own: you would be glad to see it on your computer every day
Also: "sees" is what this person takes it for at first glance, at most 6 words, honest, also when it is wrong or awkward.

Then choose: top3 (best first), worst, and why the first beats the second. Answer with JSON only:
{"logos":{"A":{"sees":"","idea":0,"distinct":0,"small":0,"craft":0,"feel":0,"own":0}, ...all 17...},"top3":["","",""],"worst":"","why":"at most 40 words","fix":"the one change you would make to your first choice, at most 25 words"}`;
for(let a=0;a<3;a++){try{const r=await fetch('https://ai-gateway.vercel.sh/v1/chat/completions',{method:'POST',signal:AbortSignal.timeout(150000),headers:{'content-type':'application/json',authorization:`Bearer ${key}`},body:JSON.stringify({model:m,max_tokens:12000,messages:[{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,'+fs.readFileSync(`${D}s${i}.png`).toString('base64')}},{type:'text',text:t}]}]})});
const s=await r.text();if(!r.ok)throw new Error(r.status+' '+s.slice(0,200));const c=JSON.parse(s).choices[0].message.content,j=JSON.parse(c.slice(c.indexOf('{'),c.lastIndexOf('}')+1));
for(const l of L)for(const d of DIM)if(!(j.logos[l]?.[d]>=1&&j.logos[l][d]<=10))throw new Error('score '+l+d);if(j.top3.length!==3||![...j.top3,j.worst].every(x=>L.includes(x)))throw new Error('top3');
fs.writeFileSync(`${D}r${i}.json`,JSON.stringify({i,n,m,...j}));return `ok ${i} ${m}`}catch(e){if(a===2)return `error ${i} ${m} ${e.message}`}}};
const todo=P.filter(([i])=>!fs.existsSync(`${D}r${i}.json`));const out=await Promise.all(todo.map(([i,n,w])=>ask(i,n,w,M[i%3])));console.log(out.join('\n'));console.log('complete');
