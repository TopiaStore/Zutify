// Full-player backdrop only: three static, masked blur bands, top to bottom.
// The outer music/library cards and foreground controls are not blurred.
export default function ProgressiveBlur() {
  return <span className="progressive-blur" aria-hidden="true"><i /><i /><i /></span>;
}
