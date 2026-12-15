// Story layout and poster renderer adapted from the user's monochrome HTML.
import shell from './recapShell.html?raw';
import css from '../styles/recap-monochrome.css?raw';
import { artworkUrl } from '../lib/cover.js';
import { formatHeardTime } from '../lib/chartScale.js';

const recapTime = seconds => { const total=Math.floor(Math.max(0,Number(seconds)||0));if(total<3600)return formatHeardTime(total);const h=Math.floor(total/3600),m=Math.floor(total%3600/60);return `${h} jam${m ? ` ${m} menit` : ''}`; };
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function mountRecap(root, summary, periodLabel, onClose) {
  root.innerHTML = '';
  const style = document.createElement('style');style.textContent = css;root.append(style);
  const box = document.createElement('div');box.innerHTML = shell;root.append(box);
  const $=id=>root.getElementById(id);
  const songs=summary.topSongs.slice(0,20).map((t,i)=>[String(t.title||'Lagu tanpa judul'),String(t.artist||'Artis tidak diketahui'),i,Math.max(0,Math.floor(t.plays||0)),recapTime(t.seconds),Math.max(0,t.seconds||0)]);
  const covers=summary.topSongs.slice(0,20).map(t=>{const s=artworkUrl(t.artwork); try {const u=new URL(s,location.href);return ['https:','http:','blob:','data:'].includes(u.protocol)?s:'/assets/music-cover.svg';}catch{return '/assets/music-cover.svg'}});
  const fallback='/assets/music-cover.svg';
  root.querySelectorAll('[data-cover]').forEach(img=>img.src=covers[Number(img.dataset.cover)]||fallback);
  root.querySelectorAll('.period-text').forEach(el=>el.textContent=periodLabel);
  $('period-label').textContent=periodLabel.toUpperCase();
  const start=$('start'),story=$('story'),slide=$('slide'),pause=$('pause'),bars=root.querySelector('.bar-row'),bg=$('bg'),startBtn=$('startBtn');
  if(!songs.length){startBtn.disabled=true;start.querySelector('p').textContent='Belum ada waktu dengar pada periode ini. Putar lagu dulu untuk membuat rekap.';}
  const count=Math.min(3,songs.length), ranks=Array.from({length:count},(_,i)=>count-i);
  const artistStats=(()=>{const m=new Map();songs.forEach(s=>{if(!s[1]||s[1]==='Artis tidak diketahui')return;const a=m.get(s[1])||{name:s[1],plays:0,tracks:0,top:'',topPlays:-1,cover:s[2]};a.plays+=s[3];a.tracks++;if(s[3]>a.topPlays)Object.assign(a,{top:s[0],topPlays:s[3],cover:s[2]});m.set(s[1],a)});const arr=[...m.values()].sort((a,b)=>b.plays-a.plays||b.tracks-a.tracks),max=arr[0]?.plays||1;arr.forEach(a=>a.share=Math.max(6,Math.round(a.plays/max*100)));return arr})();
  const totalPlays=summary.totalPlays, hours=summary.totalSeconds/60;
  const AUTO=count+2, LAST=AUTO+1, TOTAL=LAST+1,duration=6500;
  let index=0,elapsed=0,playing=true,last=0,run=false,dataTimer=0,frame=0,coverOpened=false,posterReady=false,posterMode='cover',posterTheme=null,disposed=false;
  bars.innerHTML=Array.from({length:TOTAL},()=>'<span class="bar"><i></i></span>').join('');
  const image=i=>escapeHtml(covers[i]||fallback);
  const coverSlide=()=>`<div class="cover-slide"><button type="button" class="cover-art" aria-label="Buka dompet dan keluarkan foto lagu" aria-expanded="false"><div class="glow"></div>${[1,2,0].map((n,i)=>covers[n]?`<img class="polaroid ${['left','right','center'][i]}" src="${image(n)}" alt="">`:'').join('')}<div class="wallet"><div class="idle"><span class="tap">♫</span>KETUK UNTUK MEMBUKA</div><div class="rows">${songs.slice(0,3).map((s,i)=>`<div class="row"><i>${i+1}</i><div><b>${escapeHtml(s[0])}</b><span>${escapeHtml(s[1])}</span></div><em>${s[3]}×</em></div>`).join('')}</div></div></button><h1 class="cover-title">STORY MUSIC</h1><span class="year">${escapeHtml(periodLabel)}</span><div class="hint cover-hint">Ketuk dompet atau ruang kosong ✨</div></div>`;
  const trackSlide=rank=>{const s=songs[rank-1];return `<div class="track-slide"><div class="track-top"><span class="rank-small">LAGU TERFAVORITMU</span><span class="rank-big">${String(rank).padStart(2,'0')} / ${String(count).padStart(2,'0')}</span></div><div class="album-wrap"><img src="${image(s[2])}" alt=""><span class="rank-badge">#${rank}</span></div><h2 class="track-title">${escapeHtml(s[0])}</h2><p class="track-artist">${escapeHtml(s[1])}</p><div class="stats"><span>TOTAL WAKTU<br>DIDENGARKAN</span><strong>${escapeHtml(s[4])}</strong></div><div class="hint">Lagu #${rank} dari ${count} teratas</div></div>`};
  const artistSlide=()=>`<div class="artist-slide"><div class="list-overline">ARTIS FAVORITMU</div><h2>Nama yang<br>paling sering.</h2><p class="list-intro">Berdasarkan lagu teratas di ${escapeHtml(periodLabel)}.</p><ol class="artist-list">${artistStats.slice(0,3).map((a,i)=>`<li class="artist-row r${i+1}" style="--w:${a.share}%"><span class="artist-idx">ARTIS #${i+1}</span><div class="artist-name">${escapeHtml(a.name)}</div><div class="artist-meta"><b>${a.plays}×</b> diputar · ${a.tracks} lagu di daftar · teratas “${escapeHtml(a.top)}”</div><i class="artist-bar"><i></i></i></li>`).join('')||'<li class="artist-meta">Belum ada data artis.</li>'}</ol><div class="hint">Dari lagu dalam rekap ini</div></div>`;
  const listSlide=()=>`<div class="list-slide"><div class="list-overline">PUTAR ULANG CERITAMU</div><h2>20 lagu<br>teratasmu.</h2><p class="list-intro">Lagu yang paling sering didengarkan · ${escapeHtml(periodLabel)}.</p>${songs.map((s,i)=>`<div class="list-item${i<3?' top':''}" style="--i:${i};--w:${Math.round(s[3]/(songs[0][3]||1)*100)}%"><span class="list-rank">${String(i+1).padStart(2,'0')}</span><img src="${image(s[2])}" alt=""><div class="list-meta"><b>${escapeHtml(s[0])}</b><span>${escapeHtml(s[1])}</span></div><div class="list-count">${s[3]} kali<small>didengar</small></div><i class="fill"></i></div>`).join('')}<p class="end-note">Terima kasih sudah mendengarkan ♫<br>Menampilkan ${songs.length} lagu yang tersedia.</p><div class="list-actions"><button class="primary" data-action="restart">Putar ulang rekap ↺</button><button class="ghost" data-action="poster">Bikin poster ↧</button></div></div>`;
  const posterSlide=()=>`<div class="poster-slide"><div class="list-overline">POSTER REKAP</div><h2>Musikmu,<br>satu gambar.</h2><div class="poster-frame"><canvas id="posterCanvas" width="1080" height="1920" aria-label="Pratinjau poster rekap musik"></canvas></div><div class="poster-modes" role="group" aria-label="Sumber warna poster"><button class="mode${posterMode==='cover'?' on':''}" data-action="cover" aria-pressed="${posterMode==='cover'}">Ikut warna sampul</button><button class="mode${posterMode==='mono'?' on':''}" data-action="mono" aria-pressed="${posterMode==='mono'}">Monokrom</button></div><div class="poster-actions"><button class="primary" id="posterDl" data-action="download" disabled>Menyiapkan poster…</button><button class="ghost" data-action="list">← Kembali</button></div><p class="poster-note" id="posterNote">Poster digambar langsung di perangkatmu · PNG 1080×1920.</p></div>`;
  function render(){slide.scrollTop=0;slide.className='slide';void slide.offsetWidth;clearTimeout(dataTimer);const builders=[coverSlide,...ranks.map(r=>()=>trackSlide(r)),artistSlide,listSlide,posterSlide];slide.innerHTML=builders[index]();const idx=index>=1&&index<=count?ranks[index-1]-1:index===count+1?(artistStats[0]?.cover||0):0;bg.style.backgroundImage=`url(${JSON.stringify(covers[idx]||fallback)})`;pause.classList.toggle('hidden',index>=AUTO);
    if(index===0){const wallet=slide.querySelector('.cover-art'),hint=slide.querySelector('.cover-hint');slide.querySelector('.cover-slide').addEventListener('click',()=>{if(coverOpened)return;coverOpened=true;elapsed=0;last=0;wallet.classList.add('is-open');wallet.setAttribute('aria-expanded','true');hint.textContent='';dataTimer=setTimeout(()=>{wallet.classList.add('is-data');hint.textContent='Cerita musikmu';},1900)});}
    slide.querySelectorAll('img').forEach(img=>img.addEventListener('error',()=>{if(!img.src.endsWith(fallback))img.src=fallback},{once:true}));
    if(index===LAST){posterReady=false;buildPoster().catch(()=>{const note=$('posterNote');if(note)note.textContent='Poster belum dapat dibuat. Coba lagi.'})}paint();}
  function paint(){root.querySelectorAll('.bar i').forEach((el,n)=>el.style.width=(n<index?100:n===index?(index>=AUTO?100:Math.min(100,elapsed/duration*100)):0)+'%')}
  function go(i){index=Math.max(0,Math.min(LAST,i));if(index===0)coverOpened=false;elapsed=0;last=0;render()}
  function syncPause(){pause.textContent=playing?'Ⅱ':'▶';pause.setAttribute('aria-label',playing?'Jeda rekap':'Lanjutkan rekap');}
  startBtn.onclick=()=>{start.classList.add('hidden');story.classList.remove('hidden');playing=true;run=true;go(0);syncPause();cancelAnimationFrame(frame);frame=requestAnimationFrame(tick)};
  $('close').onclick=onClose;$('startClose').onclick=onClose;pause.onclick=()=>{playing=!playing;last=0;syncPause()};
  slide.addEventListener('click',e=>{const action=e.target.closest('[data-action]')?.dataset.action;if(action==='restart'){go(0);playing=true;syncPause()}else if(action==='poster')go(LAST);else if(action==='list')go(AUTO);else if(action==='cover'||action==='mono'){posterMode=action;render()}else if(action==='download')savePoster()});
  function tick(t){if(!run)return;if(playing&&index<AUTO&&(index!==0||coverOpened)){if(last)elapsed+=Math.min(t-last,200);if(elapsed>=duration)go(index+1);paint()}last=t;frame=requestAnimationFrame(tick)}
  const visibility=()=>{last=0};const keys=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();onClose()}else if(e.key==='Tab'){const nodes=[...root.querySelectorAll('button:not(:disabled)')].filter(n=>n.getClientRects().length);const active=root.activeElement;if(!nodes.length)return;if(e.shiftKey&&(active===nodes[0]||!nodes.includes(active))){e.preventDefault();nodes.at(-1).focus()}else if(!e.shiftKey&&(active===nodes.at(-1)||!nodes.includes(active))){e.preventDefault();nodes[0].focus()}}else if(run&&e.key==='ArrowRight')go(index+1);else if(run&&e.key==='ArrowLeft')go(index-1)};
  document.addEventListener('visibilitychange',visibility);window.addEventListener('keydown',keys,true);
                                                                                      
