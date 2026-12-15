import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Check, CloudOff, Download, Loader2, RefreshCw, X } from 'lucide-react';
import { createCloudSync } from '../lib/cloudStorage.js';
import { appStorage } from '../lib/accountStorage.js';
import { friendlyError } from '../lib/friendlyError.js';
import { saveTrackOffline } from '../lib/offline.js';
import useOfflineLibrary from '../hooks/useOfflineLibrary.js';
const Context=createContext({enabled:false,status:'local',downloads:[],sync:async()=>{}});
export const useAccountSync=()=>useContext(Context);
const labels={syncing:'Menyinkronkan akun…',synced:'Tersinkron ke akun',pending:'Perubahan menunggu sinkronisasi',offline:'Offline — perubahan tetap di perangkat',error:'Sinkronisasi belum selesai'};
export function AccountSyncCard(){
 const sync=useAccountSync();if(!sync.enabled)return null;
 return <section className="account-sync-card" aria-label="Sinkronisasi akun"><div className="account-sync-card__heading">{sync.status==='syncing'?<Loader2 size={21} className="is-spinning"/>:sync.status==='synced'?<Check size={21}/>:<CloudOff size={21}/>}<strong>{labels[sync.status]||labels.pending}</strong></div>
  <p>Playlist, suka, riwayat, dan daftar unduhan mengikuti akun yang sama. File offline tetap di perangkat.</p>
  {sync.error&&<p className="account-sync-card__error" role="status">{sync.error}</p>}
  <button type="button" disabled={sync.status==='syncing'} onClick={()=>sync.sync()}><RefreshCw size={16}/>Sinkronkan sekarang</button>
 </section>;
}
const fingerprint=items=>{let n=2166136261;for(const c of items.map(t=>t.id).sort().join('|')){n^=c.charCodeAt(0);n=Math.imul(n,16777619);}return(items.length+'-'+(n>>>0).toString(36));};
function wait(ms,signal){return new Promise((resolve,reject)=>{if(signal.aborted){reject(new DOMException('Aborted','AbortError'));return;}const end=()=>{signal.removeEventListener('abort',abort);resolve();},timer=setTimeout(end,ms),abort=()=>{clearTimeout(timer);reject(new DOMException('Aborted','AbortError'));};signal.addEventListener('abort',abort,{once:true});});}
function DownloadRestore(){
 const sync=useAccountSync(),offline=useOfflineLibrary();
 const [dismissed,setDismissed]=useState(()=>{try{return appStorage.getItem('__download-restore-dismissed')||'';}catch{return'';}});
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[result,setResult]=useState('');const controller=useRef(null);
 useEffect(()=>()=>controller.current?.abort(),[]);
 const available=new Set(offline.ids),missing=(sync.downloads||[]).filter(t=>!available.has(t.id)),signature=fingerprint(missing);
 const dismiss=()=>{try{appStorage.setItem('__download-restore-dismissed',signature);}catch{}setDismissed(signature);};
 async function restore(){
  if(busy||!missing.length)return;const queue=[...missing],job=new AbortController();controller.current=job;setBusy(true);setResult('');let done=0,failed=0,lastStart=0;
  try{
   for(let i=0;i<queue.length;i++){
    // Preserve the existing 8/min provider guard; do not raise it for a batch.
    if(lastStart)await wait(Math.max(0,9000-(Date.now()-lastStart)),job.signal);if(job.signal.aborted)break;lastStart=Date.now();
    setProgress(`${i+1}/${queue.length} · ${queue[i].title}`);
    try{await saveTrackOffline(queue[i],{signal:job.signal});done++;}
    catch(error){if(error.name==='AbortError')throw error;failed++;}
   }
   setResult(`${done} lagu berhasil diunduh ke perangkat ini.${failed?` ${failed} lagu belum berhasil; periksa koneksi/sumber lalu coba lagi.`:''}`);
  }catch(error){setResult(`${done} lagu tersimpan. Unduhan dihentikan; file yang sudah selesai tetap aman.`);}
  finally{setBusy(false);controller.current=null;setProgress('');sync.sync();}
 }
 if(!sync.enabled||!offline.ready||(!missing.length&&!open))return null;
 return <>
  {missing.length>0&&dismissed!==signature&&!open&&<aside className="download-restore-banner" aria-label="Unduhan akun tersedia"><Download size={22}/><div><strong>{missing.length} unduhan akun tersedia</strong><small>Belum tersimpan offline di perangkat ini.</small></div><button type="button" onClick={()=>{setOpen(true);setResult('');}}>Unduh ulang</button><button className="download-restore-close" type="button" onClick={dismiss} aria-label="Nanti saja"><X size={18}/></button></aside>}
  {open&&<div className="download-restore-backdrop"><section role="dialog" aria-modal="true" aria-labelledby="restore-title" className="download-restore-dialog"><Download size={30}/><h2 id="restore-title">Unduh ke perangkat ini?</h2><p>{missing.length} lagu belum tersimpan offline. Mengunduh ulang memakai internet dan ruang penyimpanan HP ini. Tidak ada file yang diunggah ke cloud atau dihapus dari HP lama.</p>
   {progress&&<p role="status">{progress}</p>}{result&&<p role="status">{result}</p>}
   <div className="download-restore-actions"><button type="button" onClick={()=>{if(busy)controller.current?.abort();else{setOpen(false);dismiss();}}}>{busy?'Hentikan':'Nanti saja'}</button><button type="button" disabled={busy||!missing.length||navigator.onLine===false} onClick={restore}>{busy?<><Loader2 size={18} className="is-spinning"/>Mengunduh…</>:'Setuju, unduh ulang semuanya'}</button></div>
  </section></div>}
 </>;
}
export default function AccountSyncGate({user,children}){
 const service=useRef(null),[state,setState]=useState({status:'syncing',error:'',downloads:[],lastSyncedAt:0});
 useEffect(()=>{
  let active=true;
  try{
   const sync=createCloudSync({onState:value=>{if(active)setState({...value,error:value?.error?friendlyError(value.error,'Sinkronisasi tertunda sebentar. Koleksimu di perangkat ini tetap aman.'):''});}});service.current=sync;
   sync.start().catch(error=>{if(active)setState(value=>({...value,status:'error',error:friendlyError(error,'Sinkronisasi tertunda sebentar. Koleksimu di perangkat ini tetap aman.')}));});
  }catch(error){setState(value=>({...value,status:'error',error:friendlyError(error,'Sinkronisasi tertunda sebentar. Koleksimu di perangkat ini tetap aman.')}));}
  return()=>{active=false;service.current?.stop();service.current=null;};
 },[user.uid]);
 const value=useMemo(()=>({...state,enabled:true,sync:()=>service.current?.sync()||Promise.resolve()}),[state]);
 // AuthGate has already verified the session, selected its UID namespace and
 // resolved any legacy ownership choice. Show that account's local UI now;
 // the existing three-way sync merges in-flight edits and publishes changes
 // through cloud-applied without unmounting the player or blocking navigation.
 return <Context.Provider value={value}>{state.status==='error'&&<p className="account-sync-warning" role="status">{state.error}</p>}{children}<DownloadRestore/></Context.Provider>;
}
