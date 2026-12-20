'use strict';
{
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const MODES=[
 {id:'clean',n:'Clean',d:'Removes ums and repeats, fixes punctuation. Keeps your words.',p:'Clean up this dictated text: remove filler words (um, uh, like, you know), false starts and repetitions, fix punctuation, capitalization and obvious mis-hearings. Keep the speaker\'s wording, tone and meaning. If the speaker corrects themselves ("no wait, I mean…"), keep only the correction.'},
 {id:'email',n:'Email',d:'Polished, friendly and professional, with paragraphs.',p:'Turn this dictated text into a polished, friendly, professional email body. Use short paragraphs. Keep every fact and request. Do not invent a subject, names or a signature that were not said.'},
 {id:'chat',n:'Chat',d:'Short and casual for Slack, Discord or texts.',p:'Turn this dictated text into a short, casual chat message for Slack or a text. Lowercase is fine, no greeting or sign-off, keep it brief and natural.'},
 {id:'prompt',n:'AI prompt',d:'Clear, structured instructions for Claude Code, Cursor or ChatGPT.',p:'Turn this dictated text into a clear, well-structured prompt for an AI coding assistant. Keep every requirement, file name and technical term exactly. Use short paragraphs or a numbered list of steps where it helps. Do not add requirements that were not said.'},
 {id:'notes',n:'Notes',d:'Bullet points you can scan later.',p:'Turn this dictated text into concise bullet-point notes using "- " bullets. Keep every fact, number, name and action item.'},
 {id:'custom',n:'Custom',d:'Your own instructions, below.',p:''},
 {id:'raw',n:'Raw',d:'Exactly what the engine heard. No AI.',p:''}];
const isWin=()=>plat==='win32';
let D=null,sample=null,dict=null,plat='',dir='',full=false,engineOk=false,regKey='',keyOk=false;
let st={cfg:{engine:'groq',localCmd:'whisper-cli -m "%USERPROFILE%\\whisper\\ggml-base.en.bin" -f "{file}" -nt -np',hotkey:'CmdOrCtrl+Shift+Space',holdKeys:['ControlLeft','AltLeft'],mic:'',mode:'clean',autoPaste:true,aiClean:true,notify:false,custom:'Write like a confident founder: short sentences, no fluff.',wake:'Voxa',lang:'auto',tplPhrase:'ceci est un template',hands:true},hist:[],dict:[{from:'claude code',to:'Claude Code'},{from:'n eight n',to:'n8n'},{from:'go high level',to:'GoHighLevel'}],snips:[{trigger:'my booking link',text:'You can grab a time that works for you here: https://cal.com/your-link'}]};
let phase='idle',t0=0,rec=null,liveTxt='',finals='';

/* ---------- storage ---------- */
let saveT;
function save(){clearTimeout(saveT);saveT=setTimeout(async()=>{const j=JSON.stringify(st);
 if(full){try{await D.store.save(j);return}catch(e){console.error(e)}}
 try{localStorage.setItem('voxa',j)}catch{}},250)}
async function load(){let j=null;
 if(full){try{j=await D.store.load()}catch{}}
 if(!j){try{j=localStorage.getItem('voxa')}catch{}}
 if(j){try{const o=JSON.parse(j);st={...st,...o,cfg:{...st.cfg,...o.cfg}}}catch{}}}

/* ---------- UI ---------- */
$('#nav').onclick=e=>{const b=e.target.closest('button');if(!b)return;$$('#nav button').forEach(x=>x.setAttribute('aria-current',x===b));$$('.view').forEach(v=>v.classList.toggle('on',v.id==='v-'+b.dataset.v));if(b.dataset.v==='history')renderHist()};
function words(s){return (s.trim().match(/\S+/g)||[]).length}
function weekStart(){const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-((d.getDay()+6)%7));return d.getTime()}
const LIM={h:7200,d:28800};
function fmtDur(ms){const m=Math.ceil(ms/60000);return m>=60?Math.floor(m/60)+'h '+(m%60)+'m':m+'m'}
function renderUsage(){const now=Date.now();st.use=(st.use||[]).filter(u=>u.t>now-864e5);
 for(const [k,w,id] of [['h',36e5,'uh'],['d',864e5,'ud'],['h',36e5,'sh'],['d',864e5,'sd']]){const a=st.use.filter(u=>u.t>now-w);const used=a.reduce((x,u)=>x+u.secs,0);const pct=Math.min(100,used/LIM[k]*100);
  const bar=$('#'+id+'Bar');bar.style.width=pct+'%';bar.classList.toggle('hi',pct>=80);
  const fmt=x=>x>=60?(x/60).toFixed(1)+' min':Math.round(x)+' s';
  $('#'+id+'Txt').textContent=fmt(used)+' / '+fmt(LIM[k])+(a.length?' · frees up in '+fmtDur(a[0].t+w-now):'')}}
