// Ipad no Kanji - API de comptes et de synchronisation (Cloudflare Worker + KV)
// Liaison KV requise : nom de variable "KV".
const CORS={'access-control-allow-origin':'*','access-control-allow-headers':'content-type, authorization','access-control-allow-methods':'GET, POST, PUT, OPTIONS','access-control-max-age':'86400'};
const J=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{...CORS,'content-type':'application/json','x-content-type-options':'nosniff','cache-control':'no-store'}});
const readJson=async req=>{ const t=await req.text(); if(t.length>3000) throw new Error('big'); return JSON.parse(t||'{}'); };
const enc=new TextEncoder();
const b64=u=>btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
async function hash(pw,salt){
  const k=await crypto.subtle.importKey('raw',enc.encode(pw),'PBKDF2',false,['deriveBits']);
  return b64(await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt,iterations:100000},k,256));
}
const same=(a,b)=>{ if(a.length!==b.length) return false; let d=0; for(let i=0;i<a.length;i++) d|=a.charCodeAt(i)^b.charCodeAt(i); return d===0; };
const mail=e=>String(e||'').trim().toLowerCase();
const okMail=e=>/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)&&e.length<=120;
async function newToken(env,email){
  const t=b64(crypto.getRandomValues(new Uint8Array(32))).replace(/[^A-Za-z0-9]/g,'');
  await env.KV.put('tok:'+t,email,{expirationTtl:60*86400});
  return t;
}
async function who(req,env){
  const a=req.headers.get('authorization')||''; const t=a.startsWith('Bearer ')?a.slice(7):'';
  if(!t||t.length>80) return null;
  const e=await env.KV.get('tok:'+t);
  if(!e) return null;
  if(!(await env.KV.get('user:'+e))) return null; // compte supprimé : le jeton ne vaut plus rien
  return e;
}
// Compteur à durée limitée (clé KV). Renvoie true si la limite est dépassée.
async function hit(env,key,max,ttl){
  const n=+(await env.KV.get(key)||0);
  if(n>=max) return true;
  await env.KV.put(key,String(n+1),{expirationTtl:Math.max(60,ttl)});
  return false;
}
const day=()=>new Date().toISOString().slice(0,10);
const ipOf=req=>req.headers.get('cf-connecting-ip')||'x';

