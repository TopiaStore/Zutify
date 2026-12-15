import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, FileText, Loader2, Pause, Play, SkipBack, SkipForward, X } from 'lucide-react';
import { usePlayer, usePlayerPosition } from './PlayerContext.jsx';
import { getApi } from '../lib/api.js';
import { friendlyError } from '../lib/friendlyError.js';
import { artworkUrl } from '../lib/cover.js';
import css from '../styles/compact-playlist-reference.css?raw';

const cover = track => artworkUrl(track?.artwork || '/assets/music-cover.svg');
const imageError=e=>{if(!e.currentTarget.src.endsWith('/assets/music-cover.svg'))e.currentTarget.src='/assets/music-cover.svg'};

function LyricsPanel({ track, currentTime, onClose }) {
  const [state,setState]=useState({loading:true,lines:[],type:'',error:''}),activeRef=useRef(null),closeButton=useRef(null);
  useEffect(()=>{closeButton.current?.focus({preventScroll:true})},[]);
  useEffect(()=>{const c=new AbortController();setState({loading:true,lines:[],type:'',error:''});(async()=>{try{let videoId=String(track?.videoId||'');let match=null;if(!/^[A-Za-z0-9_-]{11}$/.test(videoId)){const data=await getApi('search',{query:`${track?.title||''} ${track?.artist||''}`.trim(),type:'songs'},{signal:c.signal});match=data.result?.songs?.[0];videoId=match?.videoId||''}if(!videoId)throw new Error('Lagu tidak ditemukan untuk pencarian lirik.');const data=await getApi('lyrics',{id:videoId,title:track?.title||match?.title||'',artist:track?.artist||match?.artist||'',album:track?.album||'',duration:track?.duration||''},{signal:c.signal});if(!c.signal.aborted)setState({loading:false,lines:(data.result?.lyrics?.lines||[]).filter(l=>l&&String(l.text||'').trim()),type:data.result?.lyrics?.type||'',error:''})}catch(e){if(!c.signal.aborted)setState({loading:false,lines:[],type:'',error:friendlyError(e,'Lirik belum tersedia untuk lagu ini.')})}})();return()=>c.abort()},[track?.id,track?.videoId,track?.title,track?.artist,track?.album,track?.duration]);
  const active=useMemo(()=>{if(state.type!=='synced')return -1;let found=-1;state.lines.forEach((line,i)=>{if(line.time!=null&&Number.isFinite(Number(line.time))&&Number(line.time)<=currentTime)found=i});return found},[currentTime,state]);
  useEffect(()=>{activeRef.current?.scrollIntoView({block:'nearest',behavior:'smooth'})},[active]);
  return <section className="lyric-panel" role="dialog" aria-label="Lirik lagu"><div className="lyrics-head"><small>LIRIK LAGU</small><button ref={closeButton} type="button" onClick={onClose} aria-label="Tutup lirik"><X size={18}/></button></div><div className="lyrics-song">{track?.title} · {track?.artist}</div>{state.loading?<p className="lyrics-status" role="status">Memuat lirik…</p>:state.lines.length?<div className={`lyric-lines ${state.type!=='synced'?'unsynced':''}`}>{state.lines.map((line,i)=><p key={i} ref={i===active?activeRef:null} className={i===active?'is-active':''}>{line.text}</p>)}</div>:<p className="lyrics-status">{state.error||'Lirik belum tersedia untuk lagu ini.'}</p>}{state.type&&state.type!=='synced'&&<p className="lyrics-status">Lirik belum memiliki waktu sinkron.</p>}</section>;
}