setInterval(()=>{try{renderUsage()}catch{}},30000);
function renderStats(){renderUsage();
 {const d0=new Date();d0.setHours(0,0,0,0);const td=st.hist.filter(h=>h.t>=d0.getTime()),wk=st.hist.filter(h=>h.t>=weekStart());const mins=a=>{const m=a.reduce((x,h)=>x+h.secs,0)/60;return m<10?m.toFixed(1):Math.round(m)};
  const u=$('#ustats');if(u)u.innerHTML=[[td.length,'dictations today'],[td.reduce((x,h)=>x+h.words,0),'words today'],[mins(td)+' min','talked today'],[wk.reduce((x,h)=>x+h.words,0),'words this week'],[st.hist.reduce((x,h)=>x+h.words,0),'words all time']].map(([a,b])=>`<div><b>${a}</b><span>${b}</span></div>`).join('')}const ws=weekStart(),wk=st.hist.filter(h=>h.t>=ws);const w=wk.reduce((a,h)=>a+h.words,0);
 const tw=st.hist.reduce((a,h)=>a+h.rw,0),ts=st.hist.reduce((a,h)=>a+h.secs,0);
 $('#sWords').textContent=w.toLocaleString();$('#sWpm').textContent=ts>3?Math.round(tw/(ts/60)):0;
 const saved=Math.max(0,st.hist.reduce((a,h)=>a+h.words/40-h.secs/60,0));$('#sSaved').textContent=saved>=60?(saved/60).toFixed(1)+'h':Math.round(saved)+'m';
 $('#sCount').textContent=st.hist.length}
function when(t){const d=new Date(t);return d.toLocaleDateString(undefined,{month:'short',day:'numeric'})+' · '+d.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})}
function entryHTML(h){const m=MODES.find(x=>x.id===h.mode);return `<div class="entry"><p>${esc(h.out)}</p><div class="acts"><button data-copy="${h.t}">Copy</button><button data-del="${h.t}" aria-label="Delete">✕</button></div><div class="meta">${esc(when(h.t))} · ${esc(m?m.n:h.mode)} · ${h.words} words · ${h.secs.toFixed(1)}s</div></div>`}
function renderRecent(){const r=st.hist.slice(0,4);$('#recent').innerHTML=r.length?r.map(entryHTML).join(''):'<div class="empty">Nothing yet. Your first dictation shows up here.</div>';renderStats()}
function renderHist(){const q=$('#q').value.toLowerCase();const r=st.hist.filter(h=>!q||h.out.toLowerCase().includes(q)||h.raw.toLowerCase().includes(q));$('#hist').innerHTML=r.length?r.map(entryHTML).join(''):'<div class="empty">'+(q?'No matches.':'No history yet.')+'</div>'}
$('#q').oninput=renderHist;
document.addEventListener('click',async e=>{const c=e.target.closest('[data-copy]'),d=e.target.closest('[data-del]');
 if(c){const h=st.hist.find(x=>x.t==c.dataset.copy);try{await navigator.clipboard.writeText(h.out);c.textContent='Copied'}catch{c.textContent='Select & copy'}setTimeout(()=>c.textContent='Copy',1400)}
 if(d){st.hist=st.hist.filter(x=>x.t!=d.dataset.del);save();renderRecent();renderHist()}});
function renderChips(){$('#chips').innerHTML=MODES.map(m=>`<button class="chip" data-mode="${m.id}" aria-pressed="${st.cfg.mode===m.id}">${m.n}</button>`).join('');
 $('#modes').innerHTML=MODES.map(m=>`<button class="mode" data-mode="${m.id}" aria-pressed="${st.cfg.mode===m.id}"><b>${m.n}</b><span>${m.d}</span></button>`).join('')}
document.addEventListener('click',e=>{const b=e.target.closest('[data-mode]');if(!b)return;st.cfg.mode=b.dataset.mode;save();renderChips();setTray()});
function renderRows(){
 $('#dictRows').innerHTML=st.dict.map((d,i)=>`<div class="row"><input value="${esc(d.from)}" data-d="${i}" data-k="from"><input value="${esc(d.to)}" data-d="${i}" data-k="to"><button data-dx="${i}">Remove</button></div>`).join('')||'<div class="empty">No words yet.</div>';
 $('#snipRows').innerHTML=st.snips.map((d,i)=>`<div class="row"><input value="${esc(d.trigger)}" data-s="${i}" data-k="trigger"><input value="${esc(d.text)}" data-s="${i}" data-k="text"><button data-sx="${i}">Remove</button></div>`).join('')||'<div class="empty">No snippets yet.</div>'}
