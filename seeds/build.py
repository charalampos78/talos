# Builds the Talos starter utility apps into seeds/<slug>/. Ship with seeds/ship.mjs.
import os, json
HERE = os.path.dirname(os.path.abspath(__file__))
BASE = """:root{--bg:#f5f6fa;--card:#fff;--text:#151722;--dim:#686e84;--line:#e4e6ee;--soft:#eef0f6;--accent:%(accent)s;--ink:#fff;--r:18px;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#0c0e15;--card:#151823;--text:#eef0f7;--dim:#9298ad;--line:#252938;--soft:#1c2030}}
[hidden]{display:none!important}*{box-sizing:border-box}html{-webkit-text-size-adjust:100%%}
body{margin:0;font:16px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text);min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:28px 16px 20px}
.top{width:100%%;max-width:%(width)s;display:flex;align-items:center;gap:14px;margin-bottom:22px}
.logo{width:44px;height:44px;border-radius:14px;background:var(--accent);display:grid;place-items:center;font-size:24px;flex:none;box-shadow:0 6px 18px -6px var(--accent)}
h1{font-size:1.3rem;margin:0;line-height:1.2}.sub{color:var(--dim);font-size:.9rem;margin:2px 0 0}
main{width:100%%;max-width:%(width)s}
.card{background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:20px}
button{font:inherit;cursor:pointer;border:1px solid var(--line);background:var(--card);color:var(--text);border-radius:12px;padding:10px 16px;transition:transform .08s,background .15s}
button:active{transform:scale(.97)}button:hover{background:var(--soft)}
button.primary{background:var(--accent);color:var(--ink);border-color:transparent;font-weight:600}button.primary:hover{filter:brightness(1.08);background:var(--accent)}
input,select,textarea{font:inherit;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:11px 13px;width:100%%}
input:focus,select:focus,textarea:focus{border-color:var(--accent);outline:none}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
label{font-size:.82rem;color:var(--dim);display:block;margin:0 0 6px;font-weight:500}
.row{display:flex;gap:10px;align-items:center}.grow{flex:1}.muted{color:var(--dim)}
.tabs{display:flex;gap:4px;background:var(--soft);padding:4px;border-radius:14px;margin-bottom:16px}
.tabs button{flex:1;border:0;background:none;color:var(--dim);font-weight:500;padding:9px}.tabs button.on{background:var(--card);color:var(--text);box-shadow:0 1px 4px rgba(0,0,0,.08)}
.toast{position:fixed;left:50%%;bottom:24px;transform:translateX(-50%%) translateY(20px);background:var(--text);color:var(--bg);padding:10px 18px;border-radius:12px;opacity:0;transition:.25s;pointer-events:none;font-size:.9rem}
.toast.show{opacity:1;transform:translateX(-50%%)}
footer{margin-top:auto;padding-top:36px;font-size:.78rem;color:var(--dim)}footer a{color:var(--dim)}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
"""
TOAST_JS = "function toast(m){let t=document.querySelector('.toast');if(!t){t=document.createElement('div');t.className='toast';t.setAttribute('role','status');document.body.append(t)}t.textContent=m;t.classList.add('show');clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove('show'),1600)}\n"

def page(slug, title, sub, icon, accent, body, css='', js='', width='520px', head=''):
    html = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><meta name="description" content="{sub}"><meta name="theme-color" content="{accent}">
<link rel="icon" href="data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 100 100%22><text y=%22.9em%22 font-size=%2290%22>{icon}</text></svg>">
<style>{BASE % {'accent': accent, 'width': width}}{css}</style>{head}</head>
<body><header class="top"><div class="logo" aria-hidden="true">{icon}</div><div><h1>{title}</h1><p class="sub">{sub}</p></div></header>
<main>{body}</main>
<footer>Made with AI · shipped on <a href="https://talos.buzee.net" target="_blank" rel="noopener">Talos</a></footer>
<script>{TOAST_JS}{js}</script></body></html>"""
    d = os.path.join(HERE, slug); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, 'index.html'), 'w').write(html)

APPS = []
def app(slug, name, icon, tagline, description, tags, **kw):
    APPS.append(dict(slug=slug, name=name, icon=icon, tagline=tagline, description=description, tags=tags))
    page(slug, name, tagline, icon, **kw)

# ---------------------------------------------------------------- 1. Calculator
app('calc', 'Calculator', '🧮', 'A fast, clean calculator with history and keyboard support.',
 "Everyday calculator with brackets, percentages and a running preview of the result.\n\n- Type on your keyboard or tap the keys\n- History of your last 20 calculations (tap one to reuse it)\n- Works offline", ['utility', 'math', 'productivity'],
 accent='#ff8a3d', width='380px',
 css=""".screen{text-align:right;padding:18px 6px 14px;min-height:112px;display:flex;flex-direction:column;justify-content:flex-end}
