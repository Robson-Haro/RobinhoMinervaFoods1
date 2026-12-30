import React, { useState } from 'react'
import App from './App'
import './portal.css'

type SystemCard = {
  name: string
  description: string
  href: string
}

const systems: SystemCard[] = [
  {
    name: 'Roadmap da Vaga',
    description: 'Transforme o Time to Fill em um plano visual, automático e pronto para compartilhar.',
    href: 'https://cronograma-de-vagas.vercel.app/',
  },
  {
    name: 'Kairós',
    description: 'Cruze candidatos, vagas e requisitos para ampliar o aproveitamento interno.',
    href: 'https://minerva-foods-kairos.vercel.app/',
  },
  {
    name: 'Eureka',
    description: 'Localize e organize perfis públicos do LinkedIn para acelerar o hunting de talentos.',
    href: 'https://olho-de-guia.vercel.app/',
  },
  {
    name: 'Hakol Hunter',
    description: 'Acelere a busca ativa de profissionais com apoio de um agente especializado.',
    href: 'https://maia.minervafoods.com/c/new?agent_id=agent_sXlRSZueB9PGxl-69l8wV',
  },
]

export default function Portal() {
  const [enteredRobinho, setEnteredRobinho] = useState(false)
  const [started, setStarted] = useState(false)
  const [show, setShow] = useState(false)
  const [autorizado, setAutorizado] = useState(false)
  const [busy,setBusy] = useState(true)
  const [senha,setSenha] = useState('')
  const [erroSenha,setErroSenha] = useState('')

  React.useEffect(()=>{
    const cancel = new AbortController()
    const expire = () => {
      setEnteredRobinho(false); setStarted(false); setAutorizado(false)
      setErroSenha('Sessão encerrada. Entre novamente.')
    }
    window.addEventListener('robinho:expired',expire)
    fetch('/api/gupy?action=session',{signal:cancel.signal,cache:'no-store'})
      .then(async r => {if(r.ok && (await r.json()).ok && !cancel.signal.aborted)setAutorizado(true)})
      .catch(()=>{})
      .finally(()=>{if(!cancel.signal.aborted)setBusy(false)})
    return ()=>{cancel.abort(); window.removeEventListener('robinho:expired',expire)}
  },[])

  async function access(login:boolean) {
    if(busy)return
    setBusy(true)
    setErroSenha('')
    try {
      const r=await fetch('/api/gupy?action='+(login?'login':'logout'),{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(login?{password:senha}:{})
      })
      const result=await r.json()
      if(!r.ok || !result.ok){setErroSenha(result.error || 'Não foi possível concluir. Tente novamente.');return}
      setSenha('');setShow(false);setStarted(false);setEnteredRobinho(false);setAutorizado(login)
    } catch {setErroSenha('Não foi possível conectar. Verifique a conexão e tente novamente.')}
    finally {setBusy(false)}
  }

  const brand = <div className="ta-brand"><b>Minerva Foods</b><span aria-hidden="true">/</span> Talent Acquisition</div>
  const waves = <svg aria-hidden="true" className="ta-waves" viewBox="0 0 600 330" preserveAspectRatio="none">
    <defs><linearGradient id="ta-spectrum" x2="1" y2="0"><stop stopColor="#7eacff"/><stop offset=".68" stopColor="#85ffe0"/><stop offset="1" stopColor="#d2fffe"/></linearGradient></defs>
    <g fill="none" stroke="url(#ta-spectrum)" strokeWidth="1.4">
      {Array.from({length:42},(_,i) => <path key={i} d={`M-10 ${45+i*5} C160 ${300+i*4} 230 ${-145+i*11} 365 ${118+i*2} S545 ${244-i*6} 620 ${80+i*5}`} opacity={.45+i/90}/>)}
    </g>
  </svg>

  if (!autorizado) return <main className="ta-portal ta-login">
    <div className="ta-entry">
      <section className="ta-cover">
        {brand}
        <h1>Gestão de <br/>talentos<span>.</span></h1>
        <p>Planejamento de vagas, busca de profissionais e triagem na Gupy.</p>
        {waves}
      </section>
      <form onSubmit={e=>{e.preventDefault();void access(true)}} className="ta-form">
        <div className="ta-lock"><svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" strokeWidth="2" fill="none" aria-hidden="true"><rect x="4" y="10" width="16" height="12" rx="3"/><path d="M7 10V7a5 5 0 0110 0v3M12 14v4"/></svg>Acesso restrito</div>
        <h2>Entrar no portal</h2>
        <label htmlFor="senha-acesso">Senha de acesso</label>
        <div className="ta-field">
          <input id="senha-acesso" required autoComplete="current-password" type={show?'text':'password'} value={senha} onChange={e=>{setSenha(e.target.value);setErroSenha('')}} aria-invalid={!!erroSenha} />
          <button type="button" onClick={()=>setShow(!show)}>{show?'Ocultar':'Mostrar'}</button>
        </div>
        {erroSenha && <p role="alert">{erroSenha}</p>}
        <button type="submit" disabled={busy} className="ta-go">{busy?"Aguarde…":"Entrar"} <span aria-hidden="true">→</span></button>
      </form>
    </div>
  </main>

  function navigate(enter: boolean) {
    if (enter) setStarted(true)
    setEnteredRobinho(enter)
    requestAnimationFrame(() => {
      document.getElementById(enter?'ta-back':'ta-start')?.focus({preventScroll:true})
      window.scrollTo(0,0)
    })
  }
  return <>
    {started && <div className="robinho-shell" hidden={!enteredRobinho}>
      <button id="ta-back" className="portal-return" onClick={()=>navigate(false)} aria-label="Voltar ao portal"><span aria-hidden="true">‹</span> Portal</button>
      <App/>
    </div>}
    {!enteredRobinho && <main className="ta-portal">
      <div className="ta-hub">
        <header>{brand}<button className="ta-logout" disabled={busy} onClick={()=>void access(false)}>Sair</button></header>
        {erroSenha && <p role="alert">{erroSenha}</p>}
        <h1>Sistemas de seleção</h1>
        <button id="ta-start" className="ta-cover" onClick={()=>navigate(true)}>
          <strong>Robinho</strong>
          <span>Configure os filtros, faça a triagem na Gupy e revise os resultados.</span>
          <b>{started?'Retomar':'Abrir'} Robinho　→</b>
          {waves}
        </button>
        <nav aria-label="Outros sistemas, abrem em nova aba">
          {systems.map(s=><a key={s.name} href={s.href} target="_blank" rel="noopener noreferrer">
            <strong>{s.name} <span aria-hidden="true">↗</span></strong>
            <span>{s.description}</span>
          </a>)}
        </nav>
      </div>
    </main>}
  </>
}
