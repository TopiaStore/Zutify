'use strict';
const SOURCE = 'https://infokonsernews.com';
const { InfoKonserAPI, stripHtml } = require('./infokonsernews');
function bad(message) { const e=new Error(message);e.code='BAD_INPUT';return e; }
function text(q,key,fallback='') { if(q[key]===undefined)return fallback;if(typeof q[key]!=='string'||q[key].length>350)throw bad('Parameter '+key+' tidak valid.');return q[key].trim(); }
function integer(q,key,fallback,max) { const value=text(q,key,String(fallback));if(!/^\d+$/.test(value)||Number(value)<1||Number(value)>max)throw bad('Parameter '+key+' di luar batas.');return Number(value); }
function sourceUrl(value) {
  try { const u=new URL(String(value));if(u.username||u.password||!['infokonsernews.com','www.infokonsernews.com'].includes(u.hostname)||!['http:','https:'].includes(u.protocol)||u.port)return null;u.protocol='https:';u.hostname='infokonsernews.com';return u.href; }catch(_){return null;}
}
function plain(value,max=350) {return stripHtml(typeof value==='string'?value:'').slice(0,max);}
function media(item) {
  if(!item||typeof item!=='object')return null;
  const sizes=item.sizes||{},preferred=sizes.medium_large||sizes.medium||sizes.thumbnail||{};
  return {id:item.id,title:plain(item.title),altText:plain(item.altText),caption:plain(item.caption,250),type:item.mediaType,mimeType:item.mimeType,width:item.width,height:item.height,url:sourceUrl(item.sourceUrl),thumbnail:sourceUrl(preferred.url||item.sourceUrl)};
}
function post(item) {
  if(!item||typeof item!=='object'||!item.id||!item.title)return null;
  return {id:item.id,title:plain(item.title),slug:plain(item.slug),url:sourceUrl(item.url),publishedAt:item.dateGmt?item.dateGmt+'Z':item.date,modifiedAt:item.modifiedGmt?item.modifiedGmt+'Z':item.modified,
    excerpt:plain(item.excerpt,280),author:item.author?plain(item.author.name,100):'',categories:(item.categories||[]).map(c=>({id:c.id,name:plain(c.name,80),slug:plain(c.slug,80)})),featuredMedia:media(item.featuredMedia)};
}
function query(input) {
  const allowed=new Set(['action','page','perPage','q','category','id']);
  for(const key of Object.keys(input))if(!allowed.has(key))throw bad('Parameter tidak dikenal: '+key);
  const action=text(input,'action','posts');
  if(!['posts','info-konser','search','categories','detail','media'].includes(action))throw bad('Fitur berita tidak dikenal.');
  const result={action,page:integer(input,'page',1,200),perPage:integer(input,'perPage',8,20)};
  if(action==='search'){result.q=text(input,'q');if(!result.q||result.q.length>180)throw bad('Kata pencarian harus 1–180 karakter.');}
  if(action==='posts'){result.category=text(input,'category');if(result.category&&!/^[a-z0-9-]{1,80}$/.test(result.category))throw bad('Kategori tidak valid.');}
  if(action==='detail'||action==='media'){
    result.id=text(input,'id');
    if(!result.id)throw bad('ID atau tautan artikel diperlukan.');
    if(action==='media'&&!/^\d{1,9}$/.test(result.id))throw bad('ID media harus berupa ID artikel.');
    if(action==='detail'&&!/^\d{1,9}$/.test(result.id)&&!/^[a-z0-9-]{1,300}$/.test(result.id)&&!sourceUrl(result.id))throw bad('Gunakan ID, slug, atau tautan InfoKonserNews yang valid.');
  }
  return result;
}
function createInfoKonserHandler({client=new InfoKonserAPI({timeoutMs:8500,retries:0,minIntervalMs:350,userAgent:'Zutify/3.4 (+https://zutify-pi.vercel.app)'}),now=Date.now}={}) {
  const cache=new Map(),pending=new Map();let cacheBytes=0;
  async function load(q) {
    const opts={page:q.page,perPage:q.perPage};let result;
    if(q.action==='posts'||q.action==='info-konser'){
      const slug=q.action==='info-konser'?'info-konser':q.category;
      result=slug?await client.listPostsByCategorySlug(slug,opts):await client.listPosts(opts);
      return {items:result.items.map(post).filter(Boolean),pagination:result.pagination};
    }
    if(q.action==='categories'){
      result=await client.listCategories({page:q.page,perPage:100});
      return {items:result.items.map(c=>({id:c.id,name:plain(c.name,80),slug:plain(c.slug,80),count:c.count,url:sourceUrl(c.link)})),pagination:result.pagination};
    }
    if(q.action==='search'){
      result=await client.search(q.q,opts);
      return {keyword:q.q,items:result.items.map(item=>({id:item.id,title:plain(item.title),url:sourceUrl(item.url)})),pagination:result.pagination};
    }
    if(q.action==='detail'){
      result=/^\d+$/.test(q.id)?await client.getPostById(q.id):sourceUrl(q.id)?await client.getPostByUrl(sourceUrl(q.id)):await client.getPostBySlug(q.id);
      if(!result){const e=new Error('Not found');e.status=404;throw e;}
      const item=post(result);if(!item){const e=new Error('Malformed source');e.code='INVALID_DATA';throw e;}return {item};
    }
    result=await client.listMedia({...opts,parent:Number(q.id)});
    return {items:result.items.map(media).filter(Boolean),pagination:result.pagination};
  }
  async function get(q) {
    const key=JSON.stringify(q),old=cache.get(key),ttl=q.action==='categories'?43200000:600000;
    if(old&&now()-old.time<ttl)return {data:old.data,state:'cached'};
    try{
      if(!pending.has(key)){
        if(pending.size>=4){const e=new Error('Busy');e.code='BUSY';throw e;}
        pending.set(key,Promise.resolve().then(()=>load(q)).then(result=>{
          const data={...result,source:'InfoKonserNews',sourceUrl:SOURCE+'/',retrievedAt:new Date(now()).toISOString()};
          const bytes=Buffer.byteLength(JSON.stringify(data));
          if(bytes<=2*1024*1024){
            if(cache.has(key)){cacheBytes-=cache.get(key).bytes;cache.delete(key);}
            while(cache.size>=32||cacheBytes+bytes>4*1024*1024){const first=cache.keys().next().value;if(first===undefined)break;cacheBytes-=cache.get(first).bytes;cache.delete(first);}
            cache.set(key,{data,time:now(),bytes});cacheBytes+=bytes;
          }
          return data;
        }).finally(()=>pending.delete(key)));
      }
      return {data:await pending.get(key),state:'fresh'};
    }catch(error){if(old&&error.status!==404&&error.code!=='rest_post_invalid_page_number'&&now()-old.time<86400000)return {data:old.data,state:'stale'};throw error;}
  }
  return async function(req,res) {
    res.setHeader('X-Content-Type-Options','nosniff');
    if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({status:false,code:'METHOD_NOT_ALLOWED',message:'Gunakan GET.'});}
    try{
      const q=query(req.query||{}),result=await get(q);
      res.setHeader('Cache-Control',result.state==='stale'?'public, max-age=0, s-maxage=60':'public, max-age=0, s-maxage=300');
      return res.status(200).json({status:true,result:result.data,cache:{state:result.state,stale:result.state==='stale'}});
    }catch(error){
      const invalid=error.code==='BAD_INPUT',missing=error.status===404||error.code==='rest_post_invalid_page_number';
      res.setHeader('Cache-Control','no-store');if(!invalid&&!missing)res.setHeader('Retry-After','30');
      return res.status(invalid?400:missing?404:error.code==='BUSY'?503:502).json({status:false,code:invalid?'BAD_INPUT':missing?'NOT_FOUND':'UPSTREAM_UNAVAILABLE',message:invalid?error.message:missing?'Artikel atau halaman belum tersedia.':'InfoKonserNews belum dapat dihubungi. Coba lagi sebentar.'});
    }
  };
}
module.exports={createInfoKonserHandler,query,post,media,sourceUrl};
