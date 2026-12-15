// Only public Firebase web configuration. No Analytics, Gmail/Drive scopes,
// Google access-token use or persistent browser Firebase refresh credentials.
import { initializeApp, getApps } from 'firebase/app';
import { initializeAuth, inMemoryPersistence, browserPopupRedirectResolver, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import config from '../../backend/auth/firebase-public.json';
const name='rikimusicfy-google-browser';
const app=getApps().find(item=>item.name===name)||initializeApp(config,name);
// No resolver at init: passing one eagerly makes Firebase request
// /__/auth/iframe.js (~93 KiB) on page load. It is only needed for popups.
const auth=initializeAuth(app,{persistence:inMemoryPersistence});
auth.languageCode='id';
const provider=new GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});
export function startGoogleSignIn(){
  // Invoke directly from the user gesture; caller preloads this module so a
  // slow dynamic import cannot consume the popup's transient activation.
  return signInWithPopup(auth,provider,browserPopupRedirectResolver).then(async result=>{
    try{return await result.user.getIdToken();}finally{await signOut(auth);}
  });
}
export function googleError(error){
  switch(error?.code){
    case 'auth/popup-closed-by-user':case 'auth/cancelled-popup-request':return 'Masuk Google dibatalkan. Silakan coba lagi kapan saja.';
    case 'auth/popup-blocked':return 'Jendela masuk Google tertahan oleh browser. Izinkan jendela pop-up lalu coba lagi, atau masuk memakai email.';
    case 'auth/account-exists-with-different-credential':return 'Email ini sudah terdaftar dengan kata sandi. Silakan masuk memakai email dan kata sandi akun yang sama.';
    case 'auth/unauthorized-domain':case 'auth/operation-not-allowed':return 'Masuk lewat Google belum bisa dipakai di alamat ini sementara waktu. Silakan masuk memakai email dan kata sandi.';
    case 'auth/network-request-failed':return 'Belum dapat terhubung ke Google. Periksa koneksi internetmu lalu coba lagi.';
    default:return 'Masuk lewat Google belum berhasil sekarang. Coba lagi sebentar atau masuk memakai email.';
  }
}
