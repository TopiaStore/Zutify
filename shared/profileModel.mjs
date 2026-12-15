// Small, explicitly chosen profile thumbnail + preferences only. Never stores
// audio/video files, provider tokens, email authority or a Google password.
export const PROFILE_KEY='rikimusicfy-profile-v1';
export const MAX_AVATAR_CHARS=96*1024;
export const defaultProfile=()=>({name:'',bio:'',avatarMode:'provider',avatarData:''});
export function normalizeProfile(value){
 if(value==null)return null;
 if(typeof value!=='object'||Array.isArray(value))throw new Error('Format profil tidak valid.');
 const name=typeof value.name==='string'?value.name.trim().slice(0,80):'',bio=typeof value.bio==='string'?value.bio.trim().slice(0,200):'';
 const mode=value.avatarMode||'provider';if(!['provider','custom','none'].includes(mode))throw new Error('Pilihan foto profil tidak valid.');
 let data='';
 if(mode==='custom'){
  data=value.avatarData;
  if(typeof data!=='string'||data.length>MAX_AVATAR_CHARS||!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(data))throw new Error('Foto profil harus JPG, PNG atau WebP kecil. Pilih ulang foto.');
  const [head,body]=data.split(',');if(body.length%4)throw new Error('Data foto profil tidak valid.');
  let prefix;try{prefix=atob(body.slice(0,64));}catch{throw new Error('Data foto profil tidak valid.');}
  const valid=head.includes('/jpeg;')?prefix.startsWith('\xff\xd8\xff'):head.includes('/png;')?prefix.startsWith('\x89PNG\r\n\x1a\n'):prefix.startsWith('RIFF')&&prefix.slice(8,12)==='WEBP';
  if(!valid)throw new Error('Format foto profil tidak sesuai.');
 }
 return{name,bio,avatarMode:mode,avatarData:data};
}
export function mergeProfile(base,local,remote){
 if(JSON.stringify(base)===JSON.stringify(local))return remote;
 if(!local)return null;if(!remote)return local;
 const b=base||defaultProfile();
 return normalizeProfile({name:b.name===local.name?remote.name:local.name,bio:b.bio===local.bio?remote.bio:local.bio,
  ...(b.avatarMode===local.avatarMode&&b.avatarData===local.avatarData?{avatarMode:remote.avatarMode,avatarData:remote.avatarData}:{avatarMode:local.avatarMode,avatarData:local.avatarData})});
}