document.addEventListener('change',e=>{const t=e.target;if(t.dataset.d){st.dict[t.dataset.d][t.dataset.k]=t.value;save()}if(t.dataset.s){let v=t.value;if(t.dataset.k==='trigger'){v=T.cleanTrigger(v);if(!v){toast('A trigger needs at least 2 characters, with a letter or digit.');t.value=st.snips[t.dataset.s].trigger;return}t.value=v}st.snips[t.dataset.s][t.dataset.k]=v;save()}});
document.addEventListener('click',e=>{const a=e.target.closest('[data-dx]'),b=e.target.closest('[data-sx]');if(a){st.dict.splice(+a.dataset.dx,1);save();renderRows()}if(b){st.snips.splice(+b.dataset.sx,1);save();renderRows()}});
$('#dictAdd').onsubmit=e=>{e.preventDefault();st.dict.unshift({from:$('#dFrom').value.trim(),to:$('#dTo').value.trim()});$('#dFrom').value=$('#dTo').value='';save();renderRows()};
$('#snipAdd').onsubmit=e=>{e.preventDefault();const tg=T.cleanTrigger($('#sTrig').value);if(!tg)return toast('A trigger needs at least 2 characters, with a letter or digit.');st.snips.unshift({trigger:tg,text:$('#sText').value});$('#sTrig').value=$('#sText').value='';save();renderRows()};
function bindSettings(){const c=st.cfg;
 for(const k of ['engine','lang','wake'])$('#'+k).value=c[k];$('#localCmd').value=c.localCmd;bindKey();
 $('#customTxt').value=c.custom;$('#tplPhrase').value=c.tplPhrase||'';$('#autoPaste').checked=c.autoPaste;$('#aiClean').checked=c.aiClean;$('#notify').checked=c.notify;$('#hands').checked=c.hands!==false;$('#wakeEx').textContent=c.wake;
 $('#tplPhrase').onchange=()=>{const v=$('#tplPhrase').value.replace(/\s+/g,' ').trim();if(v.length<5){toast('The template phrase needs at least 5 characters.');$('#tplPhrase').value=c.tplPhrase;return}c.tplPhrase=v;save()};
 for(const k of ['engine','lang','wake'])$('#'+k).onchange=()=>{c[k]=$('#'+k).value.trim();save();$('#wakeEx').textContent=c.wake;status()};
 $('#groqKey').onchange=async()=>{const v=$('#groqKey').value.trim();if(!v)return;if(!D)return toast('Needs the desktop app.');
  try{await D.secret.set(v);keyOk=true;toast('Groq key saved.')}catch(e){toast(e.message)}bindKey();status()};
 $('#localCmd').onchange=async()=>{if(!D)return toast('Needs the desktop app.');try{const r=await D.localCmd.set($('#localCmd').value);if(r.cmd!==$('#localCmd').value.trim())toast('Command not changed.');c.localCmd=r.cmd}catch(e){toast(e.message)}$('#localCmd').value=c.localCmd;status()};
 $('#customTxt').onchange=()=>{c.custom=$('#customTxt').value;save()};
 for(const k of ['autoPaste','aiClean','notify'])$('#'+k).onchange=()=>{c[k]=$('#'+k).checked;save()};$('#hands').onchange=()=>{c.hands=$('#hands').checked;save();startWatcher()}
 // Start with Windows: the OS setting is the source of truth, not the saved config.
 const as=$('#autostart');
 if(D)D.autostart.get().then(a=>{as.checked=a.enabled;as.disabled=!a.available;as.parentElement.title=a.available?'':'Available in the installed app (not with npm start).'}).catch(()=>{});
 else as.disabled=true;
 as.onchange=async()=>{try{as.checked=(await D.autostart.set(as.checked)).enabled}catch(e){as.checked=!as.checked;toast(e.message)}};
 $('#micSel').onchange=()=>{c.mic=$('#micSel').value;save();startWatcher()};$('#micRef').onclick=()=>startWatcher();renderMics()}

function bindKey(){const k=$('#groqKey');k.value='';k.placeholder=keyOk?'Saved. Paste a new key to replace it.':'gsk_…'}

/* ---------- status / banner ---------- */
function status(){const c=st.cfg;let ok=false,lbl='';
 if(c.engine==='builtin'){ok=!!dict;lbl=ok?'Claude dictation':'Built-in dictation unavailable here'}
 else if(!D){ok=false;lbl='Install the desktop app'}
 else if(!full){ok=false;lbl='Needs desktop access'}
 else if(c.engine==='groq'){ok=keyOk;lbl=ok?'Groq Whisper':'Add a Groq key'}
 else{ok=!!c.localCmd;lbl='Local Whisper'}
 engineOk=ok;$('#engDot').classList.toggle('on',ok);$('#engLbl').textContent=lbl;
 $('#keyLbl').textContent=watcher?(wReady?'Hold '+st.cfg.holdKeys.map(keyName).join(' + '):'Starting key listener…'):full&&isWin()?'Key listener not running':regKey?'Hotkey '+regKey.replace('CmdOrCtrl',isWin()?'Ctrl':'Cmd'):'';
 banner()}
function banner(){const b=$('#banner'),c=st.cfg;let h='';
 if(!D&&c.engine!=='builtin'){h=`<div class="banner"><p><b>Voxa lives on your desktop.</b> Install it as an app so it can listen from any program and paste where your cursor is. Until then you can try it here with Claude's built-in dictation.</p><button id="bInstall">Install as app</button><button id="bTry" style="background:none;color:inherit">Try it here</button></div>`}
 else if(D&&!full){h=`<div class="banner"><p><b>One step left.</b> Allow desktop access so Voxa can record, transcribe, and paste into other apps, and use a global hotkey.</p><button id="bPerm">Allow access</button></div>`}
 else if(!engineOk&&c.engine==='groq'){h=`<div class="banner"><p><b>Add your free Groq key</b> to turn on fast cloud transcription, or switch to Local Whisper in Settings.</p><button id="bSet">Open Settings</button></div>`}
 b.innerHTML=h;
 $('#bInstall')&&($('#bInstall').onclick=()=>toast('Download Voxa for Windows from its GitHub releases page.'));
 $('#bTry')&&($('#bTry').onclick=()=>{c.engine='builtin';save();bindSettings();status()});
 $('#bPerm')&&($('#bPerm').onclick=grant);
 $('#bSet')&&($('#bSet').onclick=()=>$('[data-v=settings]').click())}
function toast(m){log(m);setState(phase==='idle'?'Ready to listen':$('#state').textContent);$('#live').textContent=m}
function setState(s){$('#state').textContent=s}