.expr{font-size:2.1rem;font-weight:300;word-break:break-all;line-height:1.15}.prev{color:var(--dim);font-size:1.1rem;min-height:1.6em}
.keys{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:8px}
.keys button{font-size:1.3rem;padding:0;height:64px;border-radius:18px;background:var(--soft);border:0}
.keys .op{background:color-mix(in srgb,var(--accent) 16%,var(--card));color:var(--accent);font-weight:600}
.keys .eq{background:var(--accent);color:#fff}.keys .fn{color:var(--dim)}
.hist{margin-top:16px}.hist h2{font-size:.85rem;color:var(--dim);font-weight:500;margin:0 0 6px;display:flex;justify-content:space-between}
.hist button{display:block;width:100%;text-align:right;border:0;background:none;padding:6px 4px;border-radius:8px}.hist small{color:var(--dim)}""",
 body="""<div class="card"><div class="screen" aria-live="polite"><div class="prev" id="prev"></div><div class="expr" id="expr">0</div></div>
<div class="keys" id="keys">
<button class="fn" data-k="C">AC</button><button class="fn" data-k="(">(</button><button class="fn" data-k=")">)</button><button class="op" data-k="/" aria-label="divide">÷</button>
<button data-k="7">7</button><button data-k="8">8</button><button data-k="9">9</button><button class="op" data-k="*" aria-label="multiply">×</button>
<button data-k="4">4</button><button data-k="5">5</button><button data-k="6">6</button><button class="op" data-k="-" aria-label="minus">−</button>
<button data-k="1">1</button><button data-k="2">2</button><button data-k="3">3</button><button class="op" data-k="+" aria-label="plus">+</button>
<button class="fn" data-k="%">%</button><button data-k="0">0</button><button data-k=".">.</button><button class="eq" data-k="=" aria-label="equals">=</button>
</div></div>
<div class="hist card" id="histc" hidden><h2>History <button id="clr" style="width:auto;padding:0 4px;font-size:.8rem">Clear</button></h2><div id="hist"></div></div>""",
 js=r"""
let expr='';const $=id=>document.getElementById(id);
let hist=JSON.parse(localStorage.getItem('calc.hist')||'[]');
const show={'*':'×','/':'÷','-':'−'};
function tokenize(s){const t=[];let i=0;while(i<s.length){const c=s[i];if(/[\d.]/.test(c)){let n='';while(i<s.length&&/[\d.]/.test(s[i]))n+=s[i++];if((n.match(/\./g)||[]).length>1)throw 0;t.push(+n);continue}if('+-*/()%'.includes(c)){t.push(c);i++;continue}throw 0}return t}
function evaluate(s){const t=tokenize(s);let p=0;
 const peek=()=>t[p],next=()=>t[p++];
 function primary(){let v,x=next();if(x==='-')return -primary();if(x==='+')return primary();if(x==='('){v=sum();if(next()!==')')throw 0}else if(typeof x==='number')v=x;else throw 0;while(peek()==='%'){next();v/=100}return v}
 function prod(){let v=primary();while(peek()==='*'||peek()==='/'){const o=next(),r=primary();v=o==='*'?v*r:v/r}return v}
 function sum(){let v=prod();while(peek()==='+'||peek()==='-'){const o=next(),r=prod();v=o==='+'?v+r:v-r}return v}
 const v=sum();if(p<t.length)throw 0;return v}
const fmt=v=>!isFinite(v)?'Not a number':(Math.abs(v)>=1e15||(Math.abs(v)<1e-9&&v!==0))?v.toExponential(8).replace(/\.?0+e/,'e'):String(+v.toPrecision(12));
function closeParens(s){const o=(s.match(/\(/g)||[]).length-(s.match(/\)/g)||[]).length;return s+')'.repeat(Math.max(0,o))}
function render(){$('expr').textContent=expr?expr.replace(/[*/-]/g,c=>show[c]):'0';let pv='';if(/[+\-*/%(]/.test(expr.slice(1))){try{pv='= '+fmt(evaluate(closeParens(expr)))}catch{}}$('prev').textContent=pv;
 $('histc').hidden=!hist.length;$('hist').innerHTML=hist.map((h,i)=>`<button data-h="${i}"><small>${h.e.replace(/[*/-]/g,c=>show[c])} =</small><br>${h.r}</button>`).join('')}
function press(k){if(k==='C'){expr='';}else if(k==='Backspace'){expr=expr.slice(0,-1)}else if(k==='='){if(!expr)return;try{const r=fmt(evaluate(closeParens(expr)));hist.unshift({e:closeParens(expr),r});hist=hist.slice(0,20);localStorage.setItem('calc.hist',JSON.stringify(hist));expr=r==='Not a number'?'':r}catch{toast('That expression is incomplete')}}
 else{if('+*/%'.includes(k)&&/[+\-*/]$/.test(expr))expr=expr.slice(0,-1);expr+=k}render()}
$('keys').onclick=e=>{const b=e.target.closest('[data-k]');if(b)press(b.dataset.k)};
$('hist').onclick=e=>{const b=e.target.closest('[data-h]');if(b){expr=hist[b.dataset.h].r;render()}};
$('clr').onclick=()=>{hist=[];localStorage.removeItem('calc.hist');render()};
document.addEventListener('keydown',e=>{if(e.metaKey||e.ctrlKey)return;let k=e.key;if(k==='Enter')k='=';if(k==='Escape')k='C';if(k==='x')k='*';if(/^[\d.+\-*/()%=]$/.test(k)||k==='C'||k==='Backspace'){e.preventDefault();press(k)}});
render();""")

# ---------------------------------------------------------------- 2. Unit converter
app('convert', 'Unit Converter', '📏', 'Convert length, weight, temperature, volume, speed, data and more.',
 "Instant conversions between metric and imperial units, updated as you type.\n\nCategories: length, weight, temperature, volume, area, speed, time and digital storage. Swap units with one tap, and see the value in every other unit at a glance.", ['utility', 'converter', 'education'],
 accent='#2f7bff',
 css=""".pair{display:grid;grid-template-columns:1fr auto 1fr;gap:10px;align-items:end}.big{font-size:1.5rem;font-weight:600}
.swap{height:48px;width:48px;padding:0;border-radius:50%;margin-bottom:2px}.cats{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px}
.cats button{padding:7px 13px;border-radius:999px;font-size:.88rem}.cats button.on{background:var(--accent);color:#fff;border-color:transparent}
.all{margin-top:16px}.all div{display:flex;justify-content:space-between;padding:9px 2px;border-bottom:1px solid var(--line);font-size:.95rem}.all div:last-child{border:0}.all b{font-weight:600}
@media (max-width:460px){.pair{grid-template-columns:1fr}.swap{justify-self:center;transform:rotate(90deg)}}""",
 body="""<div class="cats" id="cats" role="tablist"></div>
<div class="card"><div class="pair"><div><label for="from">From</label><input id="v" class="big" inputmode="decimal" value="1" aria-label="Value"><select id="from" style="margin-top:8px"></select></div>
<button class="swap" id="swap" aria-label="Swap units">⇄</button>
<div><label for="to">To</label><input id="out" class="big" readonly aria-label="Result"><select id="to" style="margin-top:8px"></select></div></div></div>
<div class="card all" id="all"></div>""",
 js=r"""
const U={Length:{m:['Meters',1],km:['Kilometers',1000],cm:['Centimeters',.01],mm:['Millimeters',.001],mi:['Miles',1609.344],yd:['Yards',.9144],ft:['Feet',.3048],in:['Inches',.0254],nmi:['Nautical miles',1852]},
Weight:{kg:['Kilograms',1],g:['Grams',.001],mg:['Milligrams',1e-6],t:['Tonnes',1000],lb:['Pounds',.45359237],oz:['Ounces',.028349523125],st:['Stone',6.35029318]},
Temperature:{c:['Celsius'],f:['Fahrenheit'],k:['Kelvin']},
Volume:{l:['Liters',1],ml:['Milliliters',.001],m3:['Cubic meters',1000],gal:['US gallons',3.785411784],qt:['US quarts',.946352946],cup:['US cups',.2365882365],floz:['US fl oz',.0295735295625],tbsp:['Tablespoons',.01478676478125],tsp:['Teaspoons',.00492892159375]},
Area:{m2:['Square meters',1],km2:['Square km',1e6],ha:['Hectares',1e4],acre:['Acres',4046.8564224],ft2:['Square feet',.09290304],mi2:['Square miles',2589988.110336]},
Speed:{kmh:['km/h',1/3.6],mph:['mph',.44704],ms:['m/s',1],kn:['Knots',.514444444]},
Time:{s:['Seconds',1],min:['Minutes',60],h:['Hours',3600],d:['Days',86400],wk:['Weeks',604800],yr:['Years',31557600]},
Data:{B:['Bytes',1],KB:['Kilobytes',1e3],MB:['Megabytes',1e6],GB:['Gigabytes',1e9],TB:['Terabytes',1e12],KiB:['Kibibytes',1024],MiB:['Mebibytes',1048576],GiB:['Gibibytes',1073741824]}};
const DEF={Length:['km','mi'],Weight:['kg','lb'],Temperature:['c','f'],Volume:['l','gal'],Area:['m2','ft2'],Speed:['kmh','mph'],Time:['h','min'],Data:['GB','MB']};
const $=id=>document.getElementById(id);let cat=localStorage.getItem('conv.cat')||'Length';
const toBase=(c,u,v)=>c!=='Temperature'?v*U[c][u][1]:u==='c'?v:u==='f'?(v-32)*5/9:v-273.15;
const fromBase=(c,u,v)=>c!=='Temperature'?v/U[c][u][1]:u==='c'?v:u==='f'?v*9/5+32:v+273.15;
const fmt=n=>!isFinite(n)?'—':Math.abs(n)>=1e12||(Math.abs(n)<1e-6&&n!==0)?n.toExponential(5):(+n.toPrecision(10)).toLocaleString(undefined,{maximumFractionDigits:8});
function setCat(c){cat=c;localStorage.setItem('conv.cat',c);$('cats').innerHTML=Object.keys(U).map(k=>`<button role="tab" aria-selected="${k===c}" class="${k===c?'on':''}" data-c="${k}">${k}</button>`).join('');
 const opts=Object.entries(U[c]).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('');$('from').innerHTML=opts;$('to').innerHTML=opts;$('from').value=DEF[c][0];$('to').value=DEF[c][1];calc()}
function calc(){const v=parseFloat($('v').value.replace(',','.'));const ok=!isNaN(v);const b=ok?toBase(cat,$('from').value,v):NaN;$('out').value=ok?fmt(fromBase(cat,$('to').value,b)):'';
 $('all').innerHTML=ok?Object.entries(U[cat]).filter(([k])=>k!==$('from').value).map(([k,u])=>`<div><span class="muted">${u[0]}</span><b>${fmt(fromBase(cat,k,b))}</b></div>`).join(''):'<p class="muted">Enter a number to convert.</p>'}
$('cats').onclick=e=>{const b=e.target.closest('[data-c]');if(b)setCat(b.dataset.c)};
['v','from','to'].forEach(id=>$(id).addEventListener('input',calc));
$('swap').onclick=()=>{const f=$('from').value;$('from').value=$('to').value;$('to').value=f;calc()};
setCat(cat);""")

# ---------------------------------------------------------------- 3. Timer
app('timer', 'Timer & Stopwatch', '⏱️', 'Countdown timer, stopwatch with laps, and a Pomodoro focus timer.',
 "Three timers in one:\n\n- **Timer**: set minutes and seconds, or pick a preset. Plays a chime when done.\n- **Stopwatch**: start, pause and record laps.\n- **Pomodoro**: 25 minutes of focus, then a 5 minute break, on repeat.\n\nKeeps time accurately even if you switch tabs.", ['utility', 'productivity', 'focus'],
 accent='#12b886', width='440px',
 css=""".clock{font-size:clamp(3rem,16vw,4.6rem);font-weight:200;text-align:center;font-variant-numeric:tabular-nums;letter-spacing:-.02em;margin:10px 0 18px}
.ring{position:relative;width:min(280px,80vw);margin:0 auto}.ring svg{width:100%;display:block;transform:rotate(-90deg)}.ring .clock{position:absolute;inset:0;display:grid;place-items:center;margin:0;font-size:clamp(2.4rem,12vw,3.4rem)}
.ctrl{display:flex;gap:10px;justify-content:center}.ctrl button{min-width:110px}
.presets{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:14px 0}.presets button{padding:6px 12px;border-radius:999px;font-size:.88rem}
.set{display:flex;gap:10px;justify-content:center;margin-bottom:14px}.set input{width:90px;text-align:center;font-size:1.3rem}
.laps{margin-top:16px;max-height:240px;overflow:auto}.laps div{display:flex;justify-content:space-between;padding:8px 4px;border-bottom:1px solid var(--line);font-variant-numeric:tabular-nums}
.phase{text-align:center;color:var(--accent);font-weight:600;margin-top:4px}""",
 body="""<div class="tabs" role="tablist"><button class="on" data-t="timer">Timer</button><button data-t="sw">Stopwatch</button><button data-t="pomo">Pomodoro</button></div>
<section class="card" id="timer"><div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="45" fill="none" stroke="var(--soft)" stroke-width="5"/><circle id="arc" cx="50" cy="50" r="45" fill="none" stroke="var(--accent)" stroke-width="5" stroke-linecap="round" stroke-dasharray="282.7" stroke-dashoffset="0"/></svg><div class="clock" id="tclock" aria-live="polite">05:00</div></div>
<div class="presets" id="presets"><button data-s="60">1 min</button><button data-s="180">3 min</button><button data-s="300">5 min</button><button data-s="600">10 min</button><button data-s="900">15 min</button><button data-s="1800">30 min</button></div>
<div class="set"><div><label for="mm">Minutes</label><input id="mm" type="number" min="0" max="999" value="5"></div><div><label for="ss">Seconds</label><input id="ss" type="number" min="0" max="59" value="0"></div></div>
<div class="ctrl"><button class="primary" id="tgo">Start</button><button id="treset">Reset</button></div></section>
<section class="card" id="sw" hidden><div class="clock" id="swclock">00:00.00</div><div class="ctrl"><button class="primary" id="swgo">Start</button><button id="swlap" disabled>Lap</button><button id="swreset">Reset</button></div><div class="laps" id="laps"></div></section>
<section class="card" id="pomo" hidden><div class="phase" id="phase">Focus</div><div class="clock" id="pclock">25:00</div><div class="ctrl"><button class="primary" id="pgo">Start</button><button id="pskip">Skip</button></div><p class="muted" style="text-align:center;margin:14px 0 0" id="pcount">0 sessions done today</p></section>""",
 js=r"""
const $=id=>document.getElementById(id);const pad=n=>String(n).padStart(2,'0');
const mmss=s=>{s=Math.max(0,Math.ceil(s));const h=Math.floor(s/3600);return (h?h+':'+pad(Math.floor(s%3600/60)):pad(Math.floor(s/60)))+':'+pad(s%60)};
let ac;function chime(){try{ac=ac||new AudioContext();[0,.25,.5].forEach((d,i)=>{const o=ac.createOscillator(),g=ac.createGain();o.frequency.value=[880,1108,1318][i];g.gain.setValueAtTime(.0001,ac.currentTime+d);g.gain.exponentialRampToValueAtTime(.3,ac.currentTime+d+.02);g.gain.exponentialRampToValueAtTime(.0001,ac.currentTime+d+.6);o.connect(g).connect(ac.destination);o.start(ac.currentTime+d);o.stop(ac.currentTime+d+.7)})}catch{}if(navigator.vibrate)navigator.vibrate([200,100,200])}
document.querySelector('.tabs').onclick=e=>{const b=e.target.closest('[data-t]');if(!b)return;document.querySelectorAll('.tabs button').forEach(x=>x.classList.toggle('on',x===b));['timer','sw','pomo'].forEach(id=>$(id).hidden=id!==b.dataset.t)};
// countdown
let total=300,end=0,left=300,tick=null;
function tdraw(){$('tclock').textContent=mmss(left);$('arc').style.strokeDashoffset=282.7*(1-left/total);document.title=tick?mmss(left)+' · Timer':'Timer & Stopwatch'}
function tset(s){if(tick)return;total=left=s;$('mm').value=Math.floor(s/60);$('ss').value=s%60;tdraw()}
$('presets').onclick=e=>{const b=e.target.closest('[data-s]');if(b)tset(+b.dataset.s)};
['mm','ss'].forEach(id=>$(id).oninput=()=>tset(Math.max(1,(+$('mm').value||0)*60+(+$('ss').value||0))));
$('tgo').onclick=()=>{if(tick){clearInterval(tick);tick=null;$('tgo').textContent='Resume';tdraw();return}if(left<=0)left=total;end=Date.now()+left*1000;$('tgo').textContent='Pause';
 tick=setInterval(()=>{left=(end-Date.now())/1000;if(left<=0){left=0;clearInterval(tick);tick=null;$('tgo').textContent='Start';chime();toast('Time is up')}tdraw()},100)};
$('treset').onclick=()=>{clearInterval(tick);tick=null;left=total;$('tgo').textContent='Start';tdraw()};
// stopwatch
let swStart=0,swAcc=0,swT=null,laps=[];const swf=ms=>{const cs=Math.floor(ms/10);return pad(Math.floor(cs/6000))+':'+pad(Math.floor(cs/100)%60)+'.'+pad(cs%100)};
const swNow=()=>swAcc+(swT?Date.now()-swStart:0);
$('swgo').onclick=()=>{if(swT){swAcc+=Date.now()-swStart;cancelAnimationFrame(swT);swT=null;$('swgo').textContent='Resume'}else{swStart=Date.now();$('swgo').textContent='Pause';$('swlap').disabled=false;const f=()=>{$('swclock').textContent=swf(swNow());swT=requestAnimationFrame(f)};f()}};
$('swlap').onclick=()=>{const t=swNow();const prev=laps.length?laps[0].t:0;laps.unshift({t,d:t-prev});$('laps').innerHTML=laps.map((l,i)=>`<div><span class="muted">Lap ${laps.length-i}</span><span>+${swf(l.d)}</span><b>${swf(l.t)}</b></div>`).join('')};
$('swreset').onclick=()=>{cancelAnimationFrame(swT);swT=null;swAcc=0;laps=[];$('laps').innerHTML='';$('swclock').textContent='00:00.00';$('swgo').textContent='Start';$('swlap').disabled=true};
// pomodoro
const today=new Date().toDateString();let pc=JSON.parse(localStorage.getItem('pomo')||'{}');if(pc.d!==today)pc={d:today,n:0};
let phase='Focus',pleft=1500,pend=0,pT=null;const LEN={Focus:1500,Break:300,'Long break':900};
function pdraw(){$('pclock').textContent=mmss(pleft);$('phase').textContent=phase;$('pcount').textContent=`${pc.n} focus session${pc.n===1?'':'s'} done today`}
function pnext(){if(phase==='Focus'){pc.n++;localStorage.setItem('pomo',JSON.stringify(pc));phase=pc.n%4===0?'Long break':'Break'}else phase='Focus';pleft=LEN[phase];pdraw()}
$('pgo').onclick=()=>{if(pT){clearInterval(pT);pT=null;$('pgo').textContent='Resume';return}pend=Date.now()+pleft*1000;$('pgo').textContent='Pause';pT=setInterval(()=>{pleft=(pend-Date.now())/1000;if(pleft<=0){clearInterval(pT);pT=null;chime();toast(phase==='Focus'?'Nice work. Take a break.':'Break over. Back to it.');pnext();$('pgo').textContent='Start'}pdraw()},250)};
$('pskip').onclick=()=>{clearInterval(pT);pT=null;$('pgo').textContent='Start';pnext()};
tdraw();pdraw();""")

# ---------------------------------------------------------------- 4. To-do
app('todo', 'To-Do List', '✅', 'A simple, satisfying to-do list that remembers everything.',
 "Capture tasks fast and tick them off.\n\n- Add tasks with Enter, edit with a double-click\n- Filter by all, active or done\n- Clear finished tasks in one tap\n- Saved on your device, works offline", ['utility', 'productivity', 'tasks'],
 accent='#7c5cff',
 css=""".add{display:flex;gap:8px;margin-bottom:14px}.add input{font-size:1.05rem}
ul{list-style:none;margin:0;padding:0}li{display:flex;align-items:center;gap:12px;padding:12px 4px;border-bottom:1px solid var(--line)}li:last-child{border:0}
.chk{width:24px;height:24px;border-radius:50%;border:2px solid var(--line);padding:0;flex:none;display:grid;place-items:center;background:none}
li.done .chk{background:var(--accent);border-color:var(--accent);color:#fff}li.done .txt{text-decoration:line-through;color:var(--dim)}
.txt{flex:1;word-break:break-word;cursor:text}.del{border:0;background:none;color:var(--dim);opacity:0;padding:4px 8px}li:hover .del,li:focus-within .del{opacity:1}
.bar{display:flex;justify-content:space-between;align-items:center;margin-top:12px;font-size:.88rem;color:var(--dim);gap:8px;flex-wrap:wrap}
.f button{border:0;background:none;padding:4px 10px;color:var(--dim)}.f button.on{color:var(--accent);font-weight:600}
.empty{text-align:center;color:var(--dim);padding:30px 0}.edit{padding:6px 8px}
@media (hover:none){.del{opacity:1}}""",
 body="""<form class="add" id="add"><input id="new" placeholder="What needs doing?" autocomplete="off" aria-label="New task" maxlength="300"><button class="primary">Add</button></form>
<div class="card"><ul id="list"></ul><div class="bar"><span id="left"></span><span class="f" id="f"><button data-f="all" class="on">All</button><button data-f="active">Active</button><button data-f="done">Done</button></span><button id="clear" style="border:0;background:none;color:var(--dim)">Clear done</button></div></div>""",
 js=r"""
const $=id=>document.getElementById(id);let items=JSON.parse(localStorage.getItem('todo.items')||'[]'),filter='all';
const save=()=>localStorage.setItem('todo.items',JSON.stringify(items));const esc=s=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function render(){const show=items.filter(i=>filter==='all'||(filter==='done'?i.done:!i.done));
 $('list').innerHTML=show.length?show.map(i=>`<li data-id="${i.id}" class="${i.done?'done':''}"><button class="chk" aria-label="${i.done?'Mark not done':'Mark done'}">${i.done?'✓':''}</button><span class="txt">${esc(i.t)}</span><button class="del" aria-label="Delete">✕</button></li>`).join(''):`<li class="empty">${items.length?'Nothing here.':'No tasks yet. Add your first one above.'}</li>`;
 const n=items.filter(i=>!i.done).length;$('left').textContent=`${n} task${n===1?'':'s'} left`}
$('add').onsubmit=e=>{e.preventDefault();const t=$('new').value.trim();if(!t)return;items.unshift({id:Date.now()+Math.random(),t,done:false});$('new').value='';save();render()};
$('list').onclick=e=>{const li=e.target.closest('li[data-id]');if(!li)return;const it=items.find(i=>i.id==li.dataset.id);
 if(e.target.closest('.chk')){it.done=!it.done;save();render()}else if(e.target.closest('.del')){items=items.filter(i=>i!==it);save();render()}};
$('list').ondblclick=e=>{const li=e.target.closest('li[data-id]');if(!li||!e.target.closest('.txt'))return;const it=items.find(i=>i.id==li.dataset.id);const s=li.querySelector('.txt');
 s.outerHTML=`<input class="edit grow" value="${esc(it.t)}" aria-label="Edit task">`;const inp=li.querySelector('.edit');inp.focus();inp.select();
 const done=()=>{const v=inp.value.trim();if(v)it.t=v;else items=items.filter(i=>i!==it);save();render()};inp.onblur=done;inp.onkeydown=k=>{if(k.key==='Enter')inp.blur();if(k.key==='Escape'){inp.value=it.t;inp.blur()}}};
$('f').onclick=e=>{const b=e.target.closest('[data-f]');if(!b)return;filter=b.dataset.f;document.querySelectorAll('#f button').forEach(x=>x.classList.toggle('on',x===b));render()};
$('clear').onclick=()=>{items=items.filter(i=>!i.done);save();render()};render();""")

# ---------------------------------------------------------------- 5. Notes
app('notes', 'Notes', '📝', 'Quick notes that save as you type, with search and export.',
 "A distraction-free notepad.\n\n- Notes save automatically as you type\n- Search across all notes\n- Pin important ones to the top\n- Download any note as a text file\n- Stays on your device", ['utility', 'productivity', 'writing'],
 accent='#f5b700', width='860px',
 css=""".wrap{display:grid;grid-template-columns:260px 1fr;gap:16px;min-height:60vh}.side{display:flex;flex-direction:column;gap:10px;padding:14px}
.list{overflow:auto;max-height:60vh;display:flex;flex-direction:column;gap:4px}.n{text-align:left;border:0;background:none;padding:10px 12px;border-radius:12px;width:100%}
.n.on{background:color-mix(in srgb,var(--accent) 22%,var(--card))}.n b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.n small{color:var(--dim)}
.ed{display:flex;flex-direction:column;padding:0;overflow:hidden}.ed .tb{display:flex;gap:6px;padding:10px 12px;border-bottom:1px solid var(--line);align-items:center}
.ed .tb button{padding:6px 10px;font-size:.85rem}#title{border:0;background:none;font-size:1.4rem;font-weight:700;padding:16px 20px 4px}
#body{flex:1;border:0;background:none;resize:none;padding:8px 20px 20px;min-height:46vh;line-height:1.65}#title:focus,#body:focus{outline:none}
.empty{display:grid;place-items:center;color:var(--dim);min-height:40vh}
@media (max-width:700px){.wrap{grid-template-columns:1fr}.list{max-height:30vh}}""",
 body="""<div class="wrap"><aside class="card side"><button class="primary" id="newn">+ New note</button><input id="q" placeholder="Search notes" aria-label="Search notes"><div class="list" id="list"></div></aside>
<section class="card ed" id="ed"><div class="tb"><span class="muted" id="saved" style="font-size:.82rem">Saved</span><span class="grow"></span><button id="pin">Pin</button><button id="dl">Download</button><button id="del">Delete</button></div>
<input id="title" placeholder="Title" aria-label="Title" maxlength="200"><textarea id="body" placeholder="Start writing…" aria-label="Note"></textarea></section></div>""",
 js=r"""
const $=id=>document.getElementById(id);let notes=JSON.parse(localStorage.getItem('notes.v1')||'[]'),cur=null,saveT;
const esc=s=>s.replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const store=()=>localStorage.setItem('notes.v1',JSON.stringify(notes));
const when=t=>{const d=new Date(t),n=new Date();return d.toDateString()===n.toDateString()?d.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):d.toLocaleDateString([],{month:'short',day:'numeric'})};
function list(){const q=$('q').value.toLowerCase();const s=notes.filter(n=>(n.title+' '+n.body).toLowerCase().includes(q)).sort((a,b)=>(b.pin-a.pin)||(b.at-a.at));
 $('list').innerHTML=s.map(n=>`<button class="n ${n.id===cur?.id?'on':''}" data-id="${n.id}"><b>${n.pin?'📌 ':''}${esc(n.title||'Untitled')}</b><small>${when(n.at)} · ${esc(n.body.slice(0,40))}</small></button>`).join('')||'<p class="muted" style="padding:8px">No notes found.</p>'}
function open(n){cur=n;$('title').value=n.title;$('body').value=n.body;$('pin').textContent=n.pin?'Unpin':'Pin';list()}
function create(){const n={id:Date.now(),title:'',body:'',at:Date.now(),pin:false};notes.push(n);store();open(n);$('title').focus()}
$('newn').onclick=create;$('q').oninput=list;
$('list').onclick=e=>{const b=e.target.closest('[data-id]');if(b)open(notes.find(n=>n.id==b.dataset.id))};
['title','body'].forEach(id=>$(id).addEventListener('input',()=>{if(!cur)create();cur[id]=$(id).value;cur.at=Date.now();$('saved').textContent='Saving…';clearTimeout(saveT);saveT=setTimeout(()=>{store();$('saved').textContent='Saved';list()},350)}));
$('pin').onclick=()=>{if(!cur)return;cur.pin=!cur.pin;store();open(cur)};
$('del').onclick=()=>{if(!cur||!confirm('Delete this note?'))return;notes=notes.filter(n=>n!==cur);store();notes.length?open(notes.sort((a,b)=>b.at-a.at)[0]):create()};
$('dl').onclick=()=>{if(!cur)return;const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([(cur.title?cur.title+'\n\n':'')+cur.body],{type:'text/plain'}));a.download=(cur.title||'note').replace(/[^\w\- ]+/g,'').slice(0,60)+'.txt';a.click()};
notes.length?open(notes.sort((a,b)=>(b.pin-a.pin)||(b.at-a.at))[0]):create();""")

# ---------------------------------------------------------------- 6. Password generator
app('passgen', 'Password Generator', '🔐', 'Strong, random passwords and passphrases, generated on your device.',
 "Create passwords you don't have to think about.\n\n- Choose length and character types\n- Or generate an easy-to-type passphrase of random words\n- Strength meter shows roughly how long it would take to crack\n- Uses your browser's secure random generator; nothing is sent anywhere", ['utility', 'security', 'privacy'],
 accent='#e5484d', width='480px',
 css=""".pw{font:600 1.35rem ui-monospace,SFMono-Regular,Menlo,monospace;word-break:break-all;padding:18px;border-radius:14px;background:var(--soft);min-height:72px;display:flex;align-items:center;letter-spacing:.02em}
.meter{height:8px;border-radius:99px;background:var(--soft);margin:14px 0 6px;overflow:hidden}.meter i{display:block;height:100%;width:0;border-radius:inherit;transition:width .3s,background .3s}
.opts{display:grid;gap:12px;margin-top:18px}.ck{display:flex;align-items:center;gap:10px;font-size:.98rem;color:var(--text);margin:0}.ck input{width:20px;height:20px;accent-color:var(--accent)}
input[type=range]{padding:0;accent-color:var(--accent)}.btns{display:flex;gap:10px;margin-top:16px}.btns button{flex:1}""",
 body="""<div class="tabs"><button class="on" data-m="pw">Password</button><button data-m="pp">Passphrase</button></div>
<div class="card"><div class="pw" id="out" aria-live="polite"></div><div class="meter"><i id="bar"></i></div><div class="row"><small id="str" class="muted"></small></div>
<div class="btns"><button class="primary" id="copy">Copy</button><button id="regen">Generate new</button></div>
<div class="opts" id="pwo"><div><label for="len">Length: <b id="lv">20</b></label><input type="range" id="len" min="8" max="64" value="20"></div>
<label class="ck"><input type="checkbox" id="up" checked>Uppercase (A-Z)</label><label class="ck"><input type="checkbox" id="lo" checked>Lowercase (a-z)</label>
<label class="ck"><input type="checkbox" id="nu" checked>Numbers (0-9)</label><label class="ck"><input type="checkbox" id="sy" checked>Symbols (!@#$…)</label><label class="ck"><input type="checkbox" id="am">Avoid look-alikes (0 O l 1 I)</label></div>
<div class="opts" id="ppo" hidden><div><label for="wn">Words: <b id="wv">5</b></label><input type="range" id="wn" min="3" max="10" value="5"></div><div><label for="sep">Separator</label><select id="sep"><option value="-">Hyphen (-)</option><option value=" ">Space</option><option value=".">Dot (.)</option><option value="_">Underscore (_)</option></select></div><label class="ck"><input type="checkbox" id="cap" checked>Capitalize words</label><label class="ck"><input type="checkbox" id="num" checked>Add a number</label></div></div>""",
 js=r"""
const $=id=>document.getElementById(id);let mode='pw';
const W='able acid aged also area army away baby back ball band bank base bath bear beat bell belt best bird blow blue boat body bold bone book boot born boss both bowl bulk burn bush busy cafe cake calm came camp card care cart case cash cast cell chat chef chip city clay clip club coal coat code coin cold cook cool copy core corn cost crew crop cube cute dark data dawn deal deck deep deer desk dial dice diet disk dock dome door dose dove down draw drum duck dune dust duty each east easy echo edge epic even exit face fact fair fall farm fast fern film fine fire fish five flag flat flow folk food foot fork form fort four free frog fuel full fund gain game gate gear gift glad glow goal gold golf good gown grab gray grid grin grip gulf hair half hall hand harp hawk heat herb hero hill hint hive hold home hood hook hope horn host hour huge hunt idea inch iron isle item jade jazz jean jump june jury keen kelp kept kick kind king kite knee knot lace lady lake lamp land lane last lava lawn lead leaf lens life lift lime line link lion list loaf loft logo long loop lord loud love luck lung mail main mall malt many maps mark mask mast maze meal meat melt menu mild milk mill mind mint mist moat mode mole moon moss moth move much mule muse nail name navy neat neck nest news next nice nine node noon nose note oath oboe odor once onyx open oval oven owl pace pack page palm park part pass past path peak pear pine pink pipe plan play plot plum poem poet pole pond pony pool port pose post pour pump pure quiz race raft rail rain ramp rare raven read reef rice rich ride ring ripe rise road robe rock roof room root rope rose ruby rule rush safe sage sail salt sand save seal seat seed ship shoe shop show silk sing site size skin slow snow soap sock sofa soft soil song soup spin star stem step stew suit sun surf swan tail tale talk tank tape task team tent test tide tile time tiny toad tone tool tour town tree trip tuba tube tune twin unit vase vast veil vent verb vine visa void volt vote wade wage wall wand warm wave weed well west whip wide wild wind wine wing wise wolf wood wool word work yard yarn year yoga zero zinc zone'.split(' ');
const rnd=n=>{const a=new Uint32Array(1),lim=Math.floor(2**32/n)*n;do crypto.getRandomValues(a);while(a[0]>=lim);return a[0]%n};
function gen(){let pw,bits;if(mode==='pw'){const am=$('am').checked;const strip=s=>am?s.replace(/[0Ol1I|`'"]/g,''):s;
 const sets=[['up','ABCDEFGHIJKLMNOPQRSTUVWXYZ'],['lo','abcdefghijklmnopqrstuvwxyz'],['nu','0123456789'],['sy','!@#$%^&*()-_=+[]{};:,.<>?/~']].filter(([id])=>$(id).checked).map(([,s])=>strip(s));
 if(!sets.length){$('lo').checked=true;return gen()}const all=sets.join(''),len=+$('len').value;let c=sets.map(s=>s[rnd(s.length)]);while(c.length<len)c.push(all[rnd(all.length)]);
 for(let i=c.length-1;i>0;i--){const j=rnd(i+1);[c[i],c[j]]=[c[j],c[i]]}pw=c.join('');bits=len*Math.log2(all.length)}
 else{const n=+$('wn').value;let w=Array.from({length:n},()=>W[rnd(W.length)]);if($('cap').checked)w=w.map(x=>x[0].toUpperCase()+x.slice(1));if($('num').checked)w[rnd(n)]+=rnd(100);pw=w.join($('sep').value);bits=n*Math.log2(W.length)+($('num').checked?6.6:0)}
 $('out').textContent=pw;const pct=Math.min(100,bits/1.28);const [lab,col]=bits<40?['Weak','#e5484d']:bits<60?['Fair','#f5a524']:bits<80?['Strong','#30a46c']:['Very strong','#12b886'];
 const yrs=2**bits/1e10/2/31557600;const t=yrs<1/365?'less than a day':yrs<1?'months':yrs<1e3?Math.round(yrs)+' years':yrs<1e6?'thousands of years':'millions of years or more';
 $('bar').style.width=pct+'%';$('bar').style.background=col;$('str').textContent=`${lab} · about ${Math.round(bits)} bits · ${t} to crack at 10 billion guesses/sec`}
document.querySelector('.tabs').onclick=e=>{const b=e.target.closest('[data-m]');if(!b)return;mode=b.dataset.m;document.querySelectorAll('.tabs button').forEach(x=>x.classList.toggle('on',x===b));$('pwo').hidden=mode!=='pw';$('ppo').hidden=mode!=='pp';gen()};
document.querySelectorAll('input,select').forEach(i=>i.addEventListener('input',()=>{$('lv').textContent=$('len').value;$('wv').textContent=$('wn').value;gen()}));
$('regen').onclick=gen;$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('out').textContent);toast('Copied')}catch{toast('Select the password and copy it')}};gen();""")

# ---------------------------------------------------------------- 7. QR code
QR_LIB = open(os.path.join(HERE, 'qrcode.vendor.js')).read()
app('qrcode', 'QR Code Generator', '🔳', 'Make QR codes for links, text, Wi-Fi and contacts. Download as PNG or SVG.',
 "Turn anything into a QR code in seconds.\n\n- Links, plain text, Wi-Fi login (guests scan to join) and contact cards\n- Pick colours and size\n- Download as PNG or SVG for print\n- Generated in your browser; nothing is uploaded", ['utility', 'qr', 'marketing'],
 accent='#1f1f2e', width='760px',
 css=""".grid{display:grid;grid-template-columns:1fr 300px;gap:16px}.out{display:flex;flex-direction:column;align-items:center;gap:14px}
#qrbox{width:260px;height:260px;display:grid;place-items:center;background:#fff;border-radius:14px;padding:12px}#qrbox svg{width:100%;height:100%}
.f{display:grid;gap:12px}.colors{display:flex;gap:12px}.colors input{height:44px;padding:4px;cursor:pointer}
@media (prefers-color-scheme:dark){:root{--accent:#e8e8f0;--ink:#151722}}@media (max-width:700px){.grid{grid-template-columns:1fr}}""",
 body="""<div class="tabs" id="types"><button class="on" data-t="url">Link</button><button data-t="text">Text</button><button data-t="wifi">Wi-Fi</button><button data-t="vcard">Contact</button></div>
<div class="grid"><div class="card f" id="form"></div>
<div class="card out"><div id="qrbox" role="img" aria-label="QR code"></div><div class="colors"><div><label for="fg">Code</label><input type="color" id="fg" value="#151722"></div><div><label for="bg">Background</label><input type="color" id="bg" value="#ffffff"></div></div>
<div class="row" style="width:100%"><button class="primary grow" id="png">Download PNG</button><button class="grow" id="svg">SVG</button></div></div></div>""",
 js=QR_LIB + r"""
const $=id=>document.getElementById(id);let type='url';
const F={url:'<div><label for="u">Website address</label><input id="u" value="https://talos.buzee.net" inputmode="url"></div>',
text:'<div><label for="t">Text</label><textarea id="t" rows="6">Hello from Talos!</textarea></div>',
wifi:'<div><label for="ss">Network name (SSID)</label><input id="ss" placeholder="MyWiFi"></div><div><label for="pw">Password</label><input id="pw"></div><div><label for="enc">Security</label><select id="enc"><option value="WPA">WPA/WPA2/WPA3</option><option value="WEP">WEP</option><option value="nopass">None</option></select></div>',
vcard:'<div class="row"><div class="grow"><label for="fn">First name</label><input id="fn"></div><div class="grow"><label for="ln">Last name</label><input id="ln"></div></div><div><label for="ph">Phone</label><input id="ph" inputmode="tel"></div><div><label for="em">Email</label><input id="em" inputmode="email"></div><div><label for="org">Company</label><input id="org"></div><div><label for="web">Website</label><input id="web"></div>'};
const v=id=>($(id)?.value||'').trim();const wesc=s=>s.replace(/([\;,:"])/g,'\\$1');
function data(){if(type==='url')return v('u');if(type==='text')return v('t');if(type==='wifi')return `WIFI:T:${$('enc').value};S:${wesc(v('ss'))};P:${wesc(v('pw'))};;`;
 return ['BEGIN:VCARD','VERSION:3.0',`N:${v('ln')};${v('fn')}`,`FN:${(v('fn')+' '+v('ln')).trim()}`,v('org')&&`ORG:${v('org')}`,v('ph')&&`TEL:${v('ph')}`,v('em')&&`EMAIL:${v('em')}`,v('web')&&`URL:${v('web')}`,'END:VCARD'].filter(Boolean).join('\n')}
let qr=null;function draw(){const d=data();if(!d){$('qrbox').innerHTML='<span class="muted" style="color:#888">Enter something to encode</span>';qr=null;return}
 qrcode.stringToBytes=qrcode.stringToBytesFuncs['UTF-8'];qr=qrcode(0,'M');try{qr.addData(d,'Byte');qr.make()}catch{$('qrbox').innerHTML='<span style="color:#888">Too much text for one QR code</span>';qr=null;return}
 $('qrbox').innerHTML=svg();$('qrbox').style.background=$('bg').value}
function svg(){const n=qr.getModuleCount(),q=2,s=n+q*2;let p='';for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(qr.isDark(r,c))p+=`M${c+q} ${r+q}h1v1h-1z`;
 return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" shape-rendering="crispEdges"><rect width="${s}" height="${s}" fill="${$('bg').value}"/><path d="${p}" fill="${$('fg').value}"/></svg>`}
function setType(t){type=t;document.querySelectorAll('#types button').forEach(b=>b.classList.toggle('on',b.dataset.t===t));$('form').innerHTML=F[t];$('form').querySelectorAll('input,textarea,select').forEach(i=>i.addEventListener('input',draw));draw()}
$('types').onclick=e=>{const b=e.target.closest('[data-t]');if(b)setType(b.dataset.t)};['fg','bg'].forEach(id=>$(id).oninput=draw);
const dl=(href,name)=>{const a=document.createElement('a');a.href=href;a.download=name;a.click()};
$('svg').onclick=()=>{if(qr)dl(URL.createObjectURL(new Blob([svg()],{type:'image/svg+xml'})),'qr-code.svg')};
$('png').onclick=()=>{if(!qr)return;const img=new Image(),c=document.createElement('canvas');c.width=c.height=1024;img.onload=()=>{const x=c.getContext('2d');x.imageSmoothingEnabled=false;x.drawImage(img,0,0,1024,1024);dl(c.toDataURL('image/png'),'qr-code.png')};img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg())};
setType('url');""")

# ---------------------------------------------------------------- 8. World clock
app('worldclock', 'World Clock', '🌍', 'See the time in cities around the world and find a good time to meet.',
 "Keep track of time zones without the mental math.\n\n- Add any city or time zone\n- Shows day or night and how many hours ahead or behind you each place is\n- Drag the slider to see what time it will be everywhere at a chosen moment, perfect for scheduling meetings", ['utility', 'time', 'travel'],
 accent='#0ea5e9', width='600px',
 css=""".clk{display:flex;align-items:center;gap:14px;padding:14px 4px;border-bottom:1px solid var(--line)}.clk:last-child{border:0}
.sky{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;font-size:20px;flex:none}.day{background:#fff3c4}.night{background:#1e2449}
.time{font-size:1.7rem;font-weight:300;font-variant-numeric:tabular-nums;text-align:right;line-height:1.1}.city b{display:block}.city small{color:var(--dim)}
.x{border:0;background:none;color:var(--dim);padding:6px}.add{position:relative;margin-bottom:14px}#sug{position:absolute;left:0;right:0;top:100%;z-index:5;background:var(--card);border:1px solid var(--line);border-radius:12px;margin-top:4px;max-height:240px;overflow:auto}
#sug button{display:block;width:100%;text-align:left;border:0;border-radius:0;background:none}#sug button:hover,#sug button:focus{background:var(--soft)}
.slide{margin-top:16px}input[type=range]{padding:0;accent-color:var(--accent)}""",
 body="""<div class="add"><input id="q" placeholder="Add a city or time zone, e.g. Tokyo" autocomplete="off" aria-label="Add a city"><div id="sug" hidden></div></div>
<div class="card" id="list"></div>
<div class="card slide"><label for="off">Plan a time: <b id="offl">now</b></label><input type="range" id="off" min="-720" max="720" step="15" value="0"><div class="row" style="justify-content:flex-end;margin-top:6px"><button id="now" style="padding:6px 12px;font-size:.85rem">Back to now</button></div></div>""",
 js=r"""
const $=id=>document.getElementById(id);const here=Intl.DateTimeFormat().resolvedOptions().timeZone;
const ZONES=(Intl.supportedValuesOf?Intl.supportedValuesOf('timeZone'):['UTC','Europe/London','America/New_York','Asia/Tokyo']).filter(z=>z.includes('/')||z==='UTC');
const EXTRA={'Athens':'Europe/Athens','New York':'America/New_York','San Francisco':'America/Los_Angeles','Los Angeles':'America/Los_Angeles','London':'Europe/London','Paris':'Europe/Paris','Berlin':'Europe/Berlin','Tokyo':'Asia/Tokyo','Sydney':'Australia/Sydney','Dubai':'Asia/Dubai','Mumbai':'Asia/Kolkata','Delhi':'Asia/Kolkata','Beijing':'Asia/Shanghai','Hong Kong':'Asia/Hong_Kong','Singapore':'Asia/Singapore','Toronto':'America/Toronto','Chicago':'America/Chicago','Mexico City':'America/Mexico_City','São Paulo':'America/Sao_Paulo','Johannesburg':'Africa/Johannesburg','Cairo':'Africa/Cairo','Moscow':'Europe/Moscow','Istanbul':'Europe/Istanbul','Seoul':'Asia/Seoul','Bangkok':'Asia/Bangkok','Auckland':'Pacific/Auckland','Honolulu':'Pacific/Honolulu','Denver':'America/Denver','Lagos':'Africa/Lagos','Nairobi':'Africa/Nairobi'};
const label=z=>Object.keys(EXTRA).find(k=>EXTRA[k]===z)||z.split('/').pop().replace(/_/g,' ');
let list=JSON.parse(localStorage.getItem('wc.list')||'null')||[...new Set([here,'Europe/London','America/New_York','Asia/Tokyo'])];
const save=()=>localStorage.setItem('wc.list',JSON.stringify(list));
const offMin=(z,d)=>{const p=new Intl.DateTimeFormat('en-US',{timeZone:z,hourCycle:'h23',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'numeric'}).formatToParts(d).reduce((a,x)=>(a[x.type]=+x.value,a),{});return (Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute)-Math.floor(d/6e4)*6e4)/6e4};
function render(){const d=new Date(Date.now()+ +$('off').value*6e4);const me=offMin(here,d);
 $('offl').textContent=+$('off').value===0?'now':d.toLocaleString([],{weekday:'short',hour:'numeric',minute:'2-digit'})+' your time';
 $('list').innerHTML=list.map(z=>{const h=+new Intl.DateTimeFormat('en-US',{timeZone:z,hour:'numeric',hourCycle:'h23'}).format(d);const diff=(offMin(z,d)-me)/60;const day=h>=7&&h<19;
  const rel=diff===0?'Same time as you':`${Math.abs(diff)} h ${diff>0?'ahead':'behind'}`;const date=d.toLocaleDateString([],{timeZone:z,weekday:'short',month:'short',day:'numeric'});
  return `<div class="clk"><div class="sky ${day?'day':'night'}" aria-hidden="true">${day?'☀️':'🌙'}</div><div class="city grow"><b>${label(z)}${z===here?' <small>(you)</small>':''}</b><small>${date} · ${rel}</small></div><div class="time">${d.toLocaleTimeString([],{timeZone:z,hour:'numeric',minute:'2-digit'})}</div>${z===here?'':`<button class="x" data-rm="${z}" aria-label="Remove ${label(z)}">✕</button>`}</div>`}).join('')}
$('q').oninput=()=>{const q=$('q').value.toLowerCase().trim();if(!q){$('sug').hidden=true;return}
 const m=[...Object.entries(EXTRA).filter(([k])=>k.toLowerCase().includes(q)).map(([k,z])=>[k,z]),...ZONES.filter(z=>z.toLowerCase().replace(/_/g,' ').includes(q)).map(z=>[label(z)+' · '+z,z])].slice(0,8);
 $('sug').innerHTML=m.map(([k,z])=>`<button data-z="${z}">${k}</button>`).join('')||'<p class="muted" style="padding:8px 12px;margin:0">No match</p>';$('sug').hidden=false};
$('sug').onclick=e=>{const b=e.target.closest('[data-z]');if(!b)return;if(!list.includes(b.dataset.z))list.push(b.dataset.z);save();$('q').value='';$('sug').hidden=true;render()};
$('list').onclick=e=>{const b=e.target.closest('[data-rm]');if(b){list=list.filter(z=>z!==b.dataset.rm);save();render()}};
$('off').oninput=render;$('now').onclick=()=>{$('off').value=0;render()};document.addEventListener('click',e=>{if(!e.target.closest('.add'))$('sug').hidden=true});
render();setInterval(render,1000*15);""")

# ---------------------------------------------------------------- 9. Bill splitter
app('splitbill', 'Tip & Bill Splitter', '🧾', 'Work out the tip and split the bill between friends in seconds.',
 "Settle up at the table without a calculator.\n\n- Enter the bill, pick a tip percentage and the number of people\n- See the tip, total and each person's share instantly\n- Round each share up to a whole amount if you like", ['utility', 'finance', 'everyday'],
 accent='#16a34a', width='440px',
 css=""".amt{font-size:1.8rem;font-weight:600}.tips{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}.tips button{padding:10px 0}.tips button.on{background:var(--accent);color:#fff;border-color:transparent}
.f{display:grid;gap:16px}.ppl{display:flex;align-items:center;gap:12px}.ppl button{width:46px;height:46px;padding:0;border-radius:50%;font-size:1.3rem}.ppl output{font-size:1.4rem;font-weight:600;min-width:2ch;text-align:center}
.res{margin-top:16px;background:var(--accent);color:#fff;border:0}.res .line{display:flex;justify-content:space-between;padding:6px 0;opacity:.9}.res .each{font-size:2.4rem;font-weight:700;line-height:1.1}
.ck{display:flex;align-items:center;gap:10px;margin:0;color:var(--text);font-size:.95rem}.ck input{width:20px;height:20px;accent-color:var(--accent)}""",
 body="""<div class="card f"><div><label for="bill">Bill amount</label><input id="bill" class="amt" inputmode="decimal" placeholder="0.00"></div>
<div><label>Tip</label><div class="tips" id="tips"><button data-p="0">0%</button><button data-p="10">10%</button><button data-p="15">15%</button><button data-p="18" class="on">18%</button><button data-p="20">20%</button></div><input id="custom" inputmode="decimal" placeholder="Custom tip %" style="margin-top:8px"></div>
<div><label>People</label><div class="ppl"><button id="minus" aria-label="Fewer people">−</button><output id="n">2</output><button id="plus" aria-label="More people">+</button></div></div>
<label class="ck"><input type="checkbox" id="round">Round each share up</label></div>
<div class="card res" aria-live="polite"><div style="opacity:.85">Each person pays</div><div class="each" id="each">0.00</div><div style="margin-top:12px"><div class="line"><span>Tip</span><b id="tip">0.00</b></div><div class="line"><span>Total</span><b id="tot">0.00</b></div></div></div>""",
 js=r"""
const $=id=>document.getElementById(id);let pct=18,n=2;const money=v=>v.toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2});
function calc(){const b=parseFloat(($('bill').value||'0').replace(',','.'))||0;const c=parseFloat($('custom').value);const p=isNaN(c)?pct:c;const tip=b*p/100,tot=b+tip;let each=tot/n;if($('round').checked)each=Math.ceil(each);
 $('tip').textContent=money(tip);$('tot').textContent=money($('round').checked?each*n:tot);$('each').textContent=money(each);$('n').textContent=n}
$('tips').onclick=e=>{const b=e.target.closest('[data-p]');if(!b)return;pct=+b.dataset.p;$('custom').value='';document.querySelectorAll('#tips button').forEach(x=>x.classList.toggle('on',x===b));calc()};
$('custom').oninput=()=>{document.querySelectorAll('#tips button').forEach(x=>x.classList.toggle('on',false));calc()};
$('minus').onclick=()=>{n=Math.max(1,n-1);calc()};$('plus').onclick=()=>{n=Math.min(100,n+1);calc()};['bill','round'].forEach(id=>$(id).addEventListener('input',calc));calc();""")

# ---------------------------------------------------------------- 10. Word counter
app('wordcount', 'Word Counter', '🔤', 'Count words, characters and sentences, with reading time and top keywords.',
 "Paste or type your text to see live stats.\n\n- Words, characters (with and without spaces), sentences and paragraphs\n- Reading and speaking time\n- Most used keywords\n- Handy limits for tweets, meta descriptions and essays\n- Your text stays on your device", ['utility', 'writing', 'seo'],
 accent='#db2777', width='860px',
 css=""".wrap{display:grid;grid-template-columns:1fr 280px;gap:16px}textarea{min-height:52vh;resize:vertical;line-height:1.65;font-size:1.02rem;background:var(--card)}
.stats{display:grid;grid-template-columns:1fr 1fr;gap:10px}.stat{background:var(--soft);border-radius:14px;padding:12px}.stat b{display:block;font-size:1.5rem;font-variant-numeric:tabular-nums}.stat span{font-size:.8rem;color:var(--dim)}
.kw{margin-top:14px}.kw h2,.lim h2{font-size:.85rem;color:var(--dim);font-weight:500;margin:0 0 8px}.kw div{display:flex;justify-content:space-between;padding:5px 0;font-size:.93rem}
.lim{margin-top:14px}.lim div{margin-bottom:10px;font-size:.88rem}.lim .b{height:6px;border-radius:9px;background:var(--soft);margin-top:4px;overflow:hidden}.lim i{display:block;height:100%;background:var(--accent)}.lim .over i{background:#e5484d}
.tools{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}.tools button{padding:7px 12px;font-size:.85rem}
@media (max-width:760px){.wrap{grid-template-columns:1fr}textarea{min-height:36vh}}""",
 body="""<div class="wrap"><div><textarea id="t" placeholder="Start typing or paste your text here…" aria-label="Your text"></textarea>
<div class="tools"><button id="copy">Copy</button><button id="upper">UPPERCASE</button><button id="lower">lowercase</button><button id="title">Title Case</button><button id="clear">Clear</button></div></div>
<aside><div class="card"><div class="stats" aria-live="polite"><div class="stat"><b id="w">0</b><span>Words</span></div><div class="stat"><b id="c">0</b><span>Characters</span></div><div class="stat"><b id="cn">0</b><span>No spaces</span></div><div class="stat"><b id="s">0</b><span>Sentences</span></div><div class="stat"><b id="p">0</b><span>Paragraphs</span></div><div class="stat"><b id="r">0 min</b><span>Reading time</span></div></div>
<div class="lim" id="lim"></div><div class="kw" id="kw"></div></div></aside></div>""",
 js=r"""
const $=id=>document.getElementById(id);const STOP=new Set('a an and are as at be but by for from has have he her his i if in into is it its me my no not of on or our she so than that the their them then there they this to too up us was we were what when which who will with you your'.split(' '));
const LIM=[['Tweet / X post',280,'c'],['Meta description',160,'c'],['Instagram caption',2200,'c'],['500-word essay',500,'w']];
const esc=s=>s.replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
function upd(){const t=$('t').value;localStorage.setItem('wc.text',t);const words=t.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)||[];
 $('w').textContent=words.length.toLocaleString();$('c').textContent=t.length.toLocaleString();$('cn').textContent=t.replace(/\s/g,'').length.toLocaleString();
 $('s').textContent=(t.match(/[^.!?…]+[.!?…]+(\s|$)/g)||(t.trim()?[t]:[])).length;$('p').textContent=t.split(/\n\s*\n/).filter(x=>x.trim()).length;
 const m=words.length/238;$('r').textContent=m<1?Math.ceil(m*60)+' sec':Math.round(m)+' min';
 const f={};words.forEach(w=>{w=w.toLowerCase();if(w.length>2&&!STOP.has(w))f[w]=(f[w]||0)+1});const top=Object.entries(f).sort((a,b)=>b[1]-a[1]).slice(0,6);
 $('kw').innerHTML=top.length?'<h2>Top keywords</h2>'+top.map(([w,n])=>`<div><span>${esc(w)}</span><b>${n}</b></div>`).join(''):'';
 $('lim').innerHTML='<h2>Limits</h2>'+LIM.map(([l,max,k])=>{const v=k==='c'?t.length:words.length;return `<div class="${v>max?'over':''}">${l} <span class="muted">${v}/${max}</span><div class="b"><i style="width:${Math.min(100,v/max*100)}%"></i></div></div>`}).join('')}
$('t').value=localStorage.getItem('wc.text')||'';$('t').oninput=upd;
const set=v=>{$('t').value=v;upd()};$('upper').onclick=()=>set($('t').value.toUpperCase());$('lower').onclick=()=>set($('t').value.toLowerCase());
$('title').onclick=()=>set($('t').value.toLowerCase().replace(/(^|\s)(\p{L})/gu,(m,a,b)=>a+b.toUpperCase()));$('clear').onclick=()=>{if(!$('t').value||confirm('Clear all text?'))set('')};
$('copy').onclick=async()=>{try{await navigator.clipboard.writeText($('t').value);toast('Copied')}catch{toast('Select the text and copy it')}};upd();""")

json.dump(APPS, open(os.path.join(HERE, 'apps.json'), 'w'), indent=1, ensure_ascii=False)
print('built', len(APPS), 'apps:', ', '.join(a['slug'] for a in APPS))
