'use strict';
const {openAudio}=require('../../lib/audio-proxy');
module.exports=async function(req,res){
  if(!['GET','HEAD'].includes(req.method)){res.setHeader('Allow','GET, HEAD');return res.status(405).end();}
  const value=req.query&&(req.query.url||req.query.u);
  const controller=new AbortController();
  const disconnected=()=>controller.abort();res.once('close',disconnected);
  try{
    const host=String(req.headers.host||'').split(':')[0];
    const result=await openAudio(value,{method:req.method,range:req.headers.range||'',signal:controller.signal,blockedHosts:[host]});
    res.statusCode=result.status;for(const [key,value] of Object.entries(result.headers))res.setHeader(key,value);
    if(!result.stream)return res.end();
    result.stream.on('error',()=>res.destroy());result.stream.pipe(res);
  }catch(error){
    if(res.destroyed||res.headersSent)return;
    res.setHeader('Cache-Control','no-store');res.status(error.code==='BAD_AUDIO_URL'?400:502).type('text/plain').end(error.code==='BAD_AUDIO_URL'?'URL audio tidak diperbolehkan.':'Sumber audio belum dapat dibaca.');
  }
};