/* ---------- waveform ---------- */
const cv=$('#wave');let an=null,raf=0;
function draw(){const W=cv.clientWidth,H=cv.clientHeight,dpr=devicePixelRatio||1;cv.width=W*dpr;cv.height=H*dpr;const g=cv.getContext('2d');g.scale(dpr,dpr);g.clearRect(0,0,W,H);
 const n=Math.max(16,Math.floor(W/7));let data=null;if(an){data=new Uint8Array(an.fftSize);an.getByteTimeDomainData(data)}
 for(let i=0;i<n;i++){let v=.04;if(data){let s=0;const a=Math.floor(i*data.length/n),z=Math.floor((i+1)*data.length/n);for(let j=a;j<z;j++)s=Math.max(s,Math.abs(data[j]-128)/128);v=Math.max(.04,Math.min(1,s*2.4))}
  else if(phase==='rec'){v=.12+.35*Math.abs(Math.sin(Date.now()/180+i*.6))}else if(phase==='busy'){v=.08+.1*Math.abs(Math.sin(Date.now()/300-i*.3))}
  const h=v*H;g.fillStyle=phase==='rec'?'#ff2e93':phase==='busy'?'#ff8cc6':'#5a3d4d';g.fillRect(i*7,(H-h)/2,4,h)}
 if(phase!=='idle')raf=requestAnimationFrame(draw)}
new ResizeObserver(()=>{if(phase==='idle')draw()}).observe(cv);

/* ---------- recording (desktop: mic → WAV) ---------- */
const LOG=[];function log(m){LOG.unshift(new Date().toLocaleTimeString()+'  '+String(m).trim());LOG.length=Math.min(LOG.length,40);const d=$('#dbg');if(d)d.textContent=LOG.join('\n')}
let overlay=null;
function flag(v){if(full&&isWin())D.overlay.state(v).catch(()=>{})}
async function startOverlay(){if(!full||!isWin())return;try{await D.overlay.start()}catch(e){log('overlay failed: '+e.message)}}
const VK={ControlLeft:0xA2,ControlRight:0xA3,AltLeft:0xA4,AltRight:0xA5,ShiftLeft:0xA0,ShiftRight:0xA1,MetaLeft:0x5B,MetaRight:0x5C,Space:0x20,CapsLock:0x14,Tab:9,Enter:13,NumpadEnter:13,Backspace:8,Delete:0x2E,Insert:0x2D,Home:0x24,End:0x23,PageUp:0x21,PageDown:0x22,ArrowLeft:0x25,ArrowUp:0x26,ArrowRight:0x27,ArrowDown:0x28,ScrollLock:0x91,Pause:0x13,NumLock:0x90,ContextMenu:0x5D,Semicolon:0xBA,Equal:0xBB,Comma:0xBC,Minus:0xBD,Period:0xBE,Slash:0xBF,Backquote:0xC0,BracketLeft:0xDB,Backslash:0xDC,BracketRight:0xDD,Quote:0xDE,NumpadMultiply:0x6A,NumpadAdd:0x6B,NumpadSubtract:0x6D,NumpadDecimal:0x6E,NumpadDivide:0x6F};
function vkOf(c){if(VK[c])return VK[c];let m;if(m=/^F(\d+)$/.exec(c))return 0x6F+ +m[1];if(m=/^Key([A-Z])$/.exec(c))return m[1].charCodeAt(0);if(m=/^Digit(\d)$/.exec(c))return 0x30+ +m[1];if(m=/^Numpad(\d)$/.exec(c))return 0x60+ +m[1];return 0}
const KN={BracketLeft:'[',BracketRight:']',Semicolon:';',Quote:"'",Comma:',',Period:'.',Slash:'/',Backslash:'\\',Minus:'-',Equal:'=',Backquote:'`'};
function keyName(c){const m=/^(Control|Alt|Shift|Meta)(Left|Right)$/.exec(c);if(m)return m[2]+' '+(m[1]==='Meta'?'Win':m[1]==='Control'?'Ctrl':m[1]);return KN[c]||c.replace(/^(Key|Digit)/,'')}
function showKey(){const b=$('#keyCap');if(b)b.textContent=st.cfg.holdKeys.map(keyName).join(' + ')}
const isModCode=c=>/^(Control|Alt|Shift|Meta)(Left|Right)$/.test(c);
$('#keyCap').onclick=()=>{watcher=null;wReady=false;D&&D.watcher.stop().catch(()=>{});
 const b=$('#keyCap'),down=new Set();b.textContent='Press your key now…';b.focus();let done=false;
 const end=ok=>{if(done)return;done=true;removeEventListener('keydown',onD,true);removeEventListener('keyup',onU,true);
  if(ok){const ks=[...down].filter(vkOf).slice(0,3);if(ks.length){st.cfg.holdKeys=ks;save();log('talk key set to '+ks.join(' + '))}else toast("That key can't be used. Try another.")}
  startWatcher();showKey();status()};
 const onD=e=>{e.preventDefault();e.stopPropagation();if(e.repeat)return;if(e.code==='Escape'){down.clear();return end(false)}
  down.add(e.code);b.textContent=[...down].map(keyName).join(' + ');if(!isModCode(e.code))setTimeout(()=>end(true),120)};
 const onU=e=>{e.preventDefault();e.stopPropagation();if(down.size&&[...down].every(isModCode))end(true)};
 addEventListener('keydown',onD,true);addEventListener('keyup',onU,true)};
let watcher=null,wReady=false,wErr='';const holdQ=[];let holdBusy=false,keyHeld=false,contNext=false,lastOut='',recHwnd='';
async function startWatcher(){if(!full||!isWin())return;watcher=null;wReady=false;micsTmp=[];wErr='';
 const vks=st.cfg.holdKeys.map(vkOf).filter(Boolean);if(!vks.length){D.watcher.stop().catch(()=>{});return}
 try{watcher=await D.watcher.start({keys:vks,mic:st.cfg.mic||'',lock:st.cfg.hands!==false})||null}catch(e){log('cannot start key watcher: '+e.message);return}
 log('starting key watcher for '+st.cfg.holdKeys.join('+'))}