function Surface({ songs, name, cover, onClose, root }) {
  const {track,currentId,isPlaying,playTrack,playQueue,queueIds,togglePlayback}=usePlayer();
  const [showLyrics,setShowLyrics]=useState(false),[pending,setPending]=useState(false);
  const start=useRef(null),moved=useRef(false),deckRef=useRef(null),prior=useRef(new Map()),dragFrame=useRef(0),dragX=useRef(0);
  const actualIndex=songs.findIndex(s=>s.id===currentId),index=actualIndex<0?0:actualIndex;
  const target=useRef(index), timer=useRef(null),[preview,setPreview]=useState(index);
  const playingTrack=actualIndex>=0 ? track||songs[actualIndex] : null;
  const n=songs.length;
  // An external change (for example auto-next) takes precedence over an
  // unfinished carousel gesture. Requests already sent cannot be unsent.
  useLayoutEffect(()=>{clearTimeout(timer.current);timer.current=null;target.current=index;setPreview(index);setPending(false)},[currentId]);
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  // For short playlists keep the current song in the centre and retain one
  // unique card per track; duplicate covers are never invented.
  const visible=useMemo(()=>{const seen=new Set();return [0,-1,1,-2,2,-3,3].map(offset=>({offset,i:((preview+offset)%n+n)%n})).filter(x=>{if(seen.has(x.i))return false;seen.add(x.i);return true}).sort((a,b)=>a.i-b.i)},[preview,n]);
  useLayoutEffect(()=>{const pending=[];const live=new Set();for(const el of deckRef.current?.children||[]){const id=el.dataset.id,offset=Number(el.dataset.offset),old=prior.current.get(id);live.add(id);if(old!=null&&Math.abs(old-offset)>3){el.style.transition='none';el.style.opacity='0';void el.offsetWidth;const frame=requestAnimationFrame(()=>{el.style.transition='';el.style.opacity=''});pending.push({el,frame})}prior.current.set(id,offset)}for(const id of prior.current.keys())if(!live.has(id))prior.current.delete(id);return()=>pending.forEach(({el,frame})=>{cancelAnimationFrame(frame);el.style.transition='';el.style.opacity=''})},[visible]);
  const queueMatches=useMemo(()=>queueIds.length===songs.length&&queueIds.every((id,i)=>id===songs[i].id),[queueIds,songs]);
  // Refs keep a pending timer on the latest queue/player state without
  // restarting it on every render or rebuilding the playlist.
  const latest=useRef(null);latest.current={songs,currentId,queueMatches,playTrack,playQueue};
  const flushSelection=()=>{if(timer.current===null)return false;clearTimeout(timer.current);timer.current=null;setPending(false);const {songs,currentId,queueMatches,playTrack,playQueue}=latest.current;const i=target.current,song=songs[i];if(!song||song.id===currentId)return false;if(queueMatches)playTrack(song.id,true);else playQueue(songs,i);return true};
  const select=i=>{if(i===target.current)return;target.current=i;setPreview(i);setPending(true);clearTimeout(timer.current);timer.current=setTimeout(flushSelection,350)};
  const move=dir=>select((target.current+dir+n)%n);
  const close=()=>{flushSelection();onClose()};
  const toggle=()=>{if(timer.current!==null){if(isPlaying){clearTimeout(timer.current);timer.current=null;setPending(false);target.current=actualIndex<0?0:actualIndex;setPreview(target.current);togglePlayback()}else if(!flushSelection())togglePlayback()}else togglePlayback()};
  useEffect(()=>()=>cancelAnimationFrame(dragFrame.current),[]);
  const pointerDown=e=>{if(e.pointerType==='mouse'&&e.button!==0)return;start.current={x:e.clientX,id:e.pointerId,captured:false};moved.current=false};
  const pointerMove=e=>{if(!start.current)return;const dx=e.clientX-start.current.x;if(Math.abs(dx)>8){moved.current=true;if(!start.current.captured){try{e.currentTarget.setPointerCapture(start.current.id);start.current.captured=true}catch{}}dragX.current=dx*.45;if(!dragFrame.current)dragFrame.current=requestAnimationFrame(()=>{dragFrame.current=0;if(deckRef.current){deckRef.current.style.transition='none';deckRef.current.style.transform=`translateX(${dragX.current}px)`}})}};
  const pointerEnd=e=>{if(!start.current)return;const dx=e.clientX-start.current.x;start.current=null;cancelAnimationFrame(dragFrame.current);dragFrame.current=0;if(deckRef.current){deckRef.current.style.transition='';deckRef.current.style.transform=''}if(moved.current){if(Math.abs(dx)>45&&e.type==='pointerup')move(dx<0?1:-1);setTimeout(()=>{moved.current=false},70)}};
  useEffect(()=>{const handler=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();if(showLyrics)setShowLyrics(false);else close()}else if(e.key==='ArrowRight'&&!showLyrics)move(1);else if(e.key==='ArrowLeft'&&!showLyrics)move(-1);else if(e.key==='Tab'){const scope=showLyrics?root.querySelector('.lyric-panel'):root;const nodes=[...scope.querySelectorAll('button:not(:disabled)')].filter(x=>x.getClientRects().length),a=root.activeElement;if(!nodes.length)return;if(e.shiftKey&&(a===nodes[0]||!nodes.includes(a))){e.preventDefault();nodes.at(-1).focus()}else if(!e.shiftKey&&(a===nodes.at(-1)||!nodes.includes(a))){e.preventDefault();nodes[0].focus()}}};window.addEventListener('keydown',handler,true);return()=>window.removeEventListener('keydown',handler,true)},[showLyrics,preview,actualIndex,songs,root,onClose,isPlaying,queueMatches]);
  // Keep the two background layers mounted so the new cover cross-fades.
  const [backgrounds,setBackgrounds]=useState([cover(playingTrack||songs[index]),'']),[bgIndex,setBgIndex]=useState(0),bgRef=useRef(bgIndex),bgSource=useRef(backgrounds[0]);
  const nextCover=cover(playingTrack||songs[index]);
  useEffect(()=>{if(bgSource.current===nextCover)return;const next=1-bgRef.current;setBackgrounds(old=>{const v=[...old];v[next]=nextCover;return v});bgSource.current=nextCover;const frame=requestAnimationFrame(()=>{bgRef.current=next;setBgIndex(next)});return()=>cancelAnimationFrame(frame)},[nextCover]);
  return <main className="phone"><section className={`screen player ${isPlaying?'':'paused'}`} aria-label="Pemutar kecil"><div className={`bg ${bgIndex===0?'on':''}`} style={{backgroundImage:`url(${JSON.stringify(backgrounds[0])})`}}/><div className={`bg ${bgIndex===1?'on':''}`} style={{backgroundImage:backgrounds[1]?`url(${JSON.stringify(backgrounds[1])})`:undefined}}/><div className="wash"/><header className="head"><button className="round" type="button" onClick={close} aria-label="Kembali ke playlist"><ChevronDown size={20}/></button><div className="head-center">{cover?<img className="head-cover" src={cover} alt="" onError={imageError}/>:null}<b className="head-name">{name}</b></div><span className="spacer"/></header>
    <div className="deck-area" onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={pointerEnd} onPointerCancel={pointerEnd}><div ref={deckRef} className="deck">{visible.map(({i,offset})=><button type="button" key={songs[i].id} data-id={songs[i].id} data-offset={offset} className="card" tabIndex={Math.abs(offset)>2?-1:0} aria-hidden={Math.abs(offset)>2} aria-label={`Pilih ${songs[i].title}, ${songs[i].artist}`} aria-current={offset===0&&songs[preview]?.id===currentId} onClick={()=>{if(!moved.current)select(i)}}><img src={cover(songs[i])} alt="" draggable="false" onError={imageError}/><span className="card-info"><b>{songs[i].artist}</b><small>{songs[i].title}</small></span></button>)}</div></div>
    <Controls count={n} move={move} toggle={toggle} pending={pending} playingTrack={playingTrack} showLyrics={showLyrics} setShowLyrics={setShowLyrics}/></section></main>;
}

