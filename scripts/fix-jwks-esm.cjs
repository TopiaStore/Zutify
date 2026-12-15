'use strict';
// jwks-rsa 4.1.0 synchronously requires ESM-only jose 6. This reproduces the
// production ERR_REQUIRE_ESM on hosts without CommonJS require(ESM) interop.
// Keep the audited dependency versions/cryptography: use import() inside the
// async key conversion and callback-based Passport adapter. Firebase does not
// use Passport, but jwks-rsa eagerly imports that integration at module load.
// No runtime flags, require-cache shims, older crypto or token-verification bypass.
// Hash/version checks deliberately fail install/build if upstream code changes.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {createRequire}=require('node:module');
const patches=[
 {file:'src/utils.js',original:'c535773fd798202296e846e7c057f96f631148686194ff2990f0729fa4c1b7af',patched:'f1ffe481947f3de681f1b37418208dab0968bbbd20eb12a544b5276642f6c9e2',
  transform:s=>s.replace("const jose = require('jose');\n",'').replace('async function retrieveSigningKeys(jwks) {',"async function retrieveSigningKeys(jwks) {\n  const jose = await import('jose');")},
 {file:'src/integrations/passport.js',original:'03557fac70296dda6d19872b1702d2b8f1d4c50d22d3fbcf1fb65f9afa7ddcbb',patched:'6f071bedf7fb3477670bf2c9bf98944010a0bcd88b269899a064835f8ef8920e',
  transform:s=>s.replace("const jose = require('jose');\n",'').replace('return function secretProvider(req, rawJwtToken, cb) {','return async function secretProvider(req, rawJwtToken, cb) {').replace('    try {\n      decoded = {',"    try {\n      const jose = await import('jose');\n      decoded = {")},
];
const sha=value=>crypto.createHash('sha256').update(value).digest('hex');
function patchSource(source,version,file='src/utils.js'){
 const patch=patches.find(p=>p.file===file);
 if(version!=='4.1.0'||!patch)throw new Error('Review the Firebase jwks-rsa ESM patch before accepting a different upstream version/file.');
 if(sha(source)===patch.patched)return source;
 if(sha(source)!==patch.original)throw new Error('Unexpected jwks-rsa source: refusing an unreviewed cryptographic dependency modification.');
 const next=patch.transform(source);
 if(sha(next)!==patch.patched)throw new Error('Firebase ESM compatibility patch checksum failed.');
 return next;
}
function target(){const admin=createRequire(require.resolve('firebase-admin/app'));return path.dirname(admin.resolve('jwks-rsa/package.json'));}
function applyPatch(){
 const root=target(),version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version;
 // Validate every source before changing any file; never partly patch an
 // unexpected future upstream implementation.
 const prepared=patches.map(p=>{const file=path.join(root,p.file),source=fs.readFileSync(file,'utf8');return{file,source,next:patchSource(source,version,p.file)};});
 for(const item of prepared)if(item.source!==item.next)fs.writeFileSync(item.file,item.next);
 return{dependency:'jwks-rsa',version,filesChanged:prepared.filter(p=>p.source!==p.next).length,filesVerified:prepared.length,experimentalRequireEsmNeeded:false};
}
module.exports={patchSource,applyPatch,target,patches};
if(require.main===module)console.log('Firebase verifier compatibility: '+JSON.stringify(applyPatch()));