// ---- amis : pseudo, code ami, demandes, résumé de progression ----
const ALPHA='ABCDEFGHJKLMNPQRSTUVWXYZ23456789', MAXF=50;
const genCode=()=>[...crypto.getRandomValues(new Uint8Array(6))].map(x=>ALPHA[x%32]).join('');
const cleanNick=s=>String(s||'').replace(/[\u0000-\u001f\u007f<>&"'`\\]/g,'').replace(/\s+/g,' ').trim().slice(0,20);
const cleanCode=s=>String(s||'').toUpperCase().replace(/[^A-Z0-9]/g,'').slice(0,8);
const num=(v,max)=>Math.max(0,Math.min(max,Math.floor(+v||0)));
const cleanSum=s=>{ s=s&&typeof s==='object'?s:{}; const wk=(Array.isArray(s.week)?s.week:[]).slice(0,7).map(x=>num(x,9999)); while(wk.length<7) wk.push(0);
  return {streak:num(s.streak,9999),best:num(s.best,9999),learned:num(s.learned,3000),seen:num(s.seen,3000),days:num(s.days,99999),week:wk}; };
const jget=async(env,k,d)=>{ const v=await env.KV.get(k); if(!v) return d; try{ return JSON.parse(v); }catch(_){ return d; } };
const getFr=async(env,e)=>{ const f=await jget(env,'fr:'+e,null)||{}; return {f:f.f||[],i:f.i||[],o:f.o||[],b:f.b||[]}; };
const putFr=(env,e,f)=>env.KV.put('fr:'+e,JSON.stringify(f));
const emailOf=(env,code)=>env.KV.get('code:'+code);
const without=(a,c)=>a.filter(x=>x!==c);
async function relate(env,me,mp,code,fn){ // applique fn(mesRelations, sesRelations) des deux côtés
  const te=await emailOf(env,code); if(!te) return null;
  const a=await getFr(env,me), b=await getFr(env,te); fn(a,b,mp.code,code);
  await putFr(env,me,a); await putFr(env,te,b); return te;
}
async function friendRoutes(req,env,p,e){
  const mp=await jget(env,'prof:'+e,null);
  if(p==='/profile'&&req.method==='POST'){
    const b=await readJson(req); const nick=b.nick!==undefined?cleanNick(b.nick):(mp&&mp.nick)||'';
    if(nick.length<2) return J({error:'Choisis un pseudo de 2 à 20 caractères.'},400);
    if(await hit(env,'pf:'+e+':'+Math.floor(Date.now()/3600000),60,3600)) return J({error:'Trop de mises à jour. Réessaie plus tard.'},429);
    let code=mp&&mp.code; if(!code){ for(let i=0;i<8&&!code;i++){ const c=genCode(); if(!(await emailOf(env,c))){ code=c; await env.KV.put('code:'+c,e); } } if(!code) return J({error:'Erreur serveur.'},500); }
    const np={nick,code,vis:b.vis!==undefined?!!b.vis:(mp?mp.vis!==false:true),sum:b.sum!==undefined?cleanSum(b.sum):(mp&&mp.sum)||null,upd:Date.now()};
    const old=mp?JSON.stringify({...mp,upd:0}):''; if(old!==JSON.stringify({...np,upd:0})) await env.KV.put('prof:'+e,JSON.stringify(np));
    return J({ok:true,code,nick,vis:np.vis});
  }
  if(p==='/friends'&&req.method==='GET'){
    if(!mp) return J({me:null,friends:[],incoming:[],outgoing:[],blocked:[],claps:[]});
    const fr=await getFr(env,e); const view=async(c,full)=>{ const te=await emailOf(env,c); if(!te) return null; const q=await jget(env,'prof:'+te,null); if(!q) return null;
      const o={code:c,nick:q.nick}; if(full){ o.hidden=q.vis===false; o.sum=q.vis===false?null:q.sum; o.upd=q.vis===false?0:q.upd; } return o; };
    const L=async(a,full)=>(await Promise.all(a.map(c=>view(c,full)))).filter(Boolean);
    const cl=await jget(env,'claps:'+mp.code,null); const today=day(); const from=cl&&cl.d===today?cl.from:[];
    const claps=(await L(from,false)).map(x=>x.nick);
    return J({me:{code:mp.code,nick:mp.nick,vis:mp.vis!==false},friends:await L(fr.f,true),incoming:await L(fr.i,false),outgoing:await L(fr.o,false),blocked:await L(fr.b,false),claps});
  }
  if(!p.startsWith('/friends/')||req.method!=='POST') return null;
  if(!mp) return J({error:'Choisis d’abord un pseudo.'},400);
  const b=await readJson(req), code=cleanCode(b.code), act=p.slice(9);
  if(code.length<4) return J({error:'Code invalide.'},400);
  if(await hit(env,'fa:'+e+':'+day(),150,86400)) return J({error:'Trop d’actions aujourd’hui. Réessaie demain.'},429);
  if(act==='add'){
    if(code===mp.code) return J({error:'C’est ton propre code.'},400);
    const te=await emailOf(env,code); const NF={error:'Code introuvable.'};
    if(!te) return J(NF,404);
    const a=await getFr(env,e), t=await getFr(env,te);
    if(t.b.includes(mp.code)) return J(NF,404);
    if(a.b.includes(code)) a.b=without(a.b,code);
    if(a.f.includes(code)) return J({ok:true,state:'friends'});
    if(a.i.includes(code)){ if(a.f.length>=MAXF||t.f.length>=MAXF) return J({error:'Limite de '+MAXF+' amis atteinte.'},429); a.i=without(a.i,code); t.o=without(t.o,mp.code); a.f.push(code); t.f.push(mp.code); await putFr(env,e,a); await putFr(env,te,t); return J({ok:true,state:'friends'}); }
    if(a.o.includes(code)) return J({ok:true,state:'pending'});
    if(a.f.length+a.o.length>=MAXF) return J({error:'Trop d’amis ou de demandes en attente.'},429);
    if(t.i.length>=MAXF) return J({error:'Cette personne a déjà trop de demandes.'},429);
    a.o.push(code); t.i.push(mp.code); await putFr(env,e,a); await putFr(env,te,t); return J({ok:true,state:'pending'});
  }
  if(act==='accept'){
    const te=await emailOf(env,code); if(!te) return J({error:'Code introuvable.'},404);
    const a=await getFr(env,e), t=await getFr(env,te);
    if(!a.i.includes(code)) return J({error:'Aucune demande de cette personne.'},404);
    if(a.f.length>=MAXF||t.f.length>=MAXF) return J({error:'Limite de '+MAXF+' amis atteinte.'},429);
    a.i=without(a.i,code); t.o=without(t.o,mp.code); if(!a.f.includes(code)) a.f.push(code); if(!t.f.includes(mp.code)) t.f.push(mp.code);
    await putFr(env,e,a); await putFr(env,te,t); return J({ok:true});
  }
  if(act==='remove'||act==='block'){
    const rm=(a,t,me,c)=>{ a.f=without(a.f,c);a.i=without(a.i,c);a.o=without(a.o,c); t.f=without(t.f,me);t.i=without(t.i,me);t.o=without(t.o,me); if(act==='block'&&!a.b.includes(c)&&a.b.length<200) a.b.push(c); };
    const te=await relate(env,e,mp,code,rm); if(!te){ const a=await getFr(env,e); rm(a,{f:[],i:[],o:[]},mp.code,code); await putFr(env,e,a); }
    return J({ok:true});
  }
  if(act==='unblock'){ const a=await getFr(env,e); a.b=without(a.b,code); await putFr(env,e,a); return J({ok:true}); }
  if(act==='clap'){
    const a=await getFr(env,e); if(!a.f.includes(code)) return J({error:'Cette personne n’est pas dans tes amis.'},404);
    if(await hit(env,'cl:'+e+':'+code+':'+day(),1,86400)) return J({ok:true,already:true});
    const cl=await jget(env,'claps:'+code,null); const d=day(); const from=cl&&cl.d===d?cl.from:[]; if(!from.includes(mp.code)&&from.length<100) from.push(mp.code);
    await env.KV.put('claps:'+code,JSON.stringify({d,from}),{expirationTtl:172800}); return J({ok:true});
  }
  return J({error:'Introuvable.'},404);
}
const MAX_REG_IP=3, MAX_REG_DAY=150, MAX_LOGIN_IP=30;
export default {
  async fetch(req,env){
    if(req.method==='OPTIONS') return new Response(null,{status:204,headers:CORS});
    const url=new URL(req.url), p=url.pathname;
    try{
      if(p==='/register'&&req.method==='POST'){
        const {email,password}=await readJson(req); const e=mail(email);
        if(!okMail(e)) return J({error:'Adresse e-mail invalide.'},400);
        if(typeof password!=='string'||password.length<8) return J({error:'Le mot de passe doit faire au moins 8 caractères.'},400);
        if(password.length>128) return J({error:'Mot de passe trop long (128 caractères maximum).'},400);
        if(await hit(env,'rg:'+ipOf(req)+':'+day(),MAX_REG_IP,86400)) return J({error:'Trop de créations de compte depuis cette connexion aujourd’hui. Réessaie demain.'},429);
        if(await hit(env,'rgall:'+day(),MAX_REG_DAY,86400)) return J({error:'Les inscriptions sont complètes pour aujourd’hui. Réessaie demain.'},429);
        if(await env.KV.get('user:'+e)) return J({error:'Un compte existe déjà avec cette adresse. Connecte-toi.'},409);
        const salt=crypto.getRandomValues(new Uint8Array(16));
        await env.KV.put('user:'+e,JSON.stringify({salt:b64(salt),hash:await hash(password,salt),created:Date.now()}));
        return J({token:await newToken(env,e),email:e});
      }
      if(p==='/login'&&req.method==='POST'){
        const {email,password}=await readJson(req); const e=mail(email);
        if(!okMail(e)||typeof password!=='string'||password.length>128) return J({error:'E-mail ou mot de passe incorrect.'},401);
        if(await hit(env,'lg:'+ipOf(req)+':'+Math.floor(Date.now()/900000),MAX_LOGIN_IP,900)) return J({error:'Trop d’essais. Réessaie dans 15 minutes.'},429);
        const fk='fail:'+e, fails=+(await env.KV.get(fk)||0);
        if(fails>=8) return J({error:'Trop d’essais. Réessaie dans 15 minutes.'},429);
        const u=JSON.parse(await env.KV.get('user:'+e)||'null');
        const good=u&&same(await hash(String(password||''),unb64(u.salt)),u.hash);
        if(!good){ await env.KV.put(fk,String(fails+1),{expirationTtl:900}); return J({error:'E-mail ou mot de passe incorrect.'},401); }
        await env.KV.delete(fk);
        return J({token:await newToken(env,e),email:e});
      }
      if(p==='/data'){
        const e=await who(req,env); if(!e) return J({error:'Session expirée. Reconnecte-toi.'},401);
        if(req.method==='GET'){ const d=await env.KV.get('data:'+e); return J({json:d,ok:true}); }
        if(req.method==='PUT'){
          const body=await req.text(); if(body.length>600000) return J({error:'Données trop volumineuses.'},413);
          const {json}=JSON.parse(body); if(typeof json!=='string') return J({error:'Format invalide.'},400);
          let o; try{ o=JSON.parse(json); }catch(_){ return J({error:'Format invalide.'},400); }
          if(!o||typeof o!=='object'||Array.isArray(o)) return J({error:'Format invalide.'},400);
          if(await hit(env,'put:'+e+':'+Math.floor(Date.now()/3600000),240,3600)) return J({error:'Trop de synchronisations. Réessaie dans une heure.'},429);
          await env.KV.put('data:'+e,json); return J({ok:true});
        }
      }
      if(p==='/profile'||p==='/friends'||p.startsWith('/friends/')){
        const e=await who(req,env); if(!e) return J({error:'Session expirée. Reconnecte-toi.'},401);
        const r=await friendRoutes(req,env,p,e); if(r) return r;
      }
      if(p==='/delete'&&req.method==='POST'){
        const e=await who(req,env); if(!e) return J({error:'Session expirée. Reconnecte-toi.'},401);
        const {password}=await readJson(req);
        const u=JSON.parse(await env.KV.get('user:'+e)||'null');
        if(!u||typeof password!=='string'||password.length>128||!same(await hash(password,unb64(u.salt)),u.hash)) return J({error:'Mot de passe incorrect.'},401);
        const mp=await jget(env,'prof:'+e,null);
        if(mp){ const fr=await getFr(env,e); for(const c of [...fr.f,...fr.i,...fr.o]){ const te=await emailOf(env,c); if(!te) continue; const t=await getFr(env,te); t.f=without(t.f,mp.code); t.i=without(t.i,mp.code); t.o=without(t.o,mp.code); await putFr(env,te,t); }
          await env.KV.delete('code:'+mp.code); await env.KV.delete('prof:'+e); await env.KV.delete('claps:'+mp.code); }
        await env.KV.delete('fr:'+e);
        await env.KV.delete('data:'+e); await env.KV.delete('user:'+e);
        return J({ok:true});
      }
      if(p==='/logout'&&req.method==='POST'){
        const a=req.headers.get('authorization')||''; if(a.startsWith('Bearer ')) await env.KV.delete('tok:'+a.slice(7)); return J({ok:true});
      }
      if(p==='/'||p==='/ping') return J({ok:true,service:'ipadkanji-api'});
      return J({error:'Introuvable.'},404);
    }catch(err){ return J({error:err&&err.message==='big'?'Requête trop volumineuse.':'Erreur serveur.'},err&&err.message==='big'?413:500); }
  }
};
