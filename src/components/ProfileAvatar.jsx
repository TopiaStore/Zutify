import {useState} from 'react';
export default function ProfileAvatar({src='',name='Pendengar',className='',decorative=false}){
 const [failed,setFailed]=useState('');
 if(!src||failed===src)return <span className={`account-avatar-letter profile-avatar ${className}`} role={decorative?undefined:'img'} aria-hidden={decorative||undefined} aria-label={decorative?undefined:`Foto profil ${name}`}>{String(name).trim().slice(0,1).toUpperCase()||'P'}</span>;
 return <img className={`profile-avatar ${className}`} src={src} alt={decorative?'':`Foto profil ${name}`} referrerPolicy="no-referrer" decoding="async" onError={()=>setFailed(src)}/>;
}
