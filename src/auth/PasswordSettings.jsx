import {useEffect,useState} from 'react';
import {KeyRound,Loader2} from 'lucide-react';
import {friendlyError} from '../lib/friendlyError.js';
import {useAuth} from './AuthGate.jsx';
import {authRequest} from './client.js';
import Turnstile from './Turnstile.jsx';
export default function PasswordSettings(){
 const auth=useAuth(),googleAccount=auth.user?.provider==='google.com';
 const [open,setOpen]=useState(false),[settings,setSettings]=useState(null),[sdk,setSdk]=useState(null),[current,setCurrent]=useState(''),[password,setPassword]=useState(''),[confirm,setConfirm]=useState(''),[token,setToken]=useState(''),[generation,setGeneration]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[success,setSuccess]=useState('');
 useEffect(()=>{if(!open)return;let active=true;setSettings(null);authRequest('bootstrap').then(value=>{if(active)setSettings(value);}).catch(e=>{if(active)setError(friendlyError(e,'Pengaturan kata sandi belum siap dimuat. Silakan coba lagi.'));});if(googleAccount)import('./google.js').then(value=>{if(active)setSdk(value);}).catch(()=>{if(active)setError('Verifikasi Google belum dapat dimuat. Periksa koneksi internetmu.');});return()=>{active=false;};},[open,googleAccount,generation]);
 const captchaRequired=settings?.captchaRequired!==false,verified=!captchaRequired||Boolean(token);
 if(!auth.user)return null;
 async function submit(event){
  event.preventDefault();if(busy||!settings||!verified)return;
  if(password.length<8||password.length>128){setError('Gunakan 8–128 karakter.');return;}if(password!==confirm){setError('Ulangi kata sandi yang sama.');return;}
  if(googleAccount&&!sdk)return;setBusy(true);setError('');setSuccess('');
  try{
   // Popup must be invoked directly from the submit gesture, before a fetch.
   const idToken=googleAccount?await sdk.startGoogleSignIn():undefined;
   const result=await authRequest('password',{csrfToken:settings.csrfToken,body:{newPassword:password,...(captchaRequired?{turnstileToken:token}:{}),...(googleAccount?{idToken}:{currentPassword:current})}});
   if(!result.authenticated||!result.passwordEnabled)throw new Error('Kata sandi belum dapat disimpan. Silakan coba lagi.');
   setCurrent('');setPassword('');setConfirm('');setSuccess('Kata sandi login email sudah disimpan untuk akun ini.');setOpen(false);await auth.refreshSession?.();
  }catch(e){setError(e.code==='AUTH_INVALID_CREDENTIALS'?'Kata sandi sekarang belum cocok.':e.code?.startsWith('auth/')?sdk?.googleError(e)||friendlyError(e):friendlyError(e,'Kata sandi belum dapat disimpan. Silakan coba lagi.'));if(e.code==='AUTH_PASSWORD_UPDATED_LOGIN_REQUIRED'){window.location.replace('/login');return;}}
  finally{setBusy(false);setToken('');setGeneration(v=>v+1);}
 }
 return <section className="account-password" aria-labelledby="account-password-title"><h3 id="account-password-title"><KeyRound size={19}/>Kata sandi login email</h3>
  {!open&&<button type="button" className="feature-secondary" onClick={()=>{setOpen(true);setError('');setSuccess('');}}>Atur kata sandi</button>}
  {success&&<p role="status" className="feature-notice">{success}</p>}
  {open&&<form onSubmit={submit} className="account-password__form" aria-busy={busy}>
   <p>{googleAccount?'Verifikasi ulang Google untuk membuat atau mengganti kata sandi pada akun yang sama.':'Masukkan kata sandi sekarang untuk menggantinya.'}</p>
   {!googleAccount&&<label>Kata sandi sekarang<input type="password" autoComplete="current-password" value={current} onChange={e=>setCurrent(e.target.value)} required maxLength={4096} disabled={busy}/></label>}
   <label>Kata sandi email baru<input type="password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} minLength={8} maxLength={128} required disabled={busy}/></label>
   <label>Ulangi kata sandi baru<input type="password" autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)} minLength={8} maxLength={128} required disabled={busy}/></label>
   {settings&&captchaRequired&&<Turnstile siteKey={settings.turnstileSiteKey} generation={generation} onToken={setToken} disabled={!settings.ready}/>}
   <div className="account-password__actions"><button type="button" disabled={busy} onClick={()=>{setOpen(false);setCurrent('');setPassword('');setConfirm('');}}>Batal</button><button type="submit" className="dialog-primary" disabled={busy||!settings?.ready||!verified||(googleAccount&&!sdk)}>{busy?<><Loader2 size={17} className="is-spinning"/>Menyimpan…</>:googleAccount?'Verifikasi Google & simpan':'Simpan kata sandi'}</button></div>
  </form>}{error&&<p role="alert" className="feature-error">{error}</p>}
 </section>;
}
