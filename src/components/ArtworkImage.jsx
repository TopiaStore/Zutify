import { useEffect, useRef, useState } from 'react';

const FALLBACK = '/assets/music-cover.svg';

// Keeps the existing <img> geometry. Only the image fades in; no player or
// parent panel is remounted, and the shimmer stops as soon as loading ends.
export default function ArtworkImage({ src, alt = '', className = '', fallback = FALLBACK, onLoad, onError, ...props }) {
  const image = useRef(null);
  const input = src || fallback;
  const [failed, setFailed] = useState('');
  const [loaded, setLoaded] = useState('');
  const source = failed === input ? fallback : input;
  const ready = loaded === source;

  useEffect(() => {
    if (image.current?.complete && image.current.naturalWidth > 0) setLoaded(source);
  }, [source]);

  return <img {...props} ref={image} src={source} alt={alt} decoding="async"
    className={`artwork-image ${ready ? 'is-ready' : 'is-loading'} ${className}`}
    onLoad={(event) => { setLoaded(source); onLoad?.(event); }}
    onError={(event) => {
      if (source !== fallback) setFailed(input);
      else setLoaded(source); // a failed fallback must not loop forever
      onError?.(event);
    }} />;
}