// Output of the key watcher, overlay and main process, forwarded by preload.js.
function onEvent(ev){
 if(ev.src==='main'){log(ev.data);return}
 if(ev.src==='overlay'){if(ev.type==='exit')log('overlay stopped (code '+ev.data+')');else if(ev.type!=='line')log('overlay: '+ev.data);return}
 if(ev.src!=='watcher'||ev.gen!==watcher)return;
 if(ev.type==='line')return onHold(ev.data);
 if(ev.type==='stderr'){wErr+=ev.data;log('watcher: '+ev.data);return}
 if(ev.type==='error'){log('watcher error: '+ev.data);return}
 if(ev.type==='exit'){watcher=null;wReady=false;log('key watcher stopped (code '+ev.data+')');toast('The key listener stopped. '+String(wErr).slice(0,220));status()}}
let micsTmp=[],mics=[],pendingPaste=null;
function renderMics(){const sel=$('#micSel');if(!sel)return;const cur=st.cfg.mic||'';let h='<option value="">System default</option>'+mics.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');if(cur&&!mics.includes(cur))h+=`<option value="${esc(cur)}">${esc(cur)} (not connected)</option>`;sel.innerHTML=h;sel.value=cur}
function onHold(l){if(l.startsWith('mic|')){micsTmp.push(l.split('|').slice(2).join('|'));return}
 if(l==='ready'){mics=micsTmp;renderMics();wReady=true;status();log('key watcher ready, '+mics.length+' microphones');return}
 if(l==='pasted'||l.startsWith('pasteerr')){if(pendingPaste){pendingPaste(l);pendingPaste=null}return}
 if(l.startsWith('warn')){log(l);return}if(l==='hookfail'){log('keyboard hook failed: the key will still type');return}
 if(l==='DOWN'||l.startsWith('DOWN ')){log('key down');keyHeld=true;recHwnd=l.split(' ')[1]||'';contNext=holdBusy;if(phase==='idle'){phase='rec';t0=performance.now();ui()}else log('recording while the previous dictation is processed: it will follow it');return}
 if(l.startsWith('SAVED')){log('key released');keyHeld=false;holdQ.push({src:l.split(' ')[1]||'hold',cont:contNext,hwnd:recHwnd});contNext=false;drainHold()}}
async function drainHold(){if(holdBusy)return;holdBusy=true;
 try{while(holdQ.length){const j=holdQ.shift();await holdProcess(j.src,j.cont,j.hwnd);if(keyHeld&&phase==='idle'){phase='rec';ui()}}}finally{holdBusy=false}}
async function holdProcess(src,cont,hwnd){phase='busy';ui();const t1=performance.now();
 try{const secs=await D.audioSecs(src);log('recorded '+secs.toFixed(1)+'s');
  if(secs<.4){phase='idle';ui();return}
  const raw=await transcribe({source:src,secs});log('heard in '+Math.round(performance.now()-t1)+' ms: '+raw);
  if(!raw){phase='idle';ui();toast('Heard nothing. Check your microphone.');return}
  await finish(raw,secs,t1,cont,hwnd)}
 catch(e){console.error(e);phase='idle';ui();toast('Something went wrong: '+(e.message||e))}}
async function nativeMic(){await D.recorder.start();
 return {stop:async()=>{const r=await D.recorder.stop();return {source:'native',secs:r.secs}}}}
async function micStart(){try{return await webMic()}catch(e){if(isWin()&&full){return await nativeMic()}throw e}}
async function webMic(){const s=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true}});
 const ac=new AudioContext();const src=ac.createMediaStreamSource(s);const sp=ac.createScriptProcessor(4096,1,1);const buf=[];
 sp.onaudioprocess=e=>buf.push(new Float32Array(e.inputBuffer.getChannelData(0)));
 an=ac.createAnalyser();an.fftSize=1024;src.connect(an);src.connect(sp);sp.connect(ac.destination);
 return {stop:async()=>{s.getTracks().forEach(t=>t.stop());sp.disconnect();src.disconnect();const r=ac.sampleRate;await ac.close();an=null;return toWav(buf,r)}}}
function toWav(chunks,rate){const len=chunks.reduce((a,c)=>a+c.length,0),all=new Float32Array(len);let o=0;for(const c of chunks){all.set(c,o);o+=c.length}
 const ratio=rate/16000,n=Math.floor(len/ratio),pcm=new Int16Array(n);
 for(let i=0;i<n;i++){const a=Math.floor(i*ratio),z=Math.min(len,Math.floor((i+1)*ratio));let s=0;for(let j=a;j<z;j++)s+=all[j];s/=Math.max(1,z-a);pcm[i]=Math.max(-1,Math.min(1,s))*0x7fff}
 const b=new ArrayBuffer(44+n*2),v=new DataView(b),w=(p,s)=>{for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i))};
 w(0,'RIFF');v.setUint32(4,36+n*2,true);w(8,'WAVE');w(12,'fmt ');v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,16000,true);v.setUint32(28,32000,true);v.setUint16(32,2,true);v.setUint16(34,16,true);w(36,'data');v.setUint32(40,n*2,true);
 new Uint8Array(b,44).set(new Uint8Array(pcm.buffer));return {bytes:new Uint8Array(b),secs:n/16000}}
