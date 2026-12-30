import {jobDescription} from './lib/job-description'
import React, { useState, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import i18n, { LANGS } from './i18n'
import { parseArquivo, autoMapear, mapearCandidato, exportarCSV } from './lib/parser'
import { Review } from './Review'
import { calcularScore, sugerirRequisitos, type ConfigTriagem, type DadosCandidato } from './lib/engine'
import { mapearPerfilGupy } from './lib/gupy-profile'
import { salvarProcesso, criarTriagem, salvarCandidatos, listarCandidatos } from './lib/db'
import { type Candidato } from './lib/supabase'

type Nav = 'dashboard' | 'params' | 'triagem' | 'results' | 'whatsapp' | 'gupy' | 'config'
type Classificacao = 'aprovado' | 'potencial' | 'reprovado' | 'pendente'
// Critérios sem configuração ficam neutros. A decisão deve ser dominada por
// aderência comprovada à função, experiência relevante e localização quando aplicável.
const PESOS_PADRAO = { d1:55, d2:0, d3:25, d4:0, d5:0, d8:0, d9:0, d10:20 }
const BADGE_COLORS: Record<string, string> = { aprovado:'46,204,113', potencial:'136,210,255', reprovado:'255,156,170', pendente:'187,198,220' }

function Badge({ children, color }: { children: React.ReactNode; color: string }) {
  return <span style={{ display:'inline-flex', alignItems:'center', padding:'3px 10px', borderRadius:20, fontSize:11, fontWeight:600, background:`rgba(${color},0.14)`, color:`rgb(${color})`, border:`0.5px solid rgba(${color},0.3)` }}>{children}</span>
}
function ScoreBar({ value, color }: { value: number; color: string }) {
  return <div style={{ display:'flex', alignItems:'center', gap:6 }}><div style={{ width:60, height:5, borderRadius:3, background:'rgba(255,255,255,0.08)', overflow:'hidden' }}><div style={{ width:`${value}%`, height:'100%', background:`rgb(${color})`, borderRadius:3 }} /></div><span style={{ fontSize:13, fontWeight:600, color:`rgb(${color})` }}>{value}</span></div>
}
function Alerta({ msg, tipo }: { msg: string; tipo: 'success'|'warn'|'info' }) {
  const c = tipo==='success'?'46,204,113':tipo==='warn'?'230,126,34':'52,152,219'
  return <div style={{ padding:'10px 14px', borderRadius:10, fontSize:13, display:'flex', gap:8, background:`rgba(${c},0.1)`, border:`0.5px solid rgba(${c},0.25)`, color:`rgb(${c})`, marginBottom:'1rem' }}>{msg}</div>
}

type DadosVagaImportada = { nome: string; cargo: string; descritivo: string; obrigatorios: string[] }

function limparCargoGupy(valor: unknown): string {
  return String(valor || '')
    .replace(/^\s*\d+\s*[-–:]\s*/, '')
    .replace(/\(?\s*banco\s+de\s+talentos\s*\)?/gi, '')
    .replace(/\bcontrata[çc][ãa]o\s*:\s*(pj|clt)\s*[|:-]?/gi, '')
    .replace(/\s+/g, ' ').replace(/^[-–|:\s]+|[-–|:\s]+$/g, '').trim()
}

function termosObrigatoriosDaVaga(vaga: any): string[] {
  // Só sugerimos termos técnicos inequívocos encontrados nos pré-requisitos da vaga.
  // O recrutador pode ajustar antes da triagem; isso evita transformar texto genérico em bloqueio.
  return sugerirRequisitos(jobDescription(vaga).available
    .filter(part=>part.key==='prerequisites'||part.key==='relevantExperiences')
    .map(part=>part.text).join('\n'))
}

function dadosDaVaga(job: any): DadosVagaImportada {
  const cargo = limparCargoGupy(job?.roleName || job?.role?.name || job?.name)
  const descritivo = jobDescription(job).criteria
  return { nome: limparCargoGupy(job?.name), cargo, descritivo, obrigatorios: termosObrigatoriosDaVaga(job) }
}

async function requestGupy(url:string, init?:RequestInit){
  const response=await fetch(url,init)
  if(response.status===401)window.dispatchEvent(new Event('robinho:expired'))
  return response
}

function JobDescription({job}:{job:Record<string,unknown>}) {
  const {available,missing}=jobDescription(job)
  return <>
    {!!missing.length && <p role="status" className="rb-description-note">Seções não identificadas na Gupy: {missing.join(' e ')}. Confira os critérios em “Revisar critérios da vaga” antes de triar.</p>}
    {!!available.length && <details className="rb-description" key={String(job.id)}>
      <summary>Descrição da vaga</summary>
      {available.map(part=><section key={part.key}><h4>{part.title}</h4><p>{part.text}</p></section>)}
    </details>}
  </>
}

export default function App() {
  const { t } = useTranslation()
  const [nav, setNav] = useState<Nav>('gupy')
  const [lang, setLang] = useState(localStorage.getItem('robinho_lang') || 'pt')
  const [pesos, setPesos] = useState(PESOS_PADRAO)
  const [pNome, setPNome] = useState('')
  const [pResp, setPResp] = useState('Robson Ramos')
  const [pCargo, setPCargo] = useState('')
  const [pDesc, setPDesc] = useState('')
  const [pSens, setPSens] = useState<'strict'|'normal'|'flex'>('normal')
  const [limAp, setLimAp] = useState(70)
  const [limPot, setLimPot] = useState(40)
  const [d8elim, setD8elim] = useState(false)
  const [d4ativo, setD4ativo] = useState(false)
  const [d9i1, setD9i1] = useState('Não Aplicável'); const [d9n1, setD9n1] = useState('avancado')
  const [d9i2, setD9i2] = useState('Não Aplicável'); const [d9n2, setD9n2] = useState('intermediario')
  const [d10cidades, setD10cidades] = useState('')
  const [salMin, setSalMin] = useState('')
  const [conhec, setConhec] = useState<string[]>(['','','','','',''])
  const [conhecObrig, setConhecObrig] = useState<string[]>(['','','','','',''])
  const [cargosCompativeis, setCargosCompativeis] = useState('')
  const [termosExcluidos, setTermosExcluidos] = useState('')
  const [salMax, setSalMax] = useState('')
  const [alert, setAlert] = useState<{msg:string;tipo:'success'|'warn'|'info'}|null>(null)
  const [processoId, setProcessoId] = useState<string|null>(null)
  const [configAtiva, setConfigAtiva] = useState(false)
  const [keywords, setKeywords] = useState<string[]>([])
  const [csvCols, setCsvCols] = useState<string[]>([])
  const [csvRows, setCsvRows] = useState<Record<string,string>[]>([])
  const [mapeamento, setMapeamento] = useState<Record<string,string>>({})
  const [dropText, setDropText] = useState('')
  const [step, setStep] = useState(1)
  const [progresso, setProgresso] = useState(0)
  const [processando, setProcessando] = useState(false)
  const [candidatos, setCandidatos] = useState<(Candidato & { rank?: number })[]>([])
  const [filtro, setFiltro] = useState<'todos'|Classificacao>('todos')
  // Estados Gupy
  const [gJobs, setGJobs] = useState<{id:number;name:string}[]>([])
  const [gJobId, setGJobId] = useState('')
  const [gSteps, setGSteps] = useState<{id:number;name:string}[]>([])
  const [gStepId, setGStepId] = useState('')
  const [gCands, setGCands] = useState<any[]>([])
  const [gSel, setGSel] = useState<Record<string, boolean>>({})
  const [gLoading, setGLoading] = useState(false)
  const [gStatus, setGStatus] = useState('')
  const [gMoveLog, setGMoveLog] = useState<string[]>([])
  const [gBuscaId, setGBuscaId] = useState('')
  const [gVagaInfo, setGVagaInfo] = useState<any>(null)
  const [criteriosVagaId, setCriteriosVagaId] = useState('')
  const [moved,setMoved]=useState<string[]>([])
  const [screening,setScreening]=useState(false)
  const [screenCount,setScreenCount]=useState('')
  const moveLock=React.useRef(false)
  const menu=React.useRef<HTMLDivElement>(null)
  const differentCode=!!gJobId && !!gBuscaId.trim() && gBuscaId.trim()!==gJobId
  const jobLabel=gVagaInfo?.name || gJobs.find(j=>String(j.id)===gJobId)?.name
  function resetReview() {
    setGCands([]); setGSel({}); setGSteps([]); setGStepId('');setMoved([]);setGMoveLog([])
    setGStatus('');setScreenCount('')
  }
  function selectJob(id:string){
    setGJobId(id)
    if(id!==gJobId){
      resetReview()
      setGVagaInfo(null);setCandidatos([]);setFiltro('todos')
    }
  }
  useEffect(()=>{
    const bar=menu.current
    if(!bar) return
    const position=()=>{
      const active=bar.querySelector<HTMLButtonElement>('[aria-current=page]')
      if(!active)return
      bar.style.setProperty('--offset',active.offsetLeft+'px')
      bar.style.setProperty('--width',active.offsetWidth+'px')
      active.scrollIntoView({block:'nearest',inline:'nearest'})
    }
    position()
    const observer=new ResizeObserver(position)
    observer.observe(bar)
    return ()=>observer.disconnect()
  },[nav,lang])
  function invalidateReview(){
    setConfigAtiva(false)
    if(gCands.length && !gLoading){resetReview();setCandidatos([]);setGStatus('Os critérios mudaram. Inicie uma nova triagem para atualizar os perfis.')}
  }
  const clearFilters=()=>{
    setConhecObrig(Array(6).fill(''));setConhec(Array(6).fill(''));setCargosCompativeis('')
    setTermosExcluidos(''); setSalMin(''); setSalMax('');setD10cidades('')
    setD9i1('Não Aplicável');setD9i2('Não Aplicável');setD8elim(false);setD4ativo(false)
  }

  const mudarIdioma = (l: string) => { setLang(l); localStorage.setItem('robinho_lang', l); i18n.changeLanguage(l) }
  const mostrarAlerta = (msg: string, tipo: 'success'|'warn'|'info' = 'success') => { setAlert({ msg, tipo }); setTimeout(() => setAlert(null), 3500) }
  const somaPesos = Object.values(pesos).reduce((s, v) => s + v, 0)
  const pct = (v: number, t: number) => t ? Math.round(v/t*100) : 0

  useEffect(() => {
    if (pDesc.length < 30) { setKeywords([]); return }
    const words = pDesc.toLowerCase().replace(/[^a-záàãâéêíóôõúüç\s]/g,' ').split(/\s+/).filter(w=>w.length>4)
    const freq: Record<string,number> = {}; words.forEach(w => freq[w]=(freq[w]||0)+1)
    setKeywords(Object.entries(freq).sort((a,b)=>b[1]-a[1]).slice(0,18).map(([w])=>w))
  }, [pDesc])

  const construirConfig = (vagaImportada?: DadosVagaImportada): ConfigTriagem => {
    // O React ainda não aplicou os resets desta execução quando a importação resolve.
    if (vagaImportada && criteriosVagaId && criteriosVagaId!==gJobId) {
      return {
        descritivo:vagaImportada.descritivo, cargo_buscado:vagaImportada.cargo,
        sensibilidade:'normal', limiar_aprovado:70, limiar_potencial:40,
        pesos:PESOS_PADRAO,
        config:{cargo_obrigatorio:true,conhecimentos_obrigatorios:vagaImportada.obrigatorios}
      }
    }
    const obrigatoriosManuais = conhecObrig.map(item => item.trim()).filter(Boolean)
    const obrigatorios = obrigatoriosManuais.length ? obrigatoriosManuais : (vagaImportada?.obrigatorios || [])
    return {
      descritivo: vagaImportada ? vagaImportada.descritivo : pDesc,
      cargo_buscado: vagaImportada ? vagaImportada.cargo : pCargo,
      sensibilidade: pSens,
      limiar_aprovado: limAp,
      limiar_potencial: limPot,
      pesos,
      config: {
        d8_ativo:d8elim, d8_eliminatorio:d8elim, d4_ativo:d4ativo,
        d9_idioma1:d9i1, d9_nivel1:d9n1, d9_idioma2:d9i2, d9_nivel2:d9n2,
        d10_cidades:d10cidades.split(',').map(s=>s.trim()).filter(Boolean),
        salario_min:salMin?parseFloat(salMin):undefined, salario_max:salMax?parseFloat(salMax):undefined,
        conhecimentos:conhec.map(s=>s.trim()).filter(Boolean),
        conhecimentos_obrigatorios:obrigatorios,
        cargos_compativeis:cargosCompativeis.split(',').map(s=>s.trim()).filter(Boolean),
        termos_excluidos:termosExcluidos.split(',').map(s=>s.trim()).filter(Boolean),
        cargo_obrigatorio:true,
      },
    }
  }

  const aplicarDadosDaVaga = (job: any): DadosVagaImportada => {
    const vaga = dadosDaVaga(job)
    setPNome(vaga.nome || '')
    setPCargo(vaga.cargo || '')
    setPDesc(vaga.descritivo || '')
    setCriteriosVagaId(String(job?.id || ''))
    if (criteriosVagaId!==String(job?.id)) {
      if(criteriosVagaId) {
        clearFilters()
        setPesos(PESOS_PADRAO);setPSens('normal');setLimAp(70);setLimPot(40)
      }
      if(criteriosVagaId || !conhecObrig.some(item=>item.trim())){
        setConhecObrig([...vaga.obrigatorios, ...Array(Math.max(0, 6 - vaga.obrigatorios.length)).fill('')])
      }
      setProcessoId(null);setConfigAtiva(false)
    }

    return vaga
  }

  const salvarConfig = async () => {
    // Os valores da tela já são os parâmetros usados pela triagem nesta sessão.
    // A persistência em nuvem é complementar e não deve impedir a ativação visual.
    setConfigAtiva(true)
    mostrarAlerta('✅ Configuração ativada com sucesso!')
    try {
      const cfg = construirConfig()
      const p = await salvarProcesso({ id: processoId||undefined, nome: pNome||'Processo sem nome', responsavel: pResp, cargo_buscado: cfg.cargo_buscado, descritivo: cfg.descritivo, sensibilidade: pSens, limiar_aprovado: limAp, limiar_potencial: limPot, pesos, config:cfg.config, idioma: lang as 'pt'|'en'|'es' })
      if (p) setProcessoId(p.id)
    } catch (e) {
      console.warn('[Robinho] Configuração ativa na sessão; nuvem indisponível.', e)
    }
  }

  const handleFile = async (file: File) => {
    setDropText(`✅ ${file.name} — ${(file.size/1024).toFixed(1)} KB`)
    const result = await parseArquivo(file)
    setCsvCols(result.colunas); setCsvRows(result.rows); setMapeamento(autoMapear(result.colunas)); setStep(3)
  }

  const iniciarTriagem = async () => {
    if (!csvRows.length) return
    setProcessando(true); setProgresso(0)
    const cfg = construirConfig()
    const dadosMap: DadosCandidato[] = csvRows.map(r => mapearCandidato(r, mapeamento))
    const resultados = dadosMap.map((d, i) => { const r = calcularScore(cfg, d); setProgresso(Math.round((i+1)/dadosMap.length*40)); return { ...r, score_custom:{}, ...d, id:String(i), triagem_id:'local', processo_id:'local', wpp_enviado:false, wpp_enviado_at:null, salario_pret:null, dados_brutos:d.dados_brutos, created_at:new Date().toISOString(), rank:i+1 } as unknown as Candidato & {rank:number} })
    try {
      const pid = processoId || (await salvarProcesso({ nome:pNome||'Processo', responsavel:pResp, cargo_buscado:cfg.cargo_buscado, descritivo:cfg.descritivo, sensibilidade:pSens, limiar_aprovado:limAp, limiar_potencial:limPot, pesos, config:cfg.config, idioma:lang as 'pt'|'en'|'es' }))?.id
      if (pid) {
        const tr = await criarTriagem(pid, `Triagem ${new Date().toLocaleDateString('pt-BR')}`, mapeamento)
        if (tr) {
          await salvarCandidatos(tr.id, pid, dadosMap, cfg, (done, total) => setProgresso(40+Math.round(done/total*60)))
          const saved = await listarCandidatos(tr.id)
          if (saved.length) { setCandidatos(saved.map((c,i) => ({...c, rank:i+1}))); setProcessando(false); setStep(4); setNav('results'); return }
        }
      }
    } catch(e) { console.warn('[Robinho] Supabase indisponível, usando dados locais.', e) }
    const sorted = resultados.sort((a,b) => b.score_total - a.score_total).map((c,i) => ({...c, rank:i+1}))
    setCandidatos(sorted); setProcessando(false); setStep(4); setNav('results')
  }

  const candidatosFiltrados = filtro === 'todos' ? candidatos : candidatos.filter(c => c.classificacao === filtro)
  const stats = { total:candidatos.length, ap:candidatos.filter(c=>c.classificacao==='aprovado').length, pot:candidatos.filter(c=>c.classificacao==='potencial').length, rep:candidatos.filter(c=>c.classificacao==='reprovado').length, avg:candidatos.length ? Math.round(candidatos.reduce((s,c)=>s+c.score_total,0)/candidatos.length) : 0 }
  const top5 = [...candidatos].sort((a,b)=>b.score_total-a.score_total).slice(0,5)

  // ── Funções Gupy ──
  const gupyCarregarVagas = async () => {
    setGLoading(true); setGStatus('Conectando à Gupy...')
    try {
      const r = await requestGupy('/api/gupy?action=jobs')
      const data = await r.json()
      if (!r.ok) { setGStatus('❌ ' + (data.error || 'Erro ao conectar')); setGLoading(false); return }
      const jobs = (data.results || data.data || []).map((j: any) => ({ id: j.id, name: j.name }))
      setGJobs(jobs)
      setGStatus(jobs.length ? `✅ ${jobs.length} vagas encontradas` : '⚠️ Nenhuma vaga publicada encontrada')
    } catch { setGStatus('❌ Falha na conexão') }
    setGLoading(false)
  }

  const gupyCarregarCandidatos = async () => {
    if (!gJobId || differentCode || gLoading || processando) return
    resetReview();setCandidatos([]);setFiltro('todos');setScreening(true)
    setGLoading(true); setGStatus('Buscando candidatos e etapas...')
    try {
      // A vaga selecionada sempre alimenta os critérios desta execução. Isso evita
      // pontuar candidatos de uma vaga nova com parâmetros da vaga anterior.
      let vagaImportada: DadosVagaImportada | undefined
      if (criteriosVagaId !== String(gJobId)) {
        setGStatus('Importando critérios da vaga antes da triagem...')
        let job=gVagaInfo
        if(!job || String(job.id)!==gJobId) {
          const rJob = await requestGupy(`/api/gupy?action=jobinfo&jobId=${gJobId}`)
          const jobData = await rJob.json()
          if (!rJob.ok) { setGStatus(jobData.error || 'Não foi possível importar os critérios da vaga'); return }
          job=jobData.job
          if(String(job?.id)!==gJobId){setGStatus('Não foi possível validar a vaga. Confira o código.');return}
          setGVagaInfo(job)
        }
        vagaImportada = aplicarDadosDaVaga(job)
      }
      const [rApps, rSteps] = await Promise.all([
        fetch(`/api/gupy?action=applications&jobId=${gJobId}`),
        fetch(`/api/gupy?action=steps&jobId=${gJobId}`),
      ])
      const apps = await rApps.json(); const steps = await rSteps.json()
      if (!rApps.ok) { setGStatus('❌ ' + (apps.error || 'Erro')); setGLoading(false); return }
      if(!rSteps.ok) {setGStatus('Não foi possível consultar as etapas da vaga. Tente novamente.');return}
      const normalizarEtapa = (valor: unknown) => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
      const appsRecebidos = apps.results || apps.data || []
      const cadastroId = String(apps.filteredByStep?.id || '')
      // O backend já filtra Cadastro por ID. Repetimos a proteção no navegador
      // aceitando ID ou nome, porque em algumas respostas a Gupy não manda o nome.
      const filtrados = appsRecebidos.filter((a: any) => {
        const stepId = a.currentStepId ?? a.stepId ?? a.currentStep?.id
        return cadastroId && stepId!=null ? String(stepId)===cadastroId : normalizarEtapa(a.currentStep?.name || a.currentStepName)==='cadastro'
      })
      const appsCadastro = filtrados
      const blocked = /cadastro|registration|reprov|rejei|reject|disapprov|desist|withdraw|give.up|contrat|hire|hiring|final|cancel|encerr|elimin|admiss|arquiv|disqualif/
      const etapasProcesso = (steps.results || steps.data || (Array.isArray(steps)?steps:[])).filter((s: any) =>
        s.id && s.name && String(s.id)!==cadastroId && !blocked.test(normalizarEtapa(s.name+' '+(s.type || '')))
      )
      setGSteps(etapasProcesso.map((s: any) => ({ id: s.id, name: s.name + (s.type ? ` (${s.type})` : '') })))
      const cfg = construirConfig(vagaImportada)
      if (!cfg.cargo_buscado.trim() && !cfg.descritivo.trim()) { setGStatus('❌ Não foi possível identificar os critérios da vaga. Revise a importação antes de triar.'); return }
      const lista:any[]=[]
      for(const [index,a] of appsCadastro.entries()){
        if(index%25===0){
          setScreenCount(index+' de '+appsCadastro.length)
          await new Promise(resolve=>setTimeout(resolve,0))
        }
        const d: DadosCandidato = mapearPerfilGupy(a)
        const r = calcularScore(cfg, d)
        lista.push({ ...d, ...r, applicationId: a.id, gupyScore: a.score, stepAtual: a.currentStep?.name || 'Cadastro', gupyUrl: `https://minervafoods.gupy.io/companies/jobs/${gJobId}/candidates` })
      }
      lista.sort((a,b)=>b.score_total-a.score_total)
      setGCands(lista)
      // Alimentar Dashboard e Resultados com o ranking completo
      const ranqueados = lista.map((cd: any, i: number) => ({ ...cd, id: String(cd.applicationId), rank: i + 1 }))
      setCandidatos(ranqueados as any)
      setGStatus((lista.length ? lista.length+(lista.length===1?' perfil':' perfis')+' em Cadastro. Revise antes de selecionar.' : 'Não há candidaturas em Cadastro para esta vaga.')+(apps.missingProfiles ? ' Dados incompletos em '+apps.missingProfiles+' perfil(is).':''))

    } catch (e) { console.warn('[Robinho] Falha na triagem Gupy', e); setGStatus('❌ Falha ao buscar candidatos') }
    finally {setGLoading(false);setScreening(false)}
  }

  const jobMatchesCode=(job:any)=>job?.id && (String(job.id)===gBuscaId.trim() || String(job.code||'').endsWith('-'+gBuscaId.trim()))
  const gupyBuscarVagaPorId = async () => {
    if(gLoading)return
    if(!/^\d+$/.test(gBuscaId.trim())) { setGStatus('Informe apenas números no código da vaga.');mostrarAlerta('Informe o código numérico da vaga.','warn');return }
    if (gJobId!==gBuscaId.trim()) selectJob('')
    setGLoading(true); setGStatus(`Buscando vaga ${gBuscaId} na Gupy...`)
    try {
      const r = await requestGupy(`/api/gupy?action=jobinfo&jobId=${gBuscaId.trim()}`)
      const data = await r.json()
      if (!r.ok) { setGStatus('❌ ' + (data.error || 'Vaga não encontrada')); setGLoading(false); return }
      if(!jobMatchesCode(data.job)) {setGStatus('A vaga retornada não corresponde ao código informado.');setGLoading(false);return}
      selectJob(String(data.job.id)); setGVagaInfo(data.job); setGBuscaId(String(data.job.id))

      setGStatus(`✅ Vaga encontrada: ${data.job.name}`)
    } catch { setGStatus('❌ Falha na conexão com a Gupy') }
    setGLoading(false)
  }

  const gupyAplicarVagaAosParametros = () => {
    if (!gVagaInfo) return
    const vaga = criteriosVagaId===gJobId ? dadosDaVaga(gVagaInfo) : aplicarDadosDaVaga(gVagaInfo)
    setNav('params')
    mostrarAlerta(vaga.obrigatorios.length ? `✅ Dados da vaga aplicados. ${vaga.obrigatorios.length} requisito(s) técnico(s) sugerido(s) para revisão.` : '✅ Dados da vaga aplicados aos Parâmetros!')
  }

  const gupyPuxarParaParametros = async (open=false) => {
    if(gLoading)return
    if(!/^\d+$/.test(gBuscaId.trim())) { setGStatus('Informe apenas números no código da vaga.');mostrarAlerta('Informe o código numérico da vaga.','warn');return }
    setGLoading(true)
    mostrarAlerta(`🔎 Buscando vaga ${gBuscaId} na Gupy...`, 'info')
    try {
      const r = await requestGupy(`/api/gupy?action=jobinfo&jobId=${gBuscaId.trim()}`)
      const data = await r.json()
      if (!r.ok) { mostrarAlerta('❌ ' + (data.error || 'Vaga não encontrada'), 'warn'); setGLoading(false); return }
      const job = data.job
      if(!jobMatchesCode(job)){mostrarAlerta('A vaga retornada não corresponde ao código informado.','warn');setGLoading(false);return}
      selectJob(String(job.id)); setGVagaInfo(job); setGBuscaId(String(job.id))

      aplicarDadosDaVaga(job)
      if(open)setNav('params')
      mostrarAlerta(`✅ Vaga "${job.name}" importada da Gupy!`)
    } catch { mostrarAlerta('❌ Falha na conexão com a Gupy', 'warn') }
    setGLoading(false)
  }

  const gupyMoverSelecionados = async () => {
    if (gLoading || differentCode || moveLock.current || !gJobId || !gSteps.some(s=>String(s.id)===gStepId))return
    const ids = [...new Set(gCands.filter(c=>c.applicationId && gSel[c.applicationId] && !moved.includes(String(c.applicationId))).map(c=>String(c.applicationId)))]
    if (!ids.length || !gStepId) { setGStatus('⚠️ Selecione candidatos e a etapa de destino'); return }
    const etapa = gSteps.find(s=>String(s.id)===String(gStepId))?.name || 'etapa selecionada'
    moveLock.current=true
    setGLoading(true); setGMoveLog([]);setGStatus('Movendo candidaturas na Gupy…')
    const log: string[] = []
    for (const appId of ids) {
      const cand = gCands.find((c:any)=>String(c.applicationId)===String(appId))
      try {
        const r = await requestGupy('/api/gupy?action=move', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jobId: gJobId, applicationId: appId, stepId: gStepId }),
        })
        if (r.ok) {
          log.push('✓ '+(cand?.nome || appId)+' → '+etapa)
          setMoved(prev=>[...prev,appId])
          setGSel(prev=>({...prev,[appId]:false}))
        }
        else if(r.status===401) break
        else { const e = await r.json(); log.push(`❌ ${cand?.nome || appId}: ${e.error || e.detail || 'erro'}`) }
      } catch { log.push(`❌ ${cand?.nome || appId}: falha de rede`) }
      setGMoveLog([...log])
    }
    setGStatus(`Concluído: ${log.filter(l=>l.startsWith('✓')).length}/${ids.length} movidos com sucesso`)
    moveLock.current=false
    setGLoading(false)
  }

  const openCriteria=()=>{
    if(gLoading)return
    if(gVagaInfo && criteriosVagaId!==gJobId)gupyAplicarVagaAosParametros()
    else if(gJobId && !gVagaInfo && gBuscaId.trim()===gJobId)gupyPuxarParaParametros(true)
    else setNav('params')
  }
  const navBtn = (n:Nav,label:string) => <button key={n} aria-current={nav===n?'page':undefined} onClick={()=>n==='params'&&!differentCode?openCriteria():setNav(n)}>{label}</button>

  const labelStyle: React.CSSProperties = { fontSize:11, fontWeight:600, color:'var(--gold)', letterSpacing:.8, textTransform:'uppercase', display:'block', marginBottom:6 }
  const secTitle = (txt: string) => <p style={{ fontSize:12, fontWeight:600, color:'var(--gold)', letterSpacing:.8, textTransform:'uppercase', marginBottom:'1rem' }}>{txt}</p>

  return (
    <div className="rb">
      <header className="rb-top">
        <strong>Robinho<span>.</span></strong>
        <details className="rb-links">
          <summary>Ferramentas</summary>
          <div>
            <a href="https://cronograma-de-vagas.vercel.app/" target="_blank" rel="noreferrer">Roadmap da Vaga ↗</a>
            <a href="https://minerva-foods-kairos.vercel.app/" target="_blank" rel="noreferrer">Kairós ↗</a>
            <a href="https://maia.minervafoods.com/c/new" target="_blank" rel="noreferrer">Hakol Hunter ↗</a>
            <a href="https://olho-de-guia.vercel.app/" target="_blank" rel="noreferrer">Eureka ↗</a>
          </div>
        </details>
        <select aria-label="Idioma" value={lang} onChange={e=>mudarIdioma(e.target.value)}>
          {LANGS.map(l=><option key={l.code} value={l.code}>{l.label}</option>)}
        </select>
      </header>
      <nav aria-label="Seções do Robinho" className="rb-nav">
        <button aria-label="Seções anteriores" onClick={()=>menu.current?.scrollBy({left:-220})}>‹</button>
        <div ref={menu} onKeyDown={e=>{
          const children=Array.from(e.currentTarget.querySelectorAll('button'))
          const i=children.indexOf(e.target as HTMLButtonElement)
          if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
          e.preventDefault()
          const next=e.key==='Home'?0:e.key==='End'?children.length-1:(i+(e.key==='ArrowRight'?1:-1)+children.length)%children.length
          children[next].focus()
          children[next].click()
        }}>
          {navBtn('gupy','Gupy')}
          {navBtn('params',t('nav.params'))}
          {navBtn('results',t('nav.results'))}
          {navBtn('dashboard',t('nav.dashboard'))}
          {navBtn('triagem',t('nav.triagem'))}
          {navBtn('whatsapp',t('nav.whatsapp'))}
          {navBtn('config',t('nav.config'))}
        </div>
        <button aria-label="Próximas seções" onClick={()=>menu.current?.scrollBy({left:220})}>›</button>
      </nav>
      <main key={nav}>

        {alert && <Alerta msg={alert.msg} tipo={alert.tipo} />}

        {/* DASHBOARD */}
        {nav === 'dashboard' && (
          <div className="fade-in">
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start', marginBottom:'1.5rem' }}>
              <div><h1 style={{ fontSize:20, fontWeight:600 }}>{t('dashboard.title')}</h1><p style={{ fontSize:12, color:'var(--text-muted)', marginTop:2 }}>{t('dashboard.sub')}</p></div>
              <button onClick={()=>setNav('gupy')} style={{ padding:'9px 18px', borderRadius:8, fontSize:13, fontWeight:600, background:'linear-gradient(135deg,#C41E3A,#8B1325)', color:'#fff', border:'none', cursor:'pointer' }}>{t('dashboard.newTriagem')}</button>
            </div>
            <p role="status" style={{marginBottom:16}}>Para revisão • {candidatos.filter(c=>c.classificacao==='pendente').length}</p>
            <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:'1rem', marginBottom:'1.5rem' }}>
              {[{label:t('dashboard.total'),value:stats.total,color:'var(--text)',sub:'100%'},{label:t('dashboard.aprovados'),value:stats.ap,color:'var(--green)',sub:pct(stats.ap,stats.total)+'%'},{label:t('dashboard.potenciais'),value:stats.pot,color:'var(--gold)',sub:pct(stats.pot,stats.total)+'%'},{label:t('dashboard.reprovados'),value:stats.rep,color:'var(--red-light)',sub:`Score médio: ${stats.avg}`}].map((k,i) => (
                <div key={i} className="glass" style={{ padding:'1.25rem', textAlign:'center' }}>
                  <div style={{ fontSize:28, fontWeight:700, color:k.color }}>{k.value}</div>
                  <div style={{ fontSize:11, color:'var(--text-muted)', letterSpacing:.5, textTransform:'uppercase', marginTop:4 }}>{k.label}</div>
                  <div style={{ fontSize:10, color:'var(--text-dim)', marginTop:4 }}>{k.sub}</div>
                </div>
              ))}
            </div>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'1.25rem' }}>
              <div className="glass" style={{ padding:'1.5rem' }}>
                <h3 style={{ fontSize:14, fontWeight:600, marginBottom:'1.25rem' }}>{t('dashboard.funil')}</h3>
                {!stats.total ? <div style={{ textAlign:'center', padding:'2rem', color:'var(--text-muted)', fontSize:13 }}>{t('dashboard.noData')}</div> :
                  [{label:t('dashboard.total'),v:stats.total,color:'52,152,219',p:100},{label:t('dashboard.potenciais'),v:stats.ap+stats.pot,color:'136,210,255',p:pct(stats.ap+stats.pot,stats.total)},{label:t('dashboard.aprovados'),v:stats.ap,color:'46,204,113',p:pct(stats.ap,stats.total)}].map((f,i) => (
                    <div key={i} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 0', borderBottom:'0.5px solid var(--border)' }}>
                      <span style={{ fontSize:12, color:'var(--text-muted)', minWidth:80 }}>{f.label}</span>
                      <div style={{ flex:1, height:6, background:'rgba(255,255,255,0.06)', borderRadius:3, overflow:'hidden' }}><div style={{ width:`${f.p}%`, height:'100%', background:`rgb(${f.color})`, borderRadius:3 }} /></div>
                      <span style={{ fontSize:13, fontWeight:600, color:`rgb(${f.color})`, minWidth:25 }}>{f.v}</span>
                      <span style={{ fontSize:10, color:'var(--text-dim)', minWidth:35 }}>{f.p}%</span>
                    </div>
                  ))
                }
              </div>
              <div className="glass" style={{ padding:'1.5rem' }}>
                <h3 style={{ fontSize:14, fontWeight:600, marginBottom:'1.25rem' }}>{t('dashboard.top5')}</h3>
                {!top5.length ? <div style={{ textAlign:'center', padding:'2rem', color:'var(--text-muted)', fontSize:13 }}>{t('dashboard.noData')}</div> :
                  top5.map((c,i) => (
                    <div key={c.id} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 0', borderBottom:'0.5px solid var(--border)' }}>
                      <span style={{ fontSize:13, color:'var(--text-dim)', minWidth:20 }}>{i+1}</span>
                      <div style={{ flex:1 }}><div style={{ fontSize:12, fontWeight:500 }}>{c.nome}</div><div style={{ fontSize:10, color:'var(--text-muted)' }}>{c.cargo_atual}</div></div>
                      <span style={{ fontSize:15, fontWeight:700, color:`rgb(${BADGE_COLORS[c.classificacao]})` }}>{c.score_total}</span>
                    </div>
                  ))
                }
              </div>
            </div>
            {stats.ap > 0 && (
              <div className="glass" style={{ padding:'1.5rem', marginTop:'1.25rem' }}>
                <h3 style={{ fontSize:14, fontWeight:600, marginBottom:'1.25rem' }}>Ranking de Aprovados — maior pontuação primeiro</h3>
                {[...candidatos].filter(c => c.classificacao === 'aprovado').sort((a, b) => b.score_total - a.score_total).map((c, i) => {
                  const li = c.linkedin_url && c.linkedin_url !== '—' ? (c.linkedin_url.startsWith('http') ? c.linkedin_url : 'https://' + c.linkedin_url) : ''
                  const gp = (c as any).gupyUrl || ''
                  return (
                    <div key={c.id} style={{ display:'flex', alignItems:'center', gap:12, padding:'10px 0', borderBottom:'0.5px solid var(--border)', flexWrap:'wrap' }}>
                      <span style={{ fontSize:16, fontWeight:700, color:'var(--gold)', minWidth:32 }}>{i + 1}º</span>
                      <div style={{ flex:1, minWidth:180 }}>
                        <div style={{ fontSize:13, fontWeight:600 }}>{c.nome} {c.destaque ? '⭐' : ''}</div>
                        <div style={{ fontSize:10, color:'var(--text-muted)' }}>{[c.cargo_atual, c.email].filter(Boolean).join(' · ')}</div>
                      </div>
                      <span style={{ fontSize:16, fontWeight:700, color:'var(--green)', minWidth:36, textAlign:'right' }}>{c.score_total}</span>
                      {gp && <a href={gp} target="_blank" rel="noreferrer" style={{ padding:'5px 12px', borderRadius:6, fontSize:11, fontWeight:600, background:'rgba(36,92,229,0.15)', color:'#adcaff', border:'0.5px solid rgba(36,92,229,0.35)', textDecoration:'none', whiteSpace:'nowrap' }}>Ver na Gupy →</a>}
                      {li && <a href={li} target="_blank" rel="noreferrer" style={{ padding:'5px 12px', borderRadius:6, fontSize:11, fontWeight:600, background:'rgba(52,152,219,0.15)', color:'#7EC8E3', border:'0.5px solid rgba(52,152,219,0.35)', textDecoration:'none', whiteSpace:'nowrap' }}>LinkedIn →</a>}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* PARÂMETROS */}
        {nav === 'params' && (
          <div className="fade-in rb-params" onChange={e=>{
            if(e.target instanceof HTMLInputElement && e.target.getAttribute('aria-label')==='Código da vaga')return
            invalidateReview()
          }}>
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'1.5rem' }}>
              <div><h1 style={{ fontSize:20, fontWeight:600 }}>{t('params.title')}</h1><p style={{ fontSize:12, color:'var(--text-muted)', marginTop:2 }}>{t('params.sub')}</p></div>
              <div style={{ display:'flex', flexDirection:'column', alignItems:'center', gap:4 }}>
                <div style={{ width:56, height:56, borderRadius:'50%', border:`2px solid ${somaPesos===100?'var(--green)':'var(--orange)'}`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:18, fontWeight:700, color:somaPesos===100?'var(--green)':'var(--orange)' }}>{somaPesos}</div>
                <span style={{ fontSize:9, color:'var(--text-dim)' }}>pts</span>
              </div>
            </div>
            <div className="glass" style={{ padding:'1.5rem', marginBottom:'1.25rem' }}>
              {secTitle('INFORMAÇÕES DA VAGA')}
              <div style={{ display:'flex', gap:8, alignItems:'flex-end', marginBottom:'1rem', padding:'12px 14px', background:'rgba(136,210,255,0.05)', border:'0.5px solid rgba(136,210,255,0.25)', borderRadius:10 }}>
                <div style={{ flex:1 }}>
                  <label style={labelStyle}>Código da Vaga (Gupy)</label>
                  <input aria-label="Código da vaga" disabled={gLoading} value={gBuscaId} onChange={e=>setGBuscaId(e.target.value)} placeholder="Ex: 11532042" onKeyDown={e=>{if(e.key==='Enter')gupyPuxarParaParametros()}} />
                </div>
                <button onClick={()=>gupyPuxarParaParametros()} disabled={gLoading} style={{ padding:'10px 20px', borderRadius:8, fontSize:13, fontWeight:600, background:'linear-gradient(135deg,#C9A84C,#8B6914)', color:'#fff', border:'none', cursor:'pointer', whiteSpace:'nowrap' }} className={gLoading?'pulse':''}>
                  {gLoading ? '⏳ Buscando...' : '⬇️ Puxar da Gupy'}
                </button>
              </div>
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'1rem' }}>
                {[{label:t('params.processo'),val:pNome,set:setPNome,ph:'Ex: Gerente de Exportações · Minerva Foods'},{label:t('params.responsavel'),val:pResp,set:setPResp,ph:''},{label:t('params.cargo'),val:pCargo,set:setPCargo,ph:'Ex: Gerente de Exportações'}].map((f,i) => (
                  <div key={i}><label style={labelStyle}>{f.label}</label><input aria-label={f.label} value={f.val} onChange={e=>f.set(e.target.value)} placeholder={f.ph} /></div>
                ))}
                <div><label style={labelStyle}>{t('params.sensibilidade')}</label>
                  <select aria-label="Sensibilidade" value={pSens} onChange={e=>setPSens(e.target.value as typeof pSens)}>
                    <option value="strict">{t('params.sens_strict')}</option>
                    <option value="normal">{t('params.sens_normal')}</option>
                    <option value="flex">{t('params.sens_flex')}</option>
                  </select>
                </div>
              </div>
              <div style={{ marginTop:'1rem' }}><label style={labelStyle}>{t('params.descritivo')}</label><textarea aria-label="Descritivo" value={pDesc} onChange={e=>setPDesc(e.target.value)} placeholder={t('params.descritivo_ph')} rows={5} /></div>
              {keywords.length > 0 && <div style={{ marginTop:'1rem' }}><p style={{ fontSize:10, color:'var(--text-muted)', letterSpacing:.5, textTransform:'uppercase', marginBottom:6 }}>{t('params.termos')}</p>{keywords.map(k=><span key={k} style={{ display:'inline-block', padding:'2px 8px', background:'rgba(136,210,255,0.1)', color:'var(--gold-light)', border:'0.5px solid rgba(136,210,255,0.25)', borderRadius:20, fontSize:11, margin:2 }}>{k}</span>)}</div>}
            </div>
            <section className="rb-panel">
              <div className="rb-row"><h2>Critérios da vaga</h2><button onClick={()=>{invalidateReview();clearFilters()}}>Limpar filtros</button></div>
                <label style={labelStyle}>Requisitos Essenciais — bloqueiam aprovação</label>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:4 }}>
                  {conhecObrig.map((v, i) => (
                    <input aria-label={'Requisito essencial '+(i+1)} key={i} value={v}
                      onChange={e => setConhecObrig(arr => arr.map((x, j) => j === i ? e.target.value : x))}
                      placeholder={['Ex: SAP S/4HANA', 'Ex: API | IDoc | CPI', 'Ex: Inglês avançado', 'Ex: Excel avançado', 'Ex: NR-10', 'Ex: CNH B'][i]} />
                  ))}
                </div>
                <p style={{ fontSize:10, color:'var(--text-dim)', marginBottom:8 }}>O candidato precisa comprovar todos os itens preenchidos na experiência. Use <b>|</b> para alternativas equivalentes (ex.: API | IDoc | CPI).</p>
                <label style={labelStyle}>Cargos compatíveis / sinônimos</label>
                <input aria-label="Cargos compatíveis" value={cargosCompativeis} onChange={e=>setCargosCompativeis(e.target.value)} placeholder="Ex.: Analista SAP, Consultor SAP, Desenvolvedor ABAP" style={{ marginBottom:4 }} />
                <p style={{ fontSize:10, color:'var(--text-dim)', marginBottom:8 }}>O cargo importado é obrigatório. Cadastre aqui apenas títulos que você aceita como equivalentes.</p>
                <label style={labelStyle}>Termos de exclusão (opcional)</label>
                <input aria-label="Termos de exclusão" value={termosExcluidos} onChange={e=>setTermosExcluidos(e.target.value)} placeholder="Ex.: consultoria terceirizada, disponibilidade apenas presencial" style={{ marginBottom:8 }} />
              <details><summary>Conhecimentos preferenciais ({conhec.filter(v=>v.trim()).length})</summary>
                <label style={labelStyle}>Conhecimentos Preferenciais — até 6</label>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:4 }}>
                  {conhec.map((v, i) => (
                    <input aria-label={'Conhecimento preferencial '+(i+1)} key={i} value={v}
                      onChange={e => setConhec(arr => arr.map((x, j) => j === i ? e.target.value : x))}
                      placeholder={['Ex: Relatório GRI', 'Ex: Pegada de Carbono', 'Ex: Excel Avançado', 'Ex: SAP', 'Ex: Auditoria Ambiental', 'Ex: Power BI'][i]} />
                  ))}
                </div>
                <p style={{ fontSize:10, color:'var(--text-dim)', marginBottom:8 }}>Estes itens ajudam a ordenar os candidatos elegíveis, mas não aprovam ninguém sozinho.</p>
              </details>
            </section>
            <details className="rb-advanced">
              <summary>Filtros avançados • Pontuação, idiomas, localização e salário</summary>
            <div className="glass" style={{ padding:'1.5rem', marginBottom:'1.25rem' }}>
              {secTitle('LIMIARES DE CLASSIFICAÇÃO')}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'1rem' }}>
                <div><label style={labelStyle}>{t('params.limiar_ap')}</label><input type="number" aria-label="Mínimo para aprovado" value={limAp} onChange={e=>setLimAp(+e.target.value)} min={1} max={100} /><p style={{ fontSize:10, color:'var(--text-dim)', marginTop:4 }}>Score ≥ {limAp} pts → ✅</p></div>
                <div><label style={labelStyle}>{t('params.limiar_pot')}</label><input type="number" aria-label="Mínimo para potencial" value={limPot} onChange={e=>setLimPot(+e.target.value)} min={1} max={100} /><p style={{ fontSize:10, color:'var(--text-dim)', marginTop:4 }}>Score ≥ {limPot} pts → ⚡</p></div>
              </div>
            </div>
            <div className="glass" style={{ padding:'1.5rem', marginBottom:'1.25rem' }}>
              {secTitle('PESOS DAS DIMENSÕES')}
              {([['d1','Aderência ao Descritivo'],['d2','Perfil LinkedIn'],['d3','Tempo na Posição'],['d4','Liderança'],['d5','Formação Acadêmica'],['d8','Indústria de Carne'],['d9','Idiomas'],['d10','Localização']] as [keyof typeof pesos,string][]).map(([k,label]) => (
                <div key={k} style={{ display:'flex', alignItems:'center', gap:12, padding:'8px 0', borderBottom:'0.5px solid var(--border)' }}>
                  <span style={{ fontSize:12, flex:1, color:'var(--text-muted)' }}>{label}</span>
                  <input type="number" aria-label={label} value={pesos[k]} min={0} max={100} style={{ width:70, textAlign:'center' }} onChange={e=>setPesos(p=>({...p,[k]:Math.max(0,Math.min(100,+e.target.value))}))} />
                  <span style={{ fontSize:11, color:'var(--text-dim)' }}>pts</span>
                </div>
              ))}
              <div style={{ marginTop:'1rem' }}>
                <label style={labelStyle}>D9 — Idioma 1</label>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:8 }}>
                  <select aria-label="Idioma 1" value={d9i1} onChange={e=>setD9i1(e.target.value)}><option>Não Aplicável</option><option>Inglês</option><option>Espanhol</option><option>Francês</option><option>Alemão</option></select>
                  <select aria-label="Nível do idioma 1" value={d9n1} onChange={e=>setD9n1(e.target.value)}><option value="basico">Básico</option><option value="intermediario">Intermediário</option><option value="avancado">Avançado</option><option value="fluente">Fluente</option></select>
                </div>
                <label style={labelStyle}>D9 — Idioma 2</label>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:8 }}>
                  <select aria-label="Idioma 2" value={d9i2} onChange={e=>setD9i2(e.target.value)}><option>Não Aplicável</option><option>Espanhol</option><option>Inglês</option><option>Francês</option></select>
                  <select aria-label="Nível do idioma 2" value={d9n2} onChange={e=>setD9n2(e.target.value)}><option value="basico">Básico</option><option value="intermediario">Intermediário</option><option value="avancado">Avançado</option></select>
                </div>
                <label style={labelStyle}>D10 — Cidades aceitas</label>
                <input aria-label="Cidades aceitas" value={d10cidades} onChange={e=>setD10cidades(e.target.value)} placeholder="São Paulo, Campinas, Ribeirão Preto..." style={{ marginBottom:8 }} />
                <label style={labelStyle}>Pretensão Salarial — Faixa de Aproximação (R$)</label>
                <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:8, marginBottom:4 }}>
                  <input type="number" aria-label="Salário mínimo" value={salMin} onChange={e=>setSalMin(e.target.value)} placeholder="Mínimo — ex: 8000" />
                  <input type="number" aria-label="Salário máximo" value={salMax} onChange={e=>setSalMax(e.target.value)} placeholder="Máximo — ex: 15000" />
                </div>
                <p style={{ fontSize:10, color:'var(--text-dim)', marginBottom:8 }}>Parâmetro de aproximação: candidatos dentro da faixa ganham bônus. Quem não informou pretensão NÃO é penalizado.</p>
                <div style={{ display:'flex', gap:10, marginTop:8 }}>
                  <input type="checkbox" checked={d8elim} onChange={e=>setD8elim(e.target.checked)} id="d8e" style={{ width:'auto' }} />
                  <label htmlFor="d8e" style={{ fontSize:12, cursor:'pointer' }}>D8 — Indústria de carne como critério eliminatório</label>
                </div>
                <div style={{ display:'flex', gap:10, marginTop:8 }}>
                  <input type="checkbox" checked={d4ativo} onChange={e=>setD4ativo(e.target.checked)} id="d4a" style={{ width:'auto' }} />
                  <label htmlFor="d4a" style={{ fontSize:12, cursor:'pointer' }}>D4 — Avaliar experiência em liderança</label>
                </div>
              </div>
            </div>
            </details>
            <div style={{ display:'flex', gap:'.75rem', flexWrap:'wrap' }}>
              <button onClick={()=>setNav('gupy')}>Voltar à Gupy</button>
              <button onClick={salvarConfig} style={{ padding:'10px 20px', borderRadius:8, fontSize:13, fontWeight:600, background:configAtiva?'linear-gradient(135deg,#2ECC71,#1A7A41)':'linear-gradient(135deg,#C41E3A,#8B1325)', color:'#fff', border:configAtiva?'1px solid rgba(133,255,181,.55)':'1px solid transparent', boxShadow:configAtiva?'0 0 18px rgba(46,204,113,.38)':'none', cursor:'pointer', transition:'all .25s ease' }}>{configAtiva?'✓ Configuração Ativada':t('params.salvar')}</button>
              <button onClick={()=>{ invalidateReview();const k=Object.keys(pesos) as (keyof typeof pesos)[]; const per=Math.floor(100/k.length); const rem=100-per*k.length; const n={} as typeof pesos; k.forEach((key,i)=>{n[key]=per+(i===0?rem:0)}); setPesos(n) }} style={{ padding:'10px 20px', borderRadius:8, fontSize:13, fontWeight:600, background:'rgba(255,255,255,0.08)', color:'var(--text)', border:'0.5px solid var(--border)', cursor:'pointer' }}>{t('params.balancear')}</button>
              <button onClick={()=>{invalidateReview();setPesos(PESOS_PADRAO)}} style={{ padding:'10px 20px', borderRadius:8, fontSize:13, fontWeight:600, background:'rgba(255,255,255,0.08)', color:'var(--text)', border:'0.5px solid var(--border)', cursor:'pointer' }}>{t('params.restaurar')}</button>
            </div>
          </div>
        )}

        {/* TRIAGEM */}
        {nav === 'triagem' && (
          <div className="fade-in">
            <h1 style={{ fontSize:20, fontWeight:600, marginBottom:4 }}>{t('triagem.title')}</h1>
            <p style={{ fontSize:12, color:'var(--text-muted)', marginBottom:'1.5rem' }}>{t('triagem.sub')}</p>
            <div style={{ display:'flex', marginBottom:'2rem' }}>
              {[t('triagem.step1'),t('triagem.step2'),t('triagem.step3'),t('triagem.step4')].map((s,i) => (
                <div key={i} style={{ flex:1, padding:'10px', textAlign:'center', fontSize:11, fontWeight:600, background:step===i+1?'rgba(136,210,255,0.1)':step>i+1?'rgba(46,204,113,0.08)':'rgba(255,255,255,0.03)', border:'0.5px solid', borderColor:step===i+1?'rgba(136,210,255,0.4)':step>i+1?'rgba(46,204,113,0.3)':'var(--border)', color:step===i+1?'var(--gold)':step>i+1?'var(--green)':'var(--text-dim)', borderRadius:i===0?'8px 0 0 8px':i===3?'0 8px 8px 0':0 }}>
                  <span style={{ display:'block', fontSize:18, marginBottom:2 }}>{i+1}</span>{s}
                </div>
              ))}
            </div>
            <div className="glass" style={{ padding:'1.5rem', marginBottom:'1.25rem' }}>
              <div onClick={()=>document.getElementById('csv-input')?.click()} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f)handleFile(f)}} style={{ border:'1.5px dashed rgba(136,210,255,0.4)', borderRadius:12, padding:'2.5rem', textAlign:'center', cursor:'pointer', background:'rgba(136,210,255,0.03)' }}>
                <input type="file" id="csv-input" style={{ display:'none' }} accept=".csv,.xlsx,.xlsm,.xls" onChange={e=>{if(e.target.files?.[0])handleFile(e.target.files[0])}} />
                <div style={{ fontSize:36, marginBottom:'1rem', opacity:.5 }}>📊</div>
                <div style={{ fontSize:14, fontWeight:500, color:'var(--text-muted)', marginBottom:4 }}>{dropText || t('triagem.dropzone')}</div>
                <div style={{ fontSize:11, color:'var(--text-dim)' }}>{t('triagem.dropzone_sub')}</div>
              </div>
            </div>
            {csvCols.length > 0 && (
              <div className="glass" style={{ padding:'1.5rem', marginBottom:'1.25rem' }}>
                {secTitle(`🤖 ${t('triagem.mapeamento')}`)}
                <Alerta msg={`${csvCols.length} ${t('triagem.colunas')} · ${csvRows.length} ${t('triagem.candidatos')}`} tipo="info" />
                {([['nome',t('triagem.col_nome')],['tel',t('triagem.col_tel')],['email',t('triagem.col_email')],['linkedin',t('triagem.col_linkedin')],['cargo',t('triagem.col_cargo')],['empresa',t('triagem.col_empresa')],['cidade',t('triagem.col_cidade')],['exp',t('triagem.col_exp')],['form',t('triagem.col_form')],['idiomas',t('triagem.col_idiomas')],['salario',t('triagem.col_salario')]] as [string,string][]).map(([k,label]) => (
                  <div key={k} style={{ display:'flex', alignItems:'center', gap:10, padding:'7px 10px', background:'rgba(255,255,255,0.03)', borderRadius:8, marginBottom:6 }}>
                    <span style={{ fontSize:12, color:'var(--text-muted)', flex:1 }}>{label}</span>
                    <select value={mapeamento[k]||''} onChange={e=>setMapeamento(m=>({...m,[k]:e.target.value}))} style={{ flex:1.5 }}>
                      <option value="">{t('common.nao_mapear')}</option>
                      {csvCols.map(c=><option key={c} value={c}>{c}</option>)}
                    </select>
                    {mapeamento[k] && <Badge color="46,204,113">{t('common.auto')}</Badge>}
                  </div>
                ))}
                <button disabled={processando||gLoading} onClick={iniciarTriagem} style={{ marginTop:'1rem', width:'100%', padding:'12px', borderRadius:8, fontSize:14, fontWeight:600, background:'linear-gradient(135deg,#C41E3A,#8B1325)', color:'#fff', border:'none', cursor:'pointer' }}>{t('triagem.iniciar')}</button>
              </div>
            )}
            {processando && (
              <div className="glass" style={{ padding:'1.5rem' }}>
                <p style={{ fontSize:14, fontWeight:600, marginBottom:'1rem' }}>⏳ {t('triagem.processando')}</p>
                <div style={{ background:'rgba(255,255,255,0.06)', borderRadius:8, height:8, overflow:'hidden', marginBottom:'.75rem' }}><div style={{ height:'100%', background:'linear-gradient(90deg,#154bea,#82f4ce)', borderRadius:8, width:`${progresso}%`, transition:'width .3s' }} /></div>
                <p style={{ fontSize:12, color:'var(--text-muted)' }}>{progresso}%</p>
              </div>
            )}
          </div>
        )}

        {/* RESULTADOS */}
        {nav === 'results' && (
          <div className="fade-in">
            <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:'1.5rem' }}>
              <div><h1 style={{ fontSize:20, fontWeight:600 }}>{t('results.title')}</h1><p style={{ fontSize:12, color:'var(--text-muted)', marginTop:2 }}>{candidatosFiltrados.length} de {candidatos.length} candidatos</p></div>
              <div style={{ display:'flex', gap:8 }}>
                <button onClick={()=>exportarCSV(candidatosFiltrados,`triagem_minerva_${Date.now()}.csv`)} style={{ padding:'8px 14px', borderRadius:8, fontSize:12, fontWeight:600, background:'rgba(255,255,255,0.08)', color:'var(--text)', border:'0.5px solid var(--border)', cursor:'pointer' }}>⬇️ {t('results.exportar')}</button>
                <select aria-label="Classificação" value={filtro} onChange={e=>setFiltro(e.target.value as typeof filtro)} style={{ padding:'8px 12px', borderRadius:8, fontSize:12, width:180 }}>
                  <option value="todos">{t('results.todos')}</option>
                  <option value="aprovado">{t('results.aprovados')}</option>
                  <option value="potencial">{t('results.potenciais')}</option>
                  <option value="reprovado">{t('results.reprovados')}</option>
                  <option value="pendente">Revisar</option>
                </select>
              </div>
            </div>
            <div className="glass" style={{ padding:'1.25rem' }}>
              <div style={{ overflowX:'auto' }}>
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:12 }}>
                  <thead><tr>{[t('results.rank'),t('results.nome'),t('results.score'),t('results.classe'),t('results.destaque'),t('results.cargo'),t('results.cidade'),t('results.telefone'),t('results.linkedin'),t('results.acao')].map(h=><th key={h} style={{ padding:'10px 12px', textAlign:'left', fontSize:10, fontWeight:600, color:'var(--text-muted)', letterSpacing:.8, textTransform:'uppercase', background:'rgba(255,255,255,0.04)', borderBottom:'0.5px solid var(--border)', whiteSpace:'nowrap' }}>{h}</th>)}</tr></thead>
                  <tbody>
                    {!candidatosFiltrados.length ? <tr><td colSpan={10} style={{ padding:'3rem', textAlign:'center', color:'var(--text-muted)' }}>Nenhum candidato encontrado.</td></tr> :
                      candidatosFiltrados.map((c,i) => {
                        const color = BADGE_COLORS[c.classificacao]||'187,198,220'
                        const lbl = c.classificacao==='pendente'?'Revisar':t(`results.classificacao.${c.classificacao}`)||c.classificacao
                        const wppNum = (c.telefone||'').replace(/\D/g,'')
                        const wppMsg = encodeURIComponent(`Olá, ${(c.nome||'').split(',')[0]}! Minerva Foods — ${pNome}`)
                        const motivoEliminacao = String((c.detalhes as any)?.eliminado || '')
                        return (
                          <tr key={c.id} style={{ borderBottom:'0.5px solid rgba(255,255,255,0.05)' }}>
                            <td style={{ padding:'10px 12px', color:'var(--text-muted)' }}>{c.rank??i+1}</td>
                            <td style={{ padding:'10px 12px', fontWeight:500 }}>{c.nome}</td>
                            <td style={{ padding:'10px 12px' }}><ScoreBar value={c.score_total} color={color} /></td>
                            <td style={{ padding:'10px 12px' }}><Badge color={color}>{lbl}</Badge></td>
                            <td style={{ padding:'10px 12px' }}>{c.destaque?'⭐':''}</td>
                            <td style={{ padding:'10px 12px', color:'var(--text-muted)' }}>
                              <div>{c.cargo_atual}</div>
                              {motivoEliminacao && <div title={motivoEliminacao} style={{ marginTop:3, maxWidth:220, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', fontSize:10, color:'var(--red-light)' }}>⛔ {motivoEliminacao}</div>}
                            </td>
                            <td style={{ padding:'10px 12px', color:'var(--text-muted)' }}>{c.cidade}{c.estado?`, ${c.estado}`:''}</td>
                            <td style={{ padding:'10px 12px' }}>{c.telefone}</td>
                            <td style={{ padding:'10px 12px' }}>{c.linkedin_url&&c.linkedin_url!=='—'?<a href={`https://${c.linkedin_url}`} target="_blank" rel="noreferrer" style={{ color:'var(--blue)', fontSize:11 }}>Ver →</a>:<span style={{ color:'var(--text-dim)' }}>—</span>}</td>
                            <td style={{ padding:'10px 12px' }}>{wppNum?<a href={`https://wa.me/55${wppNum}?text=${wppMsg}`} target="_blank" rel="noreferrer" style={{ padding:'5px 10px', borderRadius:6, fontSize:11, fontWeight:600, background:'rgba(255,255,255,0.08)', color:'var(--text)', border:'0.5px solid var(--border)', textDecoration:'none' }}>💬</a>:null}</td>
                          </tr>
                        )
                      })
                    }
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* WHATSAPP */}
        {nav === 'whatsapp' && (
          <div className="fade-in">
            <h1 style={{ fontSize:20, fontWeight:600, marginBottom:4 }}>{t('whatsapp.title')}</h1>
            <p style={{ fontSize:12, color:'var(--text-muted)', marginBottom:'1.5rem' }}>{t('whatsapp.sub')}</p>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'1.5rem' }}>
              <div>
                {(['ap','pot','rep'] as const).map(tipo => (
                  <div key={tipo} className="glass" style={{ padding:'1.5rem', marginBottom:'1rem' }}>
                    {secTitle(t(`whatsapp.msg_${tipo}`))}
                    <textarea rows={5} defaultValue={tipo==='ap'?`Olá, {{nome}}! 😊\n\nSua candidatura para *{{vaga}}* na Minerva Foods foi avaliada positivamente.\n\nGostaríamos de agendar uma conversa. Qual seria a melhor data?\n\nAtt,\n{{responsavel}}\nMinerva Foods`:tipo==='pot'?`Olá, {{nome}}!\n\nSeu perfil para *{{vaga}}* foi adicionado à nossa base de talentos.\n\nAtt,\n{{responsavel}}`:`Olá, {{nome}}.\n\nAgradecemos sua candidatura para *{{vaga}}*. Não seguiremos neste momento.\n\nMinerva Foods`} />
                    <div style={{ marginTop:6, fontSize:10, color:'var(--text-dim)' }}>{['{{nome}}','{{vaga}}','{{responsavel}}','{{score}}'].map(v=><span key={v} style={{ display:'inline-block', padding:'1px 6px', background:'rgba(255,255,255,0.07)', borderRadius:4, margin:2 }}>{v}</span>)}</div>
                  </div>
                ))}
              </div>
              <div className="skeu" style={{ padding:'1.5rem', alignSelf:'start' }}>
                {secTitle(`⚙️ ${t('whatsapp.disparar')}`)}
                {[t('whatsapp.auto_ap'),t('whatsapp.auto_pot'),t('whatsapp.auto_rep')].map((label,i) => (
                  <div key={i} style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'10px 0', borderBottom:'0.5px solid var(--border)' }}>
                    <span style={{ fontSize:13 }}>{label}</span>
                    <input type="checkbox" defaultChecked={i===0} style={{ width:16, height:16, cursor:'pointer', accentColor:'var(--red)' }} />
                  </div>
                ))}
                <div style={{ marginTop:'1rem' }}><label style={labelStyle}>{t('whatsapp.delay')}</label><select><option>2s</option><option>5s</option><option>10s</option></select></div>
                <button style={{ marginTop:'1.25rem', width:'100%', padding:'12px', borderRadius:8, fontSize:13, fontWeight:600, background:'linear-gradient(135deg,#C41E3A,#8B1325)', color:'#fff', border:'none', cursor:'pointer' }}>📤 {t('whatsapp.disparar')}</button>
              </div>
            </div>
          </div>
        )}

        {/* GUPY */}
        {nav==='gupy' && <div className="rb-gupy fade-in">
          <div className="rb-row">
            <div><h1>Triagem na Gupy</h1><p>Escolha uma vaga para analisar as candidaturas em Cadastro.</p></div>
            <button disabled={gLoading||differentCode} onClick={openCriteria}>Ajustar parâmetros</button>
          </div>
          <section className="rb-panel">
            <h2>Vaga</h2>
            <form className="rb-row" onSubmit={e=>{e.preventDefault();gupyBuscarVagaPorId()}}>
              <label>Código da vaga<input type="search" inputMode="numeric" required pattern="[0-9]+" disabled={gLoading} value={gBuscaId} placeholder="Ex. 11532042" onChange={e=>setGBuscaId(e.target.value)}/></label>
              <button disabled={gLoading} type="submit">Buscar por código</button>
              <button type="button" disabled={gLoading} onClick={gupyCarregarVagas}>{gJobs.length?'Atualizar lista':'Listar vagas abertas'}</button>
            </form>
            {!!gJobs.length && <label>Vagas abertas<select value={gJobId} disabled={gLoading} onChange={e=>{selectJob(e.target.value);setGBuscaId(e.target.value)}}>
              <option value="">Selecione uma vaga</option>
              {!!gJobId && !gJobs.some(j=>String(j.id)===gJobId) && <option value={gJobId}>{jobLabel}</option>}
              {gJobs.map(j=><option key={j.id} value={j.id}>{j.name} · {j.id}</option>)}
            </select></label>}
            {gJobId && <div className="rb-selected">
              <h3>{jobLabel}</h3>
              <p>{[gJobId,gVagaInfo?.city,gVagaInfo?.status].filter(Boolean).join(' · ')}</p>
              {gVagaInfo && <JobDescription job={gVagaInfo}/>}
            </div>}
            <div className="rb-row">
              <button className="rb-primary" aria-busy={screening} disabled={!gJobId||gLoading||processando||differentCode} onClick={gupyCarregarCandidatos}>
                {screening?<><progress aria-label="Analisando candidaturas" /> {screenCount || 'Importando…'}</>:gCands.length?'Refazer triagem':'Iniciar triagem'}
              </button>
              {gVagaInfo && <button disabled={gLoading||differentCode} onClick={gupyAplicarVagaAosParametros}>Revisar critérios da vaga</button>}
            </div>
            {differentCode?<p role="status">Busque o novo código ou limpe o campo para continuar com a vaga {gJobId}.</p>:gStatus && <p role="status">{gStatus}</p>}
          </section>
          {!!gCands.length && <Review jobId={gJobId} candidates={gCands} steps={gSteps} selected={gSel} setSelected={setGSel}
            loading={gLoading || differentCode} destination={gStepId} onDestination={setGStepId} onConfirm={gupyMoverSelecionados} moved={moved} log={gMoveLog}/>}
        </div>}

        {/* CONFIGURAÇÕES */}
        {nav === 'config' && (
          <div className="fade-in">
            <h1 style={{ fontSize:20, fontWeight:600, marginBottom:4 }}>{t('config.title')}</h1>
            <p style={{ fontSize:12, color:'var(--text-muted)', marginBottom:'1.5rem' }}>{t('config.sub')}</p>
            <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:'1.25rem' }}>
              <div className="skeu" style={{ padding:'1.5rem' }}>
                {secTitle('🔗 INTEGRAÇÕES')}
                {[[t('config.gupy_key'),'gp_xxxxxxxxxxxxxxxx'],[t('config.wpp_key'),'wha_xxxxxxxxxxxxxxxx']].map(([label,ph])=>(
                  <div key={label} style={{ marginBottom:'1rem' }}>
                    <label style={labelStyle}>{label}</label>
                    <div style={{ display:'flex', gap:6 }}><input type="password" placeholder={ph} style={{ flex:1 }} /><button style={{ padding:'8px 14px', borderRadius:8, fontSize:12, fontWeight:600, background:'rgba(255,255,255,0.08)', color:'var(--text)', border:'0.5px solid var(--border)', cursor:'pointer', whiteSpace:'nowrap' }}>{t('config.testar')}</button></div>
                  </div>
                ))}
              </div>
              <div className="skeu" style={{ padding:'1.5rem' }}>
                {secTitle('⚙️ SISTEMA')}
                <div style={{ marginBottom:'1rem' }}><label style={labelStyle}>{t('config.versao')}</label><input value="v1.7.0 — Production Ready" readOnly style={{ opacity:.6 }} /></div>
                <div style={{ marginBottom:'1rem' }}><label style={labelStyle}>{t('config.idioma_sistema')}</label>
                  <select value={lang} onChange={e=>mudarIdioma(e.target.value)}>
                    {LANGS.map(l=><option key={l.code} value={l.code}>{l.label}</option>)}
                  </select>
                </div>
                <Alerta msg={t('common.gupy_wip')} tipo="warn" />
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  )
}