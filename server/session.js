import {createHmac,randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
const derive = promisify(scrypt)
const lifetime = 8 * 3600
const cookie = '__Host-robinho'
const attributes = 'Path=/; HttpOnly; Secure; SameSite=Strict'
const sign = (key, payload) => createHmac('sha256',key).update(payload).digest('hex')
const equal = (a,b) => /^[a-f0-9]{64}$/.test(a) && timingSafeEqual(Buffer.from(a,'hex'), Buffer.from(b,'hex'))

// Returns true only for authenticated requests that still need the Gupy handler.
export async function authorize(req,res) {
  res.setHeader('Cache-Control','private, no-store')
  const finish = (code, error) => {
    res.status(code).json(error ? {error} : {ok:true})
    return false
  }
  const post=req.method==='POST'
  if(post && !/^application\/json(?:;|$)/i.test(req.headers?.['content-type'] || ''))return finish(415,'Envie JSON.')
  if(req.headers?.['sec-fetch-site']==='cross-site')return finish(403,'Origem inválida.')
  const action=req.query.action
  if(post && action==='logout'){
    res.setHeader('Set-Cookie',cookie+'=; Max-Age=0; '+attributes)
    return finish(200)
  }
  const config=process.env.ROBINHO_PORTAL_AUTH || ''
  if(!/^[a-f0-9]{36}\.[a-f0-9]{64}\.[a-f0-9]{64}$/.test(config))return finish(503,'Acesso do portal não configurado neste ambiente.')
  const [salt, verifier, key]=config.split('.')
  const now=Math.floor(Date.now()/1000)
  if(post && action==='login'){
    const password=req.body?.password
    if(typeof password!=='string'||!password||password.length>256)return finish(401,'Senha inválida.')
    const result=await derive(password,salt,32)
    if(!equal(verifier,result.toString('hex')))return finish(401,'Senha inválida.')
    const payload=(now+lifetime)+'.'+randomBytes(16).toString('hex')
    res.setHeader('Set-Cookie',cookie+'='+payload+'.'+sign(key,payload)+'; '+attributes)
    return finish(200)
  }
  const value=(req.headers?.cookie||'').split(/;\s*/).find(part=>part.startsWith(cookie+'='))?.slice(cookie.length+1)||''
  const [expires,nonce,mac]=value.split('.')
  if(!/^\d{10}\.[a-f0-9]{32}\.[a-f0-9]{64}$/.test(value) || Number(expires)<=now || !equal(mac,sign(key,expires+'.'+nonce)))return finish(401,'Sessão encerrada. Entre novamente no portal.')
  if(action==='session')return finish(200)
  return true
}
