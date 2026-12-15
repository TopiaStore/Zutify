import { useRef, useEffect, useState } from 'react';

// Transparent Liquid Button – simple CSS frosted version yang ringan
// Untuk full WebGL liquid diambil dari engine, tapi versi ringan ini sudah cukup untuk semua button lain
export default function LiquidButton({ children, onClick, className='', style, ...props }) {
  const ref = useRef(null);
  const [press, setPress] = useState(false);
  const [pos, setPos] = useState({ x: 50, y: 50 });

  const handlePointerMove = (e) => {
    if (!press) return;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: ((e.clientX - r.left)/r.width)*100, y: ((e.clientY - r.top)/r.height)*100 });
  };

  return (
    <button
      ref={ref}
      onPointerDown={(e)=>{ setPress(true); ref.current?.setPointerCapture(e.pointerId); }}
      onPointerUp={()=>setPress(false)}
      onPointerLeave={()=>setPress(false)}
      onPointerMove={handlePointerMove}
      onClick={onClick}
      className={`liquid-btn ${className}`}
      style={{
        '--lx': `${pos.x}%`,
        '--ly': `${pos.y}%`,
        ...style
      }}
      {...props}
    >
      <span className="liquid-btn__bg" aria-hidden />
      <span className="liquid-btn__label">{children}</span>
    </button>
  );
}