const F='Inter,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif';
const PW=1080,PH=1920,PAD=88;

                                      
function rgb2hsl(r,g,b){r/=255;g/=255;b/=255;const mx=Math.max(r,g,b),mn=Math.min(r,g,b),l=(mx+mn)/2;let h=0,s=0;const d=mx-mn;
  if(d){s=l>.5?d/(2-mx-mn):d/(mx+mn);h=mx===r?(g-b)/d+(g<b?6:0):mx===g?(b-r)/d+2:(r-g)/d+4;h*=60}return[h,s,l]}
function hsl2rgb(h,s,l){h=(((h%360)+360)%360)/360;const q=l<.5?l*(1+s):l+s-l*s,p=2*l-q,f=t=>{t=(t+1)%1;
  return t<1/6?p+(q-p)*6*t:t<1/2?q:t<2/3?p+(q-p)*(2/3-t)*6:p};return[Math.round(f(h+1/3)*255),Math.round(f(h)*255),Math.round(f(h-1/3)*255)]}
const hex=v=>'#'+v.map(n=>Math.max(0,Math.min(255,Math.round(n))).toString(16).padStart(2,'0')).join('');
const rgba=(c,a)=>`rgba(${c[0]},${c[1]},${c[2]},${a})`;
const MONO_RGB=[214,214,214];
const monoTheme=()=>({name:'monokrom',rgb:MONO_RGB,accent:'#d6d6d6',ink:'#d6d6d6',bg:'#0a0a0a',glow:.10,share:1});

                                                                   
function themeFromImage(im){
  if(!im)return monoTheme();
  try{
    const sc=document.createElement('canvas');sc.width=sc.height=48;
    const sx=sc.getContext&&sc.getContext('2d');if(!sx)return monoTheme();
    sx.drawImage(im,0,0,48,48);
    const d=sx.getImageData(0,0,48,48).data;
    const n=12,cnt=new Array(n).fill(0),cx=new Array(n).fill(0),cy=new Array(n).fill(0),ss=new Array(n).fill(0),ls=new Array(n).fill(0);
    for(let i=0;i<d.length;i+=4){
      const[h,s,l]=rgb2hsl(d[i],d[i+1],d[i+2]);
      if(s<.13||l<.12||l>.92)continue;                                                             
      const b=Math.min(n-1,Math.floor((h%360)/(360/n)));
      cnt[b]++;ss[b]+=s;ls[b]+=l;
      cx[b]+=Math.cos(h*Math.PI/180)*s;cy[b]+=Math.sin(h*Math.PI/180)*s;                               
    }
    const tot=cnt.reduce((a,v)=>a+v,0);if(!tot)return monoTheme();
    let bi=0;for(let i=1;i<n;i++)if(cnt[i]>cnt[bi])bi=i;
    const h=Math.atan2(cy[bi],cx[bi])*180/Math.PI;
    const s=Math.min(.62,Math.max(.24,ss[bi]/cnt[bi]*1.1)),l=Math.min(.66,Math.max(.52,ls[bi]/cnt[bi]));
    const share=cnt[bi]/tot,rgb=hsl2rgb(h,s,l);
    return{
      name:Math.round((h+360)%360)+'°',
      rgb,
      accent:hex(rgb),
      ink:hex(hsl2rgb(h,Math.min(.42,s*.62),.82)),                                                     
      bg:hex(hsl2rgb(h,Math.min(.55,Math.max(.12,s)),.055)),                                                    
      glow:.18+Math.min(.20,share*.22),                                                               
      share:Math.max(.25,Math.min(1,share*1.8))
    };
  }catch(e){return monoTheme()}
}

                                       
const loadImg=src=>new Promise(res=>{                                                                       
  const im=new Image();let done=false;const fin=v=>{if(done)return;done=true;res(v)};
  im.crossOrigin='anonymous';im.onload=()=>fin(im);im.onerror=()=>fin(null);setTimeout(()=>fin(null),4000);im.src=src;
});
function rr(ctx,x,y,w,h,r){ctx.beginPath();
  if(typeof ctx.roundRect==='function')ctx.roundRect(x,y,w,h,r);
  else{const k=Math.min(r,w/2,h/2);ctx.moveTo(x+k,y);ctx.arcTo(x+w,y,x+w,y+h,k);ctx.arcTo(x+w,y+h,x,y+h,k);ctx.arcTo(x,y+h,x,y,k);ctx.arcTo(x,y,x+w,y,k);ctx.closePath()}}