async function transcribe(wav){const c=st.cfg;
 return D.transcribe({engine:c.engine==='local'?'local':'groq',source:wav.source||'web',bytes:wav.bytes,lang:c.lang,hint:st.dict.map(d=>d.to).join(', ')})}

/* ---------- start / stop ---------- */
async function toggle(fromClick){if(phase==='busy')return;if(phase==='rec')return stop();return start(fromClick)}
async function start(fromClick){const c=st.cfg;
 if(c.engine==='builtin'){if(!dict){toast('Built-in dictation only works inside Claude. Pick another engine in Settings.');return}
  finals='';liveTxt='';const p=dict.start();phase='rec';ui();p.catch(e=>{phase='idle';ui();toast(e?.code==='not_granted'||/not_granted/.test(e)?'Microphone access was declined.':'Could not start dictation.')});return}
 if(!engineOk){$('[data-v=settings]').click();toast('Finish engine setup first.');return}
 try{phase='rec';t0=performance.now();ui();rec=await micStart();draw()}catch(e){phase='idle';ui();toast('Microphone unavailable: '+e.message)}}
async function stop(){const c=st.cfg;phase='busy';ui();
 try{let raw='',secs=0;
  if(c.engine==='builtin'){secs=(performance.now()-t0)/1000;await dict.stop();raw=(finals+' '+liveTxt).trim()}
  else{const w=await rec.stop();rec=null;secs=w.secs;if(secs<.4){phase='idle';ui();toast('Too short — hold on a moment longer.');return}setState('Transcribing…');raw=await transcribe(w)}
  if(!raw){phase='idle';ui();toast('Heard nothing. Check your microphone.');return}
  await finish(raw,secs)}
 catch(e){console.error(e);phase='idle';ui();toast('Something went wrong: '+(e.message||e))}}

/* ---------- processing ---------- */
const T=window.VoxaText,FILL=T.FILL;
const applyDict=s=>T.applyDict(s,st.dict);
const basic=T.basic;
// After errors (rate limit, network), pause the AI clean-up for a while instead of turning it off
// until restart, and tell the user each time the basic clean-up is used instead.
const backoff=T.makeBackoff();let aiPauseShown=0;
async function groqChat(prompt,big,long){const c=st.cfg,model=big?'big':'small';
 if(c.engine!=='groq'||!full||!keyOk)return null;
 if(!backoff.ready(model)){const b=backoff.get(model);if(aiPauseShown!==b.until){aiPauseShown=b.until;toast('AI clean-up paused for '+Math.ceil((b.until-Date.now())/1000)+' s after errors ('+b.err+'). Using basic clean-up.')}return null}
 try{const t=await D.chat({big:!!big,prompt,long:!!long});backoff.ok(model);return t}
 catch(e){const b=backoff.fail(model,e.message);aiPauseShown=b.until;toast('AI clean-up failed: '+String(e.message).slice(0,140)+(b.until?' Pausing it for '+Math.round((b.until-Date.now())/1000)+' s.':' Using basic clean-up.'));throw e}}
async function ai(prompt,big,long){try{const t=await groqChat(prompt,big,long);if(t)return t}catch(e){log('fast cleanup failed: '+e.message)}
 if(!sample)return null;try{const r=await sample(prompt,{modelTier:'quick'});return r.text.trim()}catch(e){if(e?.code==='not_granted')sample=null;console.warn(e);return null}}
async function grabSelection(){if(!full)return '';try{return await D.grabSelection()}catch{return ''}}
async function grabNote(hwnd){if(!full)return null;try{const r=await D.grabSelection({all:true,hwnd:hwnd||undefined});return r&&(r.changed||(r.text&&r.hwnd))?r:null}catch(e){log('template: '+e.message);return null}}
// Windows notification: the window is usually hidden in the tray, so toasts alone would go unseen.
function notify(m){toast(m);if(full&&D.notify)D.notify(m).catch(()=>{})}
const SMART='Also: if the speaker corrects themselves ("actually", "I mean", "no wait", "scratch that"), keep only the corrected version. If they list things with number or sequence words ("one … two …", "first … second …"), format them as a numbered list with one item per line. Keep the tokens [[NL]], [[NP]] and [[S0]], [[S1]]... exactly as written.';
const NEEDAI=/\b(actually|i mean|no wait|scratch that|rather)\b|\b(one|first)\b.*\b(two|second)\b/i;
function voiceCmds(s){let enter=false;
 s=s.replace(/[\s,.]*\b(press|hit)\s+enter\b[\s.!]*$/i,()=>{enter=true;return ''});
 s=s.replace(/[\s,.]*\bnew\s+paragraph\b[\s,.]*/gi,' [[NP]] ').replace(/[\s,.]*\b(new\s+line|next\s+line)\b[\s,.]*/gi,' [[NL]] ');
 return {s:s.trim(),enter}}
