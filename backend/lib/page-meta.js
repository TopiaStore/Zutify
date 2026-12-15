'use strict';
const SITE='https://zutify-pi.vercel.app';
const DEFAULT_IMAGE=SITE+'/og-image.jpg';
const DESCRIPTION='Zutify: pemutar musik web dengan lirik, koleksi lokal, chart, dan kabar konser.';
function escape(value){return String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function imageUrl(value){try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password?u.href:DEFAULT_IMAGE;}catch(_){return DEFAULT_IMAGE;}}
function renderPageMeta(html,requestUrl){
  let url;try{url=new URL(requestUrl,SITE);}catch(_){url=new URL(SITE);}
  const type=url.pathname.split('/')[1],identifier=url.pathname.split('/')[2];
  let title='Zutify',description=DESCRIPTION,image=DEFAULT_IMAGE,canonical=SITE+'/',card='summary_large_image';
  if(['play','artist','album','playlist'].includes(type)&&identifier&&/^[A-Za-z0-9_-]{1,128}$/.test(identifier)){
    const name=(url.searchParams.get('title')||url.searchParams.get('name')||'').slice(0,200),artist=(url.searchParams.get('artist')||'').slice(0,120);
    title=(name?[name,artist].filter(Boolean).join(' — '):type==='play'?'Dengarkan musik':type==='artist'?'Artis':type==='playlist'?'Playlist dibagikan':'Album')+' — Zutify';
    description=name?(type==='playlist'?'Playlist \''+name+'\' dibagikan lewat Zutify. Buka linknya untuk memutar atau menyimpan.':'Dengarkan '+name+' di Zutify.'):DESCRIPTION;
    canonical=SITE+'/'+type+'/'+encodeURIComponent(identifier);
    const cover=url.searchParams.get('cover')||url.searchParams.get('thumb');
    if(cover){image=imageUrl(cover);if(image!==DEFAULT_IMAGE)card='summary';}
  }else if(type==='news'){title='Berita & info konser — Zutify';description='Kabar musik dan ringkasan info konser dari InfoKonserNews, dengan tautan sumber asli.';canonical=SITE+'/news';}
  else if(type==='charts'){title='Charts & stats — Zutify';description='Chart Spotify, peringkat artis dan statistik musik melalui data Kworb.';canonical=SITE+'/charts';}
  const set=(pattern,value)=>{html=html.replace(pattern,()=>value);};
  set(/<title>[^]*?<\/title>/i,'<title>'+escape(title)+'</title>');
  for(const [name,value] of Object.entries({'og:title':title,'og:description':description,'og:url':canonical,'og:image':image,'og:image:secure_url':image}))set(new RegExp('<meta property="'+name+'" content="[^"]*"\\s*/?>','i'),'<meta property="'+name+'" content="'+escape(value)+'">');
  for(const [name,value] of Object.entries({'description':description,'twitter:title':title,'twitter:description':description,'twitter:card':card,'twitter:image':image,'twitter:image:src':image}))set(new RegExp('<meta name="'+name+'" content="[^"]*"\\s*/?>','i'),'<meta name="'+name+'" content="'+escape(value)+'">');
  set(/<link rel="canonical" href="[^"]*"\s*\/?>/i,'<link rel="canonical" href="'+escape(canonical)+'">');
  // Unknown remote cover dimensions must not be advertised as 1200×630 PNG.
  if(image!==DEFAULT_IMAGE)html=html.replace(/\s*<meta property="og:image:(?:width|height|type)"[^>]*>/g,'');
  return html;
}
module.exports={renderPageMeta,escape,imageUrl,SITE,DEFAULT_IMAGE,DESCRIPTION};