function sw(ctx,t,sp){let w=0;for(const ch of t)w+=ctx.measureText(ch).width+sp;return w-sp}
function spaced(ctx,t,x,y,sp,align){if(align==='right')x-=sw(ctx,t,sp);let cx=x;for(const ch of t){ctx.fillText(ch,cx,y);cx+=ctx.measureText(ch).width+sp}return x}
function spacedFit(ctx,t,x,y,sp,maxW,align){
  let s=sp;while(s>0&&sw(ctx,t,s)>maxW)s-=1;
  let out=t;while(out.length>1&&sw(ctx,out+'…',s)>maxW)out=out.slice(0,-1);
  if(out!==t)out=out.replace(/\s+$/,'')+'…';
  return spaced(ctx,out,x,y,s,align);
}
function clipText(ctx,t,maxW){if(ctx.measureText(t).width<=maxW)return t;let s=t;
  while(s.length>1&&ctx.measureText(s+'…').width>maxW)s=s.slice(0,-1);return s.replace(/\s+$/,'')+'…'}
function wrapText(ctx,t,maxW){const out=[];let line='';for(const w of String(t).split(' ')){const test=line?line+' '+w:w;
  if(ctx.measureText(test).width>maxW&&line){out.push(line);line=w}else line=test}if(line)out.push(line);return out}
