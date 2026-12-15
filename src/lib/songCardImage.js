import { artworkUrl } from './cover.js';
const loadImage = url => new Promise(resolve => {
  const img = new Image(); img.crossOrigin='anonymous';
  const t=setTimeout(()=>resolve(null),6000);
  img.onload=()=>{clearTimeout(t);resolve(img);}; img.onerror=()=>{clearTimeout(t);resolve(null);}; img.src=url;
});
function cover(ctx, image, x,y,w,h){
  if(!image) return;
  const ratio=Math.max(w/image.naturalWidth, h/image.naturalHeight);
  const sw=w/ratio, sh=h/ratio;
  ctx.drawImage(image,(image.naturalWidth-sw)/2,(image.naturalHeight-sh)/2,sw,sh,x,y,w,h);
}
const blobOf = canvas => new Promise((res,rej)=> canvas.toBlob(b=> b?res(b):rej(new Error('Gambar kartu lagu belum bisa dibuat. Silakan coba lagi.')),'image/png'));
export async function renderSongCardImage({ track, size='story' }) {
  await document.fonts?.ready;
  const W=1080, H=size==='square'?1080:1920;
  const canvas=document.createElement('canvas'); canvas.width=W; canvas.height=H;
  const ctx=canvas.getContext('2d'); if(!ctx) throw new Error('Perangkat ini belum mendukung pembuatan kartu gambar.');
  const artUrl=track?.artwork?artworkUrl(track.artwork):null;
  const artImg=artUrl?await loadImage(artUrl):null;

  // Background - soft blurred cover, minimal
  if(artImg){
    ctx.save(); ctx.filter='blur(28px) brightness(0.75) saturate(0.9)'; cover(ctx, artImg, -80,-80,W+160,H+160); ctx.restore();
  } else {
    const g=ctx.createLinearGradient(0,0,0,H); g.addColorStop(0,'#7a1f1a'); g.addColorStop(1,'#2b0d0d'); ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
  }
  // subtle dark overlay
  ctx.fillStyle='rgba(20,6,6,0.35)'; ctx.fillRect(0,0,W,H);

  // City silhouette bottom (simple)
  ctx.fillStyle='rgba(10,4,4,0.55)';
  ctx.beginPath(); ctx.moveTo(0,H*0.88);
  const city = [0,40, 80,28, 140,45, 200,20, 280,38, 360,18, 440,42, 520,12, 620,35, 740,22, 860,40, 960,15, W,32, W,H, 0,H];
  for(let i=0;i<city.length;i+=2) ctx.lineTo(city[i], H - city[i+1]*2 - 20);
  ctx.lineTo(W,H); ctx.lineTo(0,H); ctx.closePath(); ctx.fill();

  // LIQUID GLASS card behind central content (album + title + controls)
  if (size !== 'square') {
    const gx = 40, gy = 220, gw = W-80, gh = 980;
    // glass base
    const ggrad = ctx.createLinearGradient(gx, gy, gx+gw, gy+gh);
    ggrad.addColorStop(0,'rgba(255,255,255,0.16)');
    ggrad.addColorStop(0.5,'rgba(255,255,255,0.07)');
    ggrad.addColorStop(1,'rgba(255,255,255,0.04)');
    ctx.save();
    ctx.shadowColor='rgba(0,0,0,0.30)'; ctx.shadowBlur=30; ctx.shadowOffsetY=16;
    ctx.fillStyle=ggrad; ctx.strokeStyle='rgba(255,255,255,0.28)'; ctx.lineWidth=1.4;
    ctx.beginPath(); ctx.roundRect(gx, gy, gw, gh, 32); ctx.fill(); ctx.stroke();
    ctx.restore();
    // top highlight for liquid glass
    ctx.fillStyle='rgba(255,255,255,0.12)'; ctx.beginPath(); ctx.roundRect(gx+1, gy+1, gw-2, 70, [32,32,0,0]); ctx.fill();
    // inner border
    ctx.strokeStyle='rgba(255,255,255,0.10)'; ctx.lineWidth=1;
    ctx.beginPath(); ctx.roundRect(gx+1.5, gy+1.5, gw-3, gh-3, 31); ctx.stroke();
  }

  // Album + vinyl centered
  const artS = size==='square'?360:420;
  const artX = (W-artS)/2 - 86;
  const artY = size==='square'? 150 : 280;
  const vinylR = artS*0.88/2;
  const vinylCX = artX + artS + 22, vinylCY = artY + artS/2;

  // vinyl disc minimal (no neon glow)
  ctx.fillStyle='#111'; ctx.beginPath(); ctx.arc(vinylCX, vinylCY, vinylR, 0, Math.PI*2); ctx.fill();
  // grooves subtle
  ctx.strokeStyle='rgba(255,255,255,0.06)'; ctx.lineWidth=1;
  for(let r=vinylR-10;r>34;r-=12){ ctx.beginPath(); ctx.arc(vinylCX, vinylCY, r, 0, Math.PI*2); ctx.stroke(); }
  ctx.fillStyle='#c02a1a'; ctx.beginPath(); ctx.arc(vinylCX, vinylCY, 28, 0, Math.PI*2); ctx.fill();
  ctx.fillStyle='#fff'; ctx.beginPath(); ctx.arc(vinylCX, vinylCY, 6, 0, Math.PI*2); ctx.fill();

  // thin orbit lines minimal
  ctx.strokeStyle='rgba(255,255,255,0.18)'; ctx.lineWidth=1.2;
  ctx.beginPath(); ctx.ellipse(W/2, artY+artS/2+12, 420, 160, -0.12, 0, Math.PI*2); ctx.stroke();

  // album art
  ctx.save();
  ctx.shadowColor='rgba(0,0,0,0.25)'; ctx.shadowBlur=20; ctx.shadowOffsetY=10;
  ctx.beginPath(); ctx.roundRect(artX, artY, artS, artS, 24); ctx.clip();
  if(artImg) cover(ctx, artImg, artX, artY, artS, artS); else { ctx.fillStyle='#e8ddd0'; ctx.fillRect(artX, artY, artS, artS); }
  ctx.restore();
  ctx.strokeStyle='rgba(255,255,255,0.18)'; ctx.lineWidth=1; ctx.beginPath(); ctx.roundRect(artX, artY, artS, artS, 24); ctx.stroke();

  // Title + artist below album - minimal, no neon
  const titleY = artY + artS + 62;
  let title = String(track?.title||'Dinda');
  let artist = String(track?.artist||'MASDO');
  ctx.textAlign='left'; ctx.textBaseline='alphabetic';
  ctx.fillStyle='white'; ctx.font='800 64px Inter, system-ui, sans-serif';
  // Handle long title: split max 2 lines
  const maxW = 720;
  const words = title.split(' ');
  if(ctx.measureText(title).width > maxW && words.length>1){
    const half=Math.ceil(words.length/2);
    ctx.fillText(words.slice(0,half).join(' '), 96, titleY);
    ctx.fillText(words.slice(half).join(' '), 96, titleY+58);
    ctx.fillStyle='rgba(255,235,200,0.85)'; ctx.font='600 28px Inter, system-ui'; ctx.fillText(artist.toUpperCase(), 96, titleY+102);
  } else {
    ctx.fillText(title, 96, titleY);
    ctx.fillStyle='rgba(255,235,200,0.85)'; ctx.font='600 28px Inter, system-ui'; ctx.fillText(artist.toUpperCase(), 96, titleY+44);
  }

  // heart button right of title
  const heartX = W - 110, heartY = titleY - 22;
  ctx.fillStyle='rgba(255,255,255,0.14)'; ctx.strokeStyle='rgba(255,255,255,0.28)';
  ctx.beginPath(); ctx.arc(heartX, heartY, 32, 0, Math.PI*2); ctx.fill(); ctx.stroke();
  ctx.fillStyle='white'; ctx.textAlign='center'; ctx.font='28px system-ui'; ctx.fillText('+', heartX, heartY+10);

  // waveform minimal
  const waveY = titleY + 110;
  const bars = [4,10,16,8,20,14,24,9,18,22,12,26,7,15,21,9,19,13,23,15,9,19,24,11,16,26,8,13,18,27];
  const bw=6, gap=9; let wx = 96;
  bars.forEach(h=>{
    const bh = (h/26)*48; const y = waveY + (48-bh)/2;
    ctx.fillStyle='rgba(255,255,255,0.92)'; ctx.beginPath(); if(ctx.roundRect) ctx.roundRect(wx,y,bw,bh,3); else ctx.fillRect(wx,y,bw,bh); ctx.fill();
    wx+=bw+gap;
  });

  // progress bar minimal
  const progY = waveY + 96;
  const progX=96, progW=W-192, progH=4;
  ctx.fillStyle='rgba(255,255,255,0.22)'; ctx.beginPath(); ctx.roundRect(progX, progY, progW, progH, 999); ctx.fill();
  const fillW = progW*0.42;
  ctx.fillStyle='#e84a3a'; ctx.beginPath(); ctx.roundRect(progX, progY, fillW, progH, 999); ctx.fill();
  // handle
  ctx.fillStyle='white'; ctx.strokeStyle='#e84a3a'; ctx.lineWidth=2;
  ctx.beginPath(); ctx.arc(progX+fillW, progY+progH/2, 9, 0, Math.PI*2); ctx.fill(); ctx.stroke();
  // times
  ctx.fillStyle='rgba(255,255,255,0.72)'; ctx.font='500 18px Inter, system-ui'; ctx.textAlign='left';
  ctx.fillText('1:42', progX, progY+28); ctx.textAlign='right'; ctx.fillText('-2:17', progX+progW, progY+28);

  // controls minimal - 5 icons, no neon glow
  const ctrlY = progY + 88;
  const icons = ['SHUF','PREV','PAUSE','NEXT','REP'];
  const cx = W/2;
  // spacing
  const positions = [-220,-110,0,110,220];
  icons.forEach((ic,i)=>{
    const x = cx + positions[i];
    const isPlay = i===2;
    if(isPlay){
      ctx.fillStyle='#e84a3a'; ctx.beginPath(); ctx.arc(x, ctrlY, 38, 0, Math.PI*2); ctx.fill();
      ctx.fillStyle='white'; ctx.font='700 28px system-ui'; ctx.textAlign='center'; ctx.fillText('II', x, ctrlY+10);
    } else {
      ctx.fillStyle='rgba(255,255,255,0.88)'; ctx.font='600 26px system-ui'; ctx.textAlign='center';
      ctx.fillText(ic, x, ctrlY+10);
    }
  });

  // bottom mini pill - liquid glass style
  const pillY = H - 120, pillX=56, pillW=W-112, pillH=68;
  ctx.fillStyle='rgba(255,255,255,0.13)'; ctx.strokeStyle='rgba(255,255,255,0.24)';
  ctx.lineWidth=1.2;
  ctx.beginPath(); ctx.roundRect(pillX, pillY, pillW, pillH, 999); ctx.fill(); ctx.stroke();
  // pill highlight
  ctx.fillStyle='rgba(255,255,255,0.08)'; ctx.beginPath(); ctx.roundRect(pillX+1, pillY+1, pillW-2, 24, [999,999,0,0]); ctx.fill();
  // logo inside pill - pakai logo baru
  try {
    const pillLogo = await loadImage("/icons/zutify-logo.png");
    if (pillLogo) {
      ctx.save(); ctx.beginPath(); ctx.arc(pillX+34, pillY+pillH/2, 20, 0, Math.PI*2); ctx.clip();
      ctx.drawImage(pillLogo, pillX+14, pillY+pillH/2-20, 40, 40);
      ctx.restore();
    } else throw new Error('no');
  } catch {
    ctx.fillStyle='#e84a3a'; ctx.beginPath(); ctx.arc(pillX+34, pillY+pillH/2, 20, 0, Math.PI*2); ctx.fill();
    ctx.fillStyle='white'; ctx.font='14px system-ui'; ctx.textAlign='center'; ctx.fillText('|||', pillX+34, pillY+pillH/2+5);
  }
  // text: Zutify Music Player
  ctx.fillStyle='white'; ctx.textAlign='left'; ctx.font='700 20px Inter, system-ui'; ctx.fillText('Zutify', pillX+68, pillY+26);
  ctx.fillStyle='rgba(255,255,255,0.62)'; ctx.font='400 16px Inter, system-ui'; ctx.fillText('Music Player', pillX+68, pillY+46);
  // arrow up right
  ctx.fillStyle='rgba(255,255,255,0.72)'; ctx.font='20px system-ui'; ctx.textAlign='right';
  ctx.fillText('^', pillX+pillW-28, pillY+pillH/2+7);

  // logo Zutify pakai image baru
  try {
    const logoImg2 = await loadImage("/icons/zutify-logo.png");
    if (logoImg2) {
      const lw2=44, lh2=44; const logoY2 = H - 42;
      ctx.save(); ctx.shadowColor='rgba(0,0,0,0.35)'; ctx.shadowBlur=8;
      ctx.drawImage(logoImg2, 14, logoY2 - lh2/2, lw2, lh2); ctx.restore();
      ctx.fillStyle='white'; ctx.textAlign='left'; ctx.font='700 13px Inter, system-ui';
      ctx.fillText('Zutify', 62, logoY2+5);
    }
  } catch {}

return { blob: await blobOf(canvas), width:W, height:H };
}
