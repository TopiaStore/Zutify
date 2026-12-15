'use strict';
const https=require('node:https');
const dns=require('node:dns');
const {Transform}=require('node:stream');
const ipaddr=require('ipaddr.js');
const MAX_BYTES=40*1024*1024;
function invalid(){const error=new Error('URL audio tidak diperbolehkan.');error.code='BAD_AUDIO_URL';return error;}
function publicAddress(address){try{return ipaddr.process(address.replace(/^\[|\]$/g,'')).range()==='unicast';}catch(_){return false;}}
function validateUrl(value,blockedHosts=[]){
  if(typeof value!=='string'||value.length>8000)throw invalid();
  let url;try{url=new URL(value);}catch(_){throw invalid();}
  const host=url.hostname.replace(/^\[|\]$/g,'').toLowerCase();
  if(url.protocol!=='https:'||url.username||url.password||url.port||!host||host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||blockedHosts.includes(host)||host==='musicfyrik.web.id'||host==='rikimusicfy.vercel.app')throw invalid();
  if(ipaddr.isValid(host)&&!publicAddress(host))throw invalid();
  return url;
}
function secureLookup(hostname,options,callback){
  dns.lookup(hostname,{all:true,verbatim:true},(error,addresses)=>{
    if(error)return callback(error);
    // Pin the checked result into the actual TLS connection, not a second DNS lookup.
    if(!addresses.length||addresses.some(item=>!publicAddress(item.address)))return callback(invalid());
    const family=typeof options==='number'?options:options&&options.family;
    const selected=family?addresses.filter(item=>item.family===family):addresses;
    if(!selected.length)return callback(invalid());
    if(options&&options.all)return callback(null,selected);
    callback(null,selected[0].address,selected[0].family);
  });
}
function openAudio(value,{range='',method='GET',signal,blockedHosts=[],redirects=3}={}){
  return new Promise((resolve,reject)=>{
    let url;try{url=validateUrl(value,blockedHosts);}catch(error){reject(error);return;}
    if(range&&!/^bytes=\d*-\d*$/.test(range)){reject(invalid());return;}
    const headers={'User-Agent':'Zutify/3.4','Accept':'audio/*, video/webm, video/mp4, application/octet-stream;q=0.8'};
    if(range)headers.Range=range;
    const request=https.request(url,{method,headers,lookup:secureLookup,timeout:30000,rejectUnauthorized:true,signal},response=>{
      response.on('error',reject);
      if([301,302,303,307,308].includes(response.statusCode)&&response.headers.location){
        response.resume();if(redirects<=0){reject(invalid());return;}
        let next;try{next=new URL(response.headers.location,url).href;}catch(_){reject(invalid());return;}
        resolve(openAudio(next,{range,method,signal,blockedHosts,redirects:redirects-1}));return;
      }
      const status=response.statusCode||502;
      if(status===416){response.resume();resolve({status,headers:{'content-range':response.headers['content-range']||'bytes */*','accept-ranges':'bytes','content-type':'text/plain'},stream:null});return;}
      const type=String(response.headers['content-type']||'application/octet-stream').split(';')[0].trim().toLowerCase();
      if(![200,206].includes(status)||!(/^(audio\/|video\/)/.test(type)||['application/octet-stream','binary/octet-stream','application/ogg'].includes(type))){response.resume();reject(new Error('AUDIO_UPSTREAM'));return;}
      if(method!=='HEAD'&&Number(response.headers['content-length'])>MAX_BYTES){response.destroy();reject(new Error('AUDIO_TOO_LARGE'));return;}
      const out={'content-type':type,'accept-ranges':'bytes','x-content-type-options':'nosniff','cache-control':'private, no-store'};
      for(const key of ['content-length','content-range','etag','last-modified'])if(response.headers[key])out[key]=response.headers[key];
      if(method==='HEAD'){response.resume();resolve({status,headers:out,stream:null});return;}
      let bytes=0;
      const stream=new Transform({transform(chunk,encoding,done){bytes+=chunk.length;if(bytes>MAX_BYTES)return done(new Error('AUDIO_TOO_LARGE'));done(null,chunk);}});
      response.on('error',error=>stream.destroy(error));
      stream.on('error',()=>response.destroy());
      stream.on('close',()=>response.destroy());
      resolve({status,headers:out,stream:response.pipe(stream)});
    });
    request.on('timeout',()=>request.destroy(new Error('AUDIO_TIMEOUT')));
    request.on('error',reject);request.end();
  });
}
module.exports={openAudio,validateUrl,publicAddress,secureLookup,MAX_BYTES};