function right(ctx,t,x,y){ctx.fillText(t,x-ctx.measureText(t).width,y)}
function glassCard(ctx,x,y,w,h,r,th){                                                         
  ctx.fillStyle='rgba(255,255,255,.055)';rr(ctx,x,y,w,h,r);ctx.fill();
  if(th.rgb!==MONO_RGB||th.glow>0){ctx.fillStyle=rgba(th.rgb,.06);rr(ctx,x,y,w,h,r);ctx.fill()}
  const sh=ctx.createLinearGradient(x,y,x+w*.6,y+h);
  sh.addColorStop(0,'rgba(255,255,255,.12)');sh.addColorStop(.45,'rgba(255,255,255,.02)');sh.addColorStop(1,rgba(th.rgb,.10));
  ctx.fillStyle=sh;rr(ctx,x,y,w,h,r);ctx.fill();
  ctx.strokeStyle='rgba(255,255,255,.14)';ctx.lineWidth=1.5;rr(ctx,x,y,w,h,r);ctx.stroke();
}
function blob(ctx,x,y,r,th,a){
  const g=ctx.createRadialGradient(x,y,0,x,y,r);
  g.addColorStop(0,rgba(th.rgb,th.glow*a));g.addColorStop(.55,rgba(th.rgb,th.glow*a*.4));g.addColorStop(1,rgba(th.rgb,0));
  ctx.fillStyle=g;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
}
function pic(ctx,im,x,y,s,r){ctx.save();rr(ctx,x,y,s,s,r);ctx.clip();
  if(im){ctx.drawImage(im,x,y,s,s)}else{ctx.fillStyle='#1a1a1a';ctx.fillRect(x,y,s,s)}
  ctx.restore();ctx.strokeStyle='rgba(255,255,255,.16)';ctx.lineWidth=1;rr(ctx,x,y,s,s,r);ctx.stroke()}
