import {useEffect,useRef,useState} from 'react';
import {Camera,Loader2} from 'lucide-react';
import ProfileAvatar from './ProfileAvatar.jsx';
import {friendlyError} from '../lib/friendlyError.js';
import {defaultProfile,prepareProfilePhoto,profilePhoto} from '../lib/profile.js';

export default function AccountProfileForm({profileName,email,authenticated,emailVerified,profile,providerPhoto='',onSave}){
 const [name,setName]=useState(profileName),[draftEmail,setDraftEmail]=useState(email),[draft,setDraft]=useState(profile||defaultProfile());
 const [busy,setBusy]=useState(false),[saving,setSaving]=useState(false),[error,setError]=useState('');const generation=useRef(0);
 useEffect(()=>()=>{generation.current++;},[]);
 async function selectPhoto(event){
  const file=event.target.files?.[0];event.target.value='';if(!file)return;
  const sequence=++generation.current;setBusy(true);setError('');
  try{const data=await prepareProfilePhoto(file);if(sequence===generation.current)setDraft(value=>({...value,avatarMode:'custom',avatarData:data}));}
  catch(e){if(sequence===generation.current)setError(friendlyError(e,'Foto belum bisa digunakan. Pilih foto JPG, PNG, atau WebP lain.'));}
  finally{if(sequence===generation.current)setBusy(false);}
 }
 async function submit(event){
  event.preventDefault();if(busy||saving||!name.trim())return;setSaving(true);setError('');
  try{await onSave({...draft,name:name.trim()},draftEmail.trim());}catch(e){setError(friendlyError(e,'Profil belum dapat disimpan. Silakan coba lagi.'));setSaving(false);}
 }
 return <form className="account-form" onSubmit={submit} aria-busy={busy||saving}>
  <div className="account-photo-editor"><ProfileAvatar src={profilePhoto(draft,providerPhoto)} name={name||profileName}/><div className="account-photo-editor__actions">
   <label className="account-photo-picker"><Camera size={17}/>{busy?'Memproses foto…':'Ubah foto'}<input type="file" accept="image/jpeg,image/png,image/webp" aria-label="Foto profil baru" disabled={busy||saving} onChange={selectPhoto}/></label>
   <div className="account-photo-editor__options">{providerPhoto&&draft.avatarMode!=='provider'&&<button type="button" disabled={busy||saving} onClick={()=>setDraft(value=>({...value,avatarMode:'provider',avatarData:''}))}>Gunakan foto Google</button>}{draft.avatarMode!=='none'&&<button type="button" disabled={busy||saving} onClick={()=>setDraft(value=>({...value,avatarMode:'none',avatarData:''}))}>Hapus foto</button>}</div>
  </div></div>
  <label>Nama panggilan<input value={name} onChange={event=>setName(event.target.value)} maxLength={80} required disabled={saving}/></label>
  {authenticated?<div className="account-form__email"><strong>Email akun</strong><p>{email}</p><small>{emailVerified?'Email terverifikasi':'Email belum diverifikasi'}</small></div>:<label>Email<input value={draftEmail} onChange={event=>setDraftEmail(event.target.value)} type="email" disabled={saving}/></label>}
  {error&&<p role="alert" className="feature-error">{error}</p>}
  <button className="dialog-primary" type="submit" disabled={busy||saving||!name.trim()}>{busy||saving?<><Loader2 size={17} className="is-spinning"/>Menyimpan…</>:'Simpan profil'}</button>
 </form>;
}
