import { ArrowRight, UserRound } from 'lucide-react';

// A visible same-origin entry during the deliberately public setup rollout.
// It never grants a session or bypasses the server's AUTH_REQUIRED policy.
export default function SignInEntry({ className = '' }) {
  return <a className={`account-signin-entry ${className}`} href="/login" aria-label="Masuk / Buat akun">
    <span className="account-signin-entry__icon" aria-hidden="true"><UserRound size={21} /></span>
    <span className="account-signin-entry__copy"><strong>Masuk / Buat akun</strong><small>Email + kata sandi · tanpa OTP</small></span>
    <ArrowRight size={20} aria-hidden="true" />
  </a>;
}