function playsMark(ctx,n,x,y,size,th){                                                     
  const times='×',ts=Math.round(size*.52);
  ctx.font='800 '+size+'px '+F;const nw=ctx.measureText(String(n)).width;
  ctx.fillStyle='#f5f5f5';ctx.fillText(String(n),x-nw-ts-4,y);
  ctx.font='600 '+ts+'px '+F;ctx.fillStyle=th.ink;ctx.fillText(times,x-ts,y);
  return nw+ts+4;
}
function waveIcon(ctx,x,y,th){
  const hs=[13,25,38,21,11];
  hs.forEach((h,i)=>{ctx.fillStyle=i===2?th.accent:'rgba(245,245,245,.55)';rr(ctx,x+i*11,y-h/2,6,h,3);ctx.fill()});
}

                                                                                            
const L={
  head:{y:118},pill:{x:PW-PAD,y:86,h:56},
  t1:{size:118,baseline:246},t2:{baseline:368},rule:{y:414,w:100},
  hero:{x:60,y:452,w:PW-120,h:324,pad:24,cover:228},
  sec:{y:846},
  row:{top:892,h:104,n:5,dot:60,x:88},
  artist:{x:60,y:1424,w:PW-120,h:196},
  stats:{label:1700,value:1756,div0:1672,div1:1772},
  foot:{y:1858}
};
L.hero.text=L.hero.x+L.hero.pad+L.hero.cover+56;
L.hero.iw=L.hero.x+L.hero.w-L.hero.text-L.hero.pad;
L.hero.divX=L.hero.x+L.hero.pad+L.hero.cover+28;
L.row.textX=L.row.x+L.row.dot+38;