function fixTokens(s){return s.replace(/\s*\[\[NP\]\]\s*/g,'\n\n').replace(/\s*\[\[NL\]\]\s*/g,'\n').replace(/(\n)([a-z])/g,(m,a,b)=>a+b.toUpperCase()).trim()}
async function finish(raw,secs,t1,cont,hwnd){const c=st.cfg;let out;const tf=performance.now();let enter=false,trail='';
 const wk=new RegExp('^\\s*(hey|ok|okay)[,]?\\s+'+c.wake.replace(/[^\w]/g,'')+'[,.!]?\\s*','i');
 if(!wk.test(raw)&&await templateStep(raw,secs,hwnd)){phase='idle';ui();return}
 if(wk.test(raw)){const ins=raw.replace(wk,'');setState('Thinking…');const sel=await grabSelection();
  out=await ai(sel?`You are a writing assistant inside a dictation app. Apply this spoken instruction to the selected text and return ONLY the rewritten text, nothing else.\nInstruction: ${ins}\nSelected text:\n"""${sel}"""`:`You are a writing assistant inside a dictation app. Do what this spoken instruction asks and return ONLY the text to insert at the cursor, nothing else (no preamble, no quotes).\nInstruction: ${ins}`,true);
  if(out==null){phase='idle';ui();toast(c.engine==='groq'?'Command Mode could not reach Groq. Check your key and try again.':'Command Mode needs the Groq engine. Pick it in Settings.');return}}
 else{const vc=voiceCmds(raw);enter=vc.enter;const sn=T.tokenizeSnips(applyDict(vc.s),st.snips);let s=sn.s;s=s.replace(/(\[\[N[PL]\]\]\s*)+$/,m=>{trail=m.includes('NP')?'\n\n':'\n';return ''});const m=MODES.find(x=>x.id===c.mode);
  if(T.onlySnips(s))out=s;
  else if(c.mode==='raw'||!c.aiClean||(c.mode==='clean'&&words(s)<7&&!NEEDAI.test(s)))out=c.mode==='raw'?s:basic(s);
  else{setState('Polishing…');const instr=c.mode==='custom'?c.custom:m.p;const terms=st.dict.map(d=>d.to).join(', ');
   out=await ai(`${instr}\nSpell these terms exactly: ${terms||'(none)'}.\nKeep any URLs or snippet text exactly as written. ${SMART}\nReturn ONLY the final text with no preamble, quotes or explanation.\nDictated text:\n"""${s}"""`,c.mode==='email'||c.mode==='custom');
   if(out==null||!T.hasAllSnips(out,sn.list))out=basic(s);out=applyDict(out)}out=T.restoreSnips(fixTokens(out),sn.list)+trail}
 if(cont)out=T.joinContinuation(lastOut,out);lastOut=out;
 const h={t:Date.now(),raw,out,words:words(out),rw:words(raw),secs,mode:c.mode};st.hist.unshift(h);st.hist=st.hist.slice(0,500);if(c.engine==='groq'){(st.use=st.use||[]).push({t:h.t,secs});st.use.sort((a,b)=>a.t-b.t)}save();renderRecent();
 if(c.autoPaste&&full){setState('Pasting…');const tp=performance.now();const ok=await paste(out);if(ok&&enter&&watcher){try{await D.watcher.enter()}catch{}}log('cleanup '+Math.round(tp-tf)+' ms, paste '+Math.round(performance.now()-tp)+' ms'+(t1?', total '+Math.round(performance.now()-t1)+' ms':''));if(c.notify&&ok)D.notification?.show({body:'Pasted '+h.words+' words'}).catch(()=>{})}
 phase='idle';ui();$('#live').textContent=out}
/* ---------- template mode ----------
   "ceci est un template" (or a variant / the phrase set in Settings) on an open note turns it on.
   Every dictation then fills the note's fields: Voxa reads the whole note (Ctrl+A, Ctrl+C), asks the AI to
   fill in what was dictated, and replaces the note, only if the same window is still in front.
   Values can follow the phrase directly. "fin du template", a fully filled note, or 10 min idle turns it off. */
const TPL_IDLE=10*60000;let tpl=null;
const tplOn=()=>!!tpl&&Date.now()<tpl.until;
async function templateStep(raw,secs,hwnd){const c=st.cfg;
 if(tpl&&!tplOn())tpl=null;
 if(tplOn()&&T.matchTemplateEnd(raw)){tpl=null;notify('Template mode off.');return true}
 const start=T.matchTemplateStart(raw,c.tplPhrase);let answers;
 if(start!==null){tpl={until:Date.now()+TPL_IDLE,hwnd:hwnd||''};answers=start;
  if(!answers){notify('Template mode on. Dictate the values, then say "fin du template".');return true}}
 else if(tplOn()){
  // The mode belongs to the window it was turned on in. Dictating elsewhere is normal dictation.
  if(tpl.hwnd&&hwnd&&hwnd!==tpl.hwnd)return false;
  answers=raw}
 else return false;
 tpl.until=Date.now()+TPL_IDLE;
 if(c.engine!=='groq'||!keyOk){tpl=null;notify('Template mode needs the Groq engine and a key.');return true}
 setState('Reading the template…');const note=await grabNote(hwnd);
 if(note&&note.changed){notify('Template not filled: you switched windows while speaking. Nothing was read or changed.');return true}
 if(!note){notify('Template not filled: could not read the note. Click inside the note and try again.');return true}
 setState('Filling the template…');
 const reply=await ai(T.templatePrompt(note.text,applyDict(answers)),true,true);
 const r=T.parseTemplateReply(reply);
 if(!r||!T.filledLooksSafe(note.text,r.note)){log('template reply rejected: '+String(reply).slice(0,300));notify('Template not filled: the AI answer did not look right. Nothing was changed.');return true}
 const h={t:Date.now(),raw,out:r.note,words:words(answers),rw:words(raw),secs,mode:'template'};st.hist.unshift(h);st.hist=st.hist.slice(0,500);
 if(c.engine==='groq'){(st.use=st.use||[]).push({t:h.t,secs});st.use.sort((a,b)=>a.t-b.t)}save();renderRecent();
 setState('Pasting…');const ok=await paste(r.note,{all:true,hwnd:note.hwnd});
 if(!ok){notify('Template not replaced: you switched windows or the paste failed. The filled note is in Voxa history.');return true}
 if(r.empty===0){tpl=null;notify('Template complete. Template mode off.')}
 else $('#live').textContent='Template mode: '+(r.empty==null?'':r.empty+' field(s) left. ')+'Say "fin du template" to stop.';
 return true}
