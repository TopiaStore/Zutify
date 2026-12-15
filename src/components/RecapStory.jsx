import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { mountRecap } from './recapEngine.js';

export default function RecapStory({ summary, periodLabel, onClose }) {
  const host = useRef(null), close = useRef(onClose);close.current=onClose;
  useEffect(() => {
    const element=host.current, shadow=element.shadowRoot || element.attachShadow({mode:'open'});
    const oldOverflow=document.body.style.overflow, focused=document.activeElement;
    const siblings=[...document.body.children].filter(n=>n!==element).map(node=>({node,inert:node.inert}));
    siblings.forEach(({node})=>{node.inert=true});document.body.style.overflow='hidden';
    const stop=mountRecap(shadow,summary,periodLabel,()=>close.current());
    shadow.querySelector('#startBtn')?.focus({preventScroll:true});
    return ()=>{stop();siblings.forEach(({node,inert})=>{node.inert=inert});document.body.style.overflow=oldOverflow;if(focused?.isConnected)focused.focus({preventScroll:true})};
  }, [summary,periodLabel]);
  return createPortal(<div ref={host} role="dialog" aria-modal="true" aria-label="Music Recap" />,document.body);
}