async function buildPoster(){
  const c=$('posterCanvas'),btn=$('posterDl'),note=$('posterNote');
  let ctx=null;try{ctx=c&&c.getContext?c.getContext('2d'):null}catch(e){ctx=null}
  if(!ctx){
    posterReady=false;
    if(btn)btn.textContent='Coba buka file ini di browser';
    if(note)note.textContent='Canvas tidak didukung di tampilan ini — buka file HTML-nya langsung di browser untuk mengunduh poster.';
    return;
  }
  const imgs=await Promise.all(songs.slice(0,3).map(s=>loadImg(covers[s[2]])));
  if(disposed || $('posterCanvas')!==c) return;
  const th=posterMode==='mono'?monoTheme():themeFromImage(imgs[0]);
  posterTheme=th;

  ctx.textBaseline='alphabetic';ctx.textAlign='left';
  ctx.fillStyle=th.bg;ctx.fillRect(0,0,PW,PH);
  if(posterMode==='cover'){ctx.fillStyle=rgba(th.rgb,.055);ctx.fillRect(0,0,PW,PH)}                            
  blob(ctx,PW-60,L.head.y+150,560,th,.72);                                                   
  blob(ctx,PW-40,1180,460,th,.55);
  blob(ctx,40,PH-180,520,th,.75);
  const vg=ctx.createLinearGradient(0,PH-420,0,PH);
  vg.addColorStop(0,rgba(th.rgb,0));vg.addColorStop(1,'rgba(0,0,0,.45)');
  ctx.fillStyle=vg;ctx.fillRect(0,PH-420,PW,420);

              
  ctx.fillStyle='rgba(245,245,245,.82)';ctx.font='700 22px '+F;
  spacedFit(ctx,'STORY MUSIC · '+periodLabel.toUpperCase(),PAD,L.head.y,10,520);
  ctx.font='700 20px '+F;const pillTxt='MUSIC RECAP',pillW=sw(ctx,pillTxt,7)+52;
  ctx.fillStyle='rgba(8,9,12,.55)';rr(ctx,PW-PAD-pillW,L.pill.y,pillW,L.pill.h,L.pill.h/2);ctx.fill();
  ctx.strokeStyle='rgba(255,255,255,.22)';ctx.lineWidth=1.5;rr(ctx,PW-PAD-pillW,L.pill.y,pillW,L.pill.h,L.pill.h/2);ctx.stroke();
  ctx.fillStyle='#f2f2f2';spaced(ctx,pillTxt,PW-PAD-pillW+26,L.pill.y+36,7);

                                            
  ctx.fillStyle='#f5f5f5';ctx.font='800 '+L.t1.size+'px '+F;
  ctx.fillText(clipText(ctx,'Musikmu',PW-PAD*2),PAD,L.t1.baseline);
  const l2='Dalam',l3='Nada.';
  ctx.fillText(l2,PAD,L.t2.baseline);
  const w2=ctx.measureText(l2+' ').width;
  ctx.fillStyle=th.ink;ctx.fillText(clipText(ctx,l3,PW-PAD*2-w2),PAD+w2,L.t2.baseline);
  ctx.fillStyle=rgba(th.rgb,.9);ctx.fillRect(PAD,L.rule.y,L.rule.w,4);

                             
  const H=L.hero;
  glassCard(ctx,H.x,H.y,H.w,H.h,30,th);
  pic(ctx,imgs[0],H.x+H.pad,H.y+(H.h-H.cover)/2,H.cover,18);
  ctx.strokeStyle='rgba(255,255,255,.12)';ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(H.divX,H.y+40);ctx.lineTo(H.divX,H.y+H.h-40);ctx.stroke();
  const ix=H.text,iw=H.iw;
  ctx.fillStyle='rgba(220,220,220,.85)';ctx.font='700 19px '+F;spacedFit(ctx,'LAGU TERFAVORITMU',ix,H.y+82,8,iw);
  ctx.fillStyle='#f5f5f5';ctx.font='800 46px '+F;
  const tl=wrapText(ctx,songs[0][0],iw).slice(0,2);
  tl.forEach((l,i)=>ctx.fillText(l,ix,H.y+140+i*50));
  ctx.fillStyle='#949494';ctx.font='400 25px '+F;
  ctx.fillText(clipText(ctx,songs[0][1],iw),ix,H.y+140+(tl.length-1)*50+34);
  ctx.fillStyle='rgba(148,148,148,.9)';ctx.font='700 17px '+F;
  spacedFit(ctx,'TOTAL PUTAR',ix,H.y+H.h-84,7,iw);
  playsMark(ctx,songs[0][3],ix+iw,H.y+H.h-30,54,th);

                      
  ctx.fillStyle='#f0f0f0';ctx.font='700 24px '+F;
  const secLbl='5 LAGU TERATAS';
  spaced(ctx,secLbl,PAD,L.sec.y,10);
  ctx.strokeStyle='rgba(255,255,255,.16)';ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(PAD+sw(ctx,secLbl,10)+28,L.sec.y-8);ctx.lineTo(PW-PAD,L.sec.y-8);ctx.stroke();
  songs.slice(0,L.row.n).forEach((s,i)=>{
    const ry=L.row.top+i*L.row.h,cy=ry+L.row.dot/2;
    ctx.fillStyle='rgba(255,255,255,.07)';ctx.beginPath();ctx.arc(L.row.x+L.row.dot/2,cy,L.row.dot/2,0,Math.PI*2);ctx.fill();
    ctx.strokeStyle=i===0?rgba(th.rgb,.55):'rgba(255,255,255,.14)';ctx.lineWidth=i===0?2:1.2;
    ctx.beginPath();ctx.arc(L.row.x+L.row.dot/2,cy,L.row.dot/2,0,Math.PI*2);ctx.stroke();
    ctx.fillStyle=i===0?th.ink:'rgba(232,232,232,.9)';ctx.font='800 26px '+F;
    ctx.textAlign='center';ctx.fillText(String(i+1),L.row.x+L.row.dot/2,cy+9);ctx.textAlign='left';
    const tw=PW-PAD-L.row.textX-120;
    ctx.fillStyle='#f5f5f5';ctx.font='800 33px '+F;ctx.fillText(clipText(ctx,s[0],tw),L.row.textX,ry+40);
    ctx.fillStyle='#949494';ctx.font='400 23px '+F;ctx.fillText(clipText(ctx,s[1],tw),L.row.textX,ry+72);
    playsMark(ctx,s[3],PW-PAD,ry+56,33,th);
  });

                           
  const A=L.artist;
  glassCard(ctx,A.x,A.y,A.w,A.h,28,th);
  ctx.fillStyle='rgba(220,220,220,.85)';ctx.font='700 19px '+F;spacedFit(ctx,'ARTIS FAVORITMU',A.x+52,A.y+58,8,420);
  const big=artistStats[0] || {name:'Belum ada artis'};
  ctx.fillStyle='#f5f5f5';ctx.font='800 72px '+F;
  ctx.fillText(clipText(ctx,big.name,PW-PAD-(A.x+52)-360),A.x+52,A.y+146);
  ctx.fillStyle=rgba(th.rgb,.85);ctx.fillRect(A.x+52,A.y+162,120,3);
  const mx=A.x+A.w-52,divX=mx-320;
  ctx.strokeStyle='rgba(255,255,255,.12)';ctx.lineWidth=1;
  ctx.beginPath();ctx.moveTo(divX,A.y+40);ctx.lineTo(divX,A.y+A.h-40);ctx.stroke();
  ctx.fillStyle='rgba(148,148,148,.9)';ctx.font='700 17px '+F;spaced(ctx,'3 TERATAS',divX+34,A.y+58,7);
  artistStats.slice(0,3).forEach((a,i)=>{
    const y=A.y+104+i*34;
    ctx.fillStyle=i===0?'#f5f5f5':'rgba(200,200,200,.85)';ctx.font=(i===0?'700 ':'400 ')+'23px '+F;
    ctx.fillText(clipText(ctx,a.name,mx-(divX+34)-90),divX+34,y);
    ctx.font='700 23px '+F;ctx.fillStyle='#f5f5f5';right(ctx,a.plays+'×',mx,y);
  });

                 
  const cols=[['TOTAL PUTAR',totalPlays+'×'],['WAKTU DENGAR',Math.floor(hours/60)+' jam'],['JUMLAH ARTIS',summary.topArtists.length+' nama']];
  const colW=(PW-PAD*2)/3;
  ctx.strokeStyle='rgba(255,255,255,.16)';ctx.lineWidth=1;
  [1,2].forEach(i=>{const x=PAD+i*colW;ctx.beginPath();ctx.moveTo(x,L.stats.div0);ctx.lineTo(x,L.stats.div1);ctx.stroke()});
  cols.forEach((col,i)=>{
    const cxp=PAD+i*colW+colW/2;
    ctx.fillStyle='rgba(168,168,172,.95)';ctx.font='700 17px '+F;
    const lw=sw(ctx,col[0],7);
    spaced(ctx,col[0],cxp-lw/2,L.stats.label,7);
    ctx.fillStyle='#f5f5f5';ctx.font='800 42px '+F;ctx.textAlign='center';
    ctx.fillText(clipText(ctx,col[1],colW-24),cxp,L.stats.value);ctx.textAlign='left';
  });

            
  waveIcon(ctx,PAD,L.foot.y-8,th);
  ctx.fillStyle='rgba(148,148,148,.85)';ctx.font='700 19px '+F;
  spaced(ctx,'Zutify',PW-PAD,L.foot.y,8,'right');

  posterReady=true;
  if(btn){btn.disabled=false;btn.textContent='Unduh poster PNG ↧'}
  if(note)note.textContent=posterMode==='cover'
    ? `Palet diambil dari sampul “${songs[0][0]}” → ${th.accent} (${th.name}). PNG 1080×1920.`
    : 'Mode monokrom · PNG 1080×1920. Ganti ke “Ikut warna sampul” biar poster ikut warna foto.';
}
function savePoster(){
  const c=$('posterCanvas'),note=$('posterNote'),NAME='zutify-rekap.png';
  if(!c||!posterReady)return;
  const fire=(href,revoke)=>{
    try{
      const a=document.createElement('a');
      a.download=NAME;a.href=href;document.body.appendChild(a);a.click();a.remove();
      if(revoke)setTimeout(()=>URL.revokeObjectURL(href),4000);
      if(note)note.textContent='Poster tersimpan di folder unduhan kamu ♫';
    }catch(err){
      if(note)note.textContent='Browser menolak menyimpan file — klik kanan posternya lalu “Simpan gambar sebagai…”.';
    }
  };
  const fallback=()=>fire(c.toDataURL('image/png'),false);
  if(typeof c.toBlob!=='function')return fallback();
  let done=false;
  const guard=setTimeout(()=>{if(done)return;done=true;fallback()},1500);                                  
  try{
    c.toBlob(b=>{
      if(done)return;done=true;clearTimeout(guard);
      if(b&&typeof URL!=='undefined'&&URL.createObjectURL)fire(URL.createObjectURL(b),true);
      else fallback();
    },'image/png');
  }catch(err){clearTimeout(guard);if(!done){done=true;fallback()}}
}
  return ()=>{disposed=true;run=false;cancelAnimationFrame(frame);clearTimeout(dataTimer);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('keydown',keys,true);root.innerHTML='';};
}