async function paste(text,opts){try{
 if(isWin()&&watcher){const res=new Promise(r=>{pendingPaste=r;setTimeout(()=>r('timeout'),4000)});
  if(await D.watcher.paste(text,opts)){const l=await res;pendingPaste=null;if(l==='pasted'){log('pasted '+text.length+' chars');return true}
   if(/window changed/.test(l))throw new Error('you switched to another window, so nothing was replaced');log('fast paste failed ('+l+'), using fallback')}else pendingPaste=null}
 await D.paste(text,opts);log('pasted '+text.length+' chars');return true}
 catch(e){toast('Copied to history, but paste failed: '+String(e.message||e).slice(0,160));return false}}
function ui(){const t=$('#talk');t.classList.toggle('rec',phase==='rec');t.classList.toggle('busy',phase==='busy');t.setAttribute('aria-label',phase==='rec'?'Stop dictation':'Start dictation');
 setState(phase==='rec'?'Listening…':phase==='busy'?'Working…':'Ready to listen');if(phase==='rec')$('#live').textContent=st.cfg.engine==='builtin'?'…':'Keep holding while you talk. Let go to paste.';
 cancelAnimationFrame(raf);draw();setTray();flag(phase==='rec'?'rec':phase==='busy'?'busy':'idle')}
$('#talk').onclick=()=>toggle(true);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&phase==='rec'&&rec){rec.stop();rec=null;phase='idle';ui();toast('Cancelled.')}});

/* ---------- desktop wiring ---------- */
function icon(size,tray){const c=document.createElement('canvas');c.width=c.height=size;const g=c.getContext('2d'),s=size/256;
 if(tray){g.fillStyle='#000';g.beginPath();g.roundRect(96*s,40*s,64*s,120*s,32*s);g.fill();g.lineWidth=18*s;g.strokeStyle='#000';g.beginPath();g.arc(128*s,128*s,72*s,.15*Math.PI,.85*Math.PI);g.stroke();g.fillRect(119*s,196*s,18*s,40*s);return c.toDataURL('image/png')}
 g.fillStyle='#0b0a0b';g.beginPath();g.roundRect(0,0,256,256,56);g.fill();g.fillStyle='#ff2e93';g.beginPath();g.arc(128,128,78,0,7);g.fill();
 g.fillStyle='#111110';[[-36,26],[-18,48],[0,64],[18,44],[36,22]].forEach(([x,h])=>{g.beginPath();g.roundRect(128+x-6,128-h/2,12,h,6);g.fill()});return c.toDataURL('image/png')}
async function setTray(){if(!D?.tray)return;try{if((await D.permissions.state('menu-bar'))!=='granted')return;
 await D.tray.set({icon:icon(64,true),title:phase==='rec'?'● Rec':'',toolTip:phase==='rec'?'Listening — press your hotkey to finish':'Voxa · '+(MODES.find(m=>m.id===st.cfg.mode)?.n||''),
  menu:[...MODES.map(m=>({label:m.n,type:'radio',checked:st.cfg.mode===m.id,click:()=>{st.cfg.mode=m.id;save();renderChips();setTray()}})),{type:'separator'},{label:'Open Voxa',click:()=>D.window.show()}]})}catch(e){console.warn(e)}}
async function regHotkey(){if(!D?.globalShortcut)return;try{if(regKey)await D.globalShortcut.unregister(regKey);regKey='';
 if((await D.permissions.state('shortcuts'))==='denied')return status();
 const ok=await D.globalShortcut.register(st.cfg.hotkey,()=>toggle());regKey=ok?st.cfg.hotkey:'';if(!ok)toast('That hotkey is taken. Try another in Settings.')}catch(e){toast('Hotkey not set: '+e.message)}status()}
async function perms(){full=!!D;$('#perms').innerHTML=D?'<span>Desktop access: on</span>':'<span>Desktop app not installed</span>'}
async function grant(){await boot2()}
async function boot2(){try{const i=await D.info();plat=i.platform;dir=i.dataDir}catch{}await perms();
 if(full){try{$('#dirLbl').textContent='Data folder: '+dir;await load();keyOk=(await D.secret.status()).set;st.cfg.localCmd=(await D.localCmd.get()).cmd;
  bindSettings();renderChips();renderRows();renderRecent()}catch(e){console.error(e)}}
 await startWatcher();startOverlay();showKey();setTray();status()}
$('#permBtn').style.display=$('#manageBtn').style.display='none';
$('#openDir').onclick=()=>full?D.openDataDir().catch(e=>toast(e.message)):toast('Needs desktop access.');
$('#testPaste').onclick=()=>{if(!full)return toast('Needs desktop access.');toast('Click into another app — pasting in 3 seconds…');setTimeout(()=>paste('Hello from Voxa 👋'),3000)};

(async()=>{await load();bindSettings();showKey();renderChips();renderRows();renderRecent();draw();status();
 D=window.voxa||null;if(!D)return;
 D.onEvent(onEvent);
 await boot2();
 status()})();
}
