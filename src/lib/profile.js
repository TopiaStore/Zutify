import {MAX_AVATAR_CHARS,defaultProfile,normalizeProfile} from '../../shared/profileModel.mjs';
export {PROFILE_KEY,defaultProfile,normalizeProfile} from '../../shared/profileModel.mjs';
export function profilePhoto(profile,providerPhoto=''){
 const value=profile||defaultProfile();return value.avatarMode==='none'?'':value.avatarMode==='custom'?value.avatarData:providerPhoto;
}
export async function prepareProfilePhoto(file){
 if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Pilih foto JPG, PNG atau WebP.');
 if(file.size>8*1024*1024)throw new Error('Foto maksimal 8 MB.');
 const url=URL.createObjectURL(file),image=new Image();
 try{
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Foto terlalu lama dibaca. Pilih foto lain.')),15000);image.onload=()=>{clearTimeout(timer);resolve();};image.onerror=()=>{clearTimeout(timer);reject(new Error('Foto belum dapat dibaca.'));};image.src=url;});
  const w=image.naturalWidth,h=image.naturalHeight;if(!w||!h||w*h>48000000)throw new Error('Ukuran foto terlalu besar. Pilih foto yang lebih kecil.');
  const side=Math.min(w,h),canvas=document.createElement('canvas');canvas.width=canvas.height=384;
  const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Editor foto belum tersedia di browser ini.');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,384,384);ctx.drawImage(image,(w-side)/2,(h-side)/2,side,side,0,0,384,384);
  for(const quality of [.86,.74,.60,.45]){const data=canvas.toDataURL('image/jpeg',quality);if(data.length<=MAX_AVATAR_CHARS){normalizeProfile({...defaultProfile(),avatarMode:'custom',avatarData:data});return data;}}
  throw new Error('Foto belum bisa diperkecil. Pilih foto lain.');
 }finally{image.src='';URL.revokeObjectURL(url);}
}