// Playback time updates are isolated from the animated deck so timeupdate
// events cannot trigger a React reconciliation of every carousel card.
function Controls({count,move,toggle,pending,playingTrack,showLyrics,setShowLyrics}) {
  const {isPlaying,isBuffering,error}=usePlayer();
  const {currentTime,duration,formatTime}=usePlayerPosition();
  const pct=duration>0?Math.min(1,Math.max(0,currentTime/duration)):0;
  return <><div className="controls"><button className="ctrl" type="button" onClick={()=>move(-1)} disabled={count<2} aria-label="Lagu sebelumnya"><SkipBack size={20} fill="currentColor"/></button><button className="ctrl" type="button" onClick={toggle} aria-busy={isBuffering} aria-label={isBuffering?'Batalkan memuat musik':isPlaying?'Jeda musik':'Putar musik'}>{isBuffering?<Loader2 className="spin" size={20}/>:isPlaying?<Pause size={20} fill="currentColor"/>:<Play size={20} fill="currentColor"/>}</button><button className="ctrl" type="button" onClick={()=>move(1)} disabled={count<2} aria-label="Lagu berikutnya"><SkipForward size={20} fill="currentColor"/></button><div className="now"><img src={cover(playingTrack)} alt="" onError={imageError}/><div className="nowtxt"><b>{playingTrack?.artist||'Tidak dalam playlist'}</b><small>{playingTrack?.title||'Pilih lagu'}</small></div><span className="wave" aria-hidden="true"><i/><i/><i/><i/></span><div className="progress"><i style={{transform:`scaleX(${pct})`}}/></div></div><button className="ctrl lyric-btn" type="button" disabled={!playingTrack||pending} onClick={()=>setShowLyrics(true)} aria-label="Lihat lirik"><FileText size={20}/></button></div><div className="play-sim">{pending?'Memilih lagu…':`${formatTime(currentTime)} / ${formatTime(duration)}`}</div>{error&&<p className="player-error" role="status">{error}</p>}{showLyrics&&playingTrack&&<LyricsPanel track={playingTrack} currentTime={currentTime} onClose={()=>setShowLyrics(false)}/>}</>;
}

export default function CompactPlaylistPlayer({ songs, name, cover = '', onClose }) {
  const host=useRef(null),closeRef=useRef(onClose),[root,setRoot]=useState(null);closeRef.current=onClose;
  useLayoutEffect(()=>{const el=host.current,shadow=el.shadowRoot||el.attachShadow({mode:'open'});let style=shadow.querySelector('style');if(!style){style=document.createElement('style');style.textContent=css;shadow.append(style)}setRoot(shadow)},[]);
  useEffect(()=>{const el=host.current,old=document.body.style.overflow,focused=document.activeElement,siblings=[...document.body.children].filter(n=>n!==el).map(node=>({node,inert:node.inert}));siblings.forEach(({node})=>{node.inert=true});document.body.style.overflow='hidden';return()=>{siblings.forEach(({node,inert})=>{node.inert=inert});document.body.style.overflow=old;if(focused?.isConnected)focused.focus({preventScroll:true})}},[]);
  useEffect(()=>{root?.querySelector('button')?.focus({preventScroll:true})},[root]);
  return createPortal(<div ref={host} role="dialog" aria-modal="true" aria-label="Pemutar kecil">{root&&createPortal(<Surface songs={songs} name={name} onClose={()=>closeRef.current()} root={root} cover={cover}/>,root)}</div>,document.body);
}
