import {PROFILE_KEY} from '../../shared/profileModel.mjs';
import { proofHeaders, syncDeviceClock, resyncDeviceClock } from './deviceKey.js';
import { appStorage, accountPrefix, accountKey } from './accountStorage.js';
import { emptyCloud, normalizeCloud, mergeCloud, same } from '../../shared/accountModel.mjs';
import { trackById } from '../data/music.js';
import { flushActivity } from './listening.js';
import { DOWNLOAD_MANIFEST, readDownloadManifest, rememberDownload } from './downloadManifest.js';
import { offlineLibrary } from './offline.js';
import { authRequest } from '../auth/client.js';
const BASE='__cloud-baseline-v1', PENDING='__cloud-pending-v1', CLIENT='__cloud-client-v1', SEQUENCE='__cloud-sequence-v1';
const keys=[PROFILE_KEY,'soft-sound-liked','soft-sound-liked-details','soft-sound-playlists','soft-sound-name','soft-sound-artist-like','rikimusicfy-collections-v1','rikimusicfy-listening-v1',DOWNLOAD_MANIFEST];
function parse(key, fallback){const raw=appStorage.getItem(key);if(raw===null)return fallback;try{return JSON.parse(raw);}catch{throw new Error('Data lokal belum dapat dibaca. Sinkronisasi dihentikan agar koleksi tidak tertimpa.');}}
export function readCloudLocal(){
 const details=parse('soft-sound-liked-details',{}),ids=parse('soft-sound-liked',[]);
 return normalizeCloud({version:1,likes:ids.map(id=>details[id]||trackById[id]||{id,title:'Lagu tersimpan',artist:'Artis'}),playlists:parse('rikimusicfy-collections-v1',[]),downloads:parse(DOWNLOAD_MANIFEST,[]),saved:parse('soft-sound-playlists',[]),profile:parse(PROFILE_KEY,null),name:parse('soft-sound-name',''),artistLiked:parse('soft-sound-artist-like',false),activity:parse('rikimusicfy-listening-v1',null)});
}
function viewWrites(state){
 return [[PROFILE_KEY,state.profile?JSON.stringify(state.profile):null],['soft-sound-liked',JSON.stringify(state.likes.map(t=>t.id))],['soft-sound-liked-details',JSON.stringify(Object.fromEntries(state.likes.map(t=>[t.id,t])))],['rikimusicfy-collections-v1',JSON.stringify(state.playlists)],[DOWNLOAD_MANIFEST,JSON.stringify(state.downloads)],['soft-sound-playlists',JSON.stringify(state.saved)],['soft-sound-name',state.name?JSON.stringify(state.name):null],['soft-sound-artist-like',JSON.stringify(state.artistLiked)],['rikimusicfy-listening-v1',state.activity?JSON.stringify(state.activity):null]];
}
function atomicLocal(writes){
 const before=writes.map(([key])=>[key,appStorage.getItem(key)]);
 try{for(const[key,value]of writes){if(value===null)appStorage.removeItem(key);else appStorage.setItem(key,value);}}
 catch{for(const[key,value]of before){try{if(value===null)appStorage.removeItem(key);else appStorage.setItem(key,value);}catch{                                                                 }}throw new Error('Penyimpanan perangkat penuh/diblokir. Data server tidak dihapus; kosongkan ruang lalu coba sinkronkan lagi.');}
}
async function requestState(body,signal,attempt=0){
 if(navigator.onLine===false)throw new Error('Offline. Perubahan disimpan di perangkat dan akan disinkronkan saat online.');
 const settings=body?await authRequest('bootstrap',{signal}):null;
 const serialized=body?JSON.stringify(body):undefined;
 const proof=await proofHeaders(body?'POST':'GET','/api/account/state',serialized);
 const response=await fetch('/api/account/state',{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',signal,
  headers:{Accept:'application/json',...proof,...(body?{'Content-Type':'application/json','X-CSRF-Token':settings.csrfToken}:{})},...(body?{body:serialized}:{})});
 const data=await response.json().catch(()=>null);
 syncDeviceClock(data?.now);
 if(response.status===401&&data?.code==='AUTH_DEVICE_PROOF_STALE'&&attempt===0){
  if(!Number.isFinite(data?.now))await resyncDeviceClock();
  return requestState(body,signal,1);
 }
 if(response.status===401){window.dispatchEvent(new Event('rikimusicfy:auth-required'));throw new Error('Sesi berakhir. Masuk lagi untuk menyinkronkan akun.');}
 if(response.status===409&&data?.code==='ACCOUNT_CONFLICT')return{...data,conflict:true};
 if(!response.ok||data?.status!==true)throw new Error(data?.message||'Sinkronisasi belum berhasil. Perubahan lokal tetap aman.');
 if(!Number.isSafeInteger(data.revision)||data.revision<0||!data.clocks||typeof data.clocks!=='object')throw new Error('Respons sinkronisasi tidak valid.');
 return{...data,state:normalizeCloud(data.state)};
}
async function withDeviceLock(scope, work) {
 if(navigator.locks?.request)return navigator.locks.request('rikimusicfy-account-sync:'+scope,{mode:'exclusive'},work);
 // IndexedDB is the fallback atomic mutex for browsers without Web Locks.
 // This coordinates tabs only; server authorization/CAS still uses Firestore.
 const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('rikimusicfy-sync-locks',1);r.onupgradeneeded=()=>r.result.createObjectStore('locks',{keyPath:'key'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(new Error('Kunci sinkronisasi perangkat belum tersedia.'));});
 const owner=crypto.randomUUID();let acquired=false;
 try{
  await new Promise((resolve,reject)=>{const t=db.transaction('locks','readwrite'),s=t.objectStore('locks'),r=s.get(scope);r.onsuccess=()=>{const old=r.result;if(!old||old.until<=Date.now()){s.put({key:scope,owner,until:Date.now()+60000});acquired=true;}};t.oncomplete=resolve;t.onerror=t.onabort=()=>reject(new Error('Kunci sinkronisasi belum dapat disimpan.'));});
  if(!acquired)throw new Error('Sinkronisasi sedang berjalan di tab lain. Perubahan akan dicoba lagi.');
  return await work();
 }finally{
  if(acquired)await new Promise(resolve=>{const t=db.transaction('locks','readwrite'),s=t.objectStore('locks'),r=s.get(scope);r.onsuccess=()=>{if(r.result?.owner===owner)s.delete(scope);};t.oncomplete=t.onerror=t.onabort=resolve;});db.close();
 }
}
export function createCloudSync({onState=()=>{},request=requestState}={}){
 if(!accountPrefix())throw new Error('Sinkronisasi memerlukan akun aktif.');
 const scope=accountPrefix();let stopped=false,applying=false,busy=null,timer=0,due=0,lastWrite=0,lastRead=0,controller=null,deadline=0;
 const schedule=delay=>{const next=Date.now()+delay;if(timer&&due<=next)return;clearTimeout(timer);due=next;timer=setTimeout(()=>{timer=0;due=0;sync();},delay);};
 let base=parse(BASE,null),pending=parse(PENDING,null),clientId=parse(CLIENT,'');
 if(!clientId){clientId=crypto.randomUUID();appStorage.setItem(CLIENT,JSON.stringify(clientId));}
 const assertScope=()=>{if(stopped||scope!==accountPrefix())throw new Error('Akun berubah; sinkronisasi dihentikan.');if(controller&&(controller.signal.aborted||Date.now()>deadline))throw new DOMException('Sinkronisasi melewati batas waktu.','AbortError');};
 const commit=(local,remote,clearPending=true)=>{
  assertScope();applying=true;
  try{atomicLocal([...viewWrites(local),[BASE,JSON.stringify({revision:remote.revision,state:remote.state,updatedAt:remote.updatedAt})],...(clearPending?[[PENDING,null]]:[])]);base={revision:remote.revision,state:remote.state,updatedAt:remote.updatedAt};if(clearPending)pending=null;
   window.dispatchEvent(new Event('rikimusicfy:cloud-applied'));window.dispatchEvent(new Event('rikimusicfy:collections'));window.dispatchEvent(new Event('rikimusicfy:download-manifest'));
  }finally{applying=false;}
 };
 const report=(status,error='')=>{if(!stopped)onState({status,error,lastSyncedAt:base?.updatedAt||0,downloads:readDownloadManifest()});};
 async function exchange(){
  assertScope();deadline=Date.now()+45000;controller=new AbortController();const timeout=setTimeout(()=>controller?.abort(),45000);
  try{
   // Persist pending payload+sequence before sending. A lost HTTP response can
   // be retried without applying listening durations twice on the server.
   if(pending){
    for(let attempt=0;attempt<4;attempt++){
     assertScope();const sent=pending,result=await request(sent.body,controller.signal);assertScope();
     if(result.conflict){
      const next=mergeCloud(sent.baseState,sent.body.state,result.state);pending={...sent,baseState:result.state,body:{...sent.body,revision:result.revision,state:next}};appStorage.setItem(PENDING,JSON.stringify(pending));continue;
     }
     flushActivity();const after=readCloudLocal(),local=mergeCloud(sent.localAtSend,after,result.state);commit(local,result);lastWrite=Date.now();lastRead=Date.now();report(same(local,result.state)?'synced':'pending');return;
    }
    throw new Error('Akun sedang diperbarui di perangkat lain. Perubahan lokal tetap antre dan akan dicoba lagi.');
   }
   flushActivity();const remote=await request(undefined,controller.signal);assertScope();lastRead=Date.now();flushActivity();const local=readCloudLocal();
   const merged=mergeCloud(base?.state||emptyCloud(),local,remote.state);commit(merged,remote);
   if(same(merged,remote.state)){report('synced');return;}
   const sequence=parse(SEQUENCE,0)+1;appStorage.setItem(SEQUENCE,JSON.stringify(sequence));
   pending={baseState:remote.state,localAtSend:merged,body:{revision:remote.revision,state:merged,clientId,sequence}};appStorage.setItem(PENDING,JSON.stringify(pending));report('pending');
   // The same cycle may send the first batch, without a second pull or a
   // background write per playback tick. Changes made in flight stay queued.
   const result=await request(pending.body,controller.signal);assertScope();
   if(result.conflict){const sent=pending;pending={...sent,baseState:result.state,body:{...sent.body,revision:result.revision,state:mergeCloud(sent.baseState,sent.body.state,result.state)}};appStorage.setItem(PENDING,JSON.stringify(pending));report('pending');return;}
   flushActivity();const after=readCloudLocal(),next=mergeCloud(pending.localAtSend,after,result.state);commit(next,result);lastWrite=Date.now();report(same(next,result.state)?'synced':'pending');
  }finally{clearTimeout(timeout);controller=null;}
 }
 function sync(){
  if(stopped)return Promise.resolve();if(busy)return busy;
  report('syncing');busy=withDeviceLock(scope,async()=>{assertScope();base=parse(BASE,null);pending=parse(PENDING,null);await exchange();}).catch(error=>{report(navigator.onLine===false?'offline':'error',error.name==='AbortError'?'Sinkronisasi terlalu lama. Data lokal tetap antre.':error.message);}).finally(()=>{busy=null;if(!stopped){let dirty=false;try{dirty=!same(readCloudLocal(),base?.state);}catch{}schedule(pending?30000:dirty?15000:120000);}});return busy;
 }
 const changed=event=>{
  if(applying||stopped||(!keys.includes(event.detail?.key)&&event.type!=='storage'))return;
  if(event.type==='storage'&&(!event.key||!keys.some(key=>event.key===accountKey(key))))return;
  report('pending');
  const history=event.detail?.key==='rikimusicfy-listening-v1',delay=history?Math.max(1000,120000-(Date.now()-lastWrite)):Math.max(2500,15000-(Date.now()-lastWrite));
  schedule(delay);
 };
 const visible=()=>{if(document.visibilityState==='visible'&&(Date.now()-lastRead>30000||pending))sync();};
 return{
  async start(){
   // Migrate *metadata* of already-owned offline files once. The original
   // blobs remain in IndexedDB and are never uploaded to Firestore.
   if(appStorage.getItem(DOWNLOAD_MANIFEST)===null){const items=await offlineLibrary();assertScope();for(const item of items)rememberDownload(item);if(appStorage.getItem(DOWNLOAD_MANIFEST)===null)appStorage.setItem(DOWNLOAD_MANIFEST,'[]');}
   await sync();if(stopped)return;
   window.addEventListener('rikimusicfy:account-storage',changed);window.addEventListener('storage',changed);window.addEventListener('online',visible);document.addEventListener('visibilitychange',visible);
  },
  sync,
  stop(){stopped=true;clearTimeout(timer);controller?.abort();window.removeEventListener('rikimusicfy:account-storage',changed);window.removeEventListener('storage',changed);window.removeEventListener('online',visible);document.removeEventListener('visibilitychange',visible);},
 };
}
