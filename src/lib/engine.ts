import { canonical, evidence, matches, norm } from './context.ts'
export { sugerirRequisitos } from './context.ts'

export type Sensibilidade = 'strict' | 'normal' | 'flex'

export interface ExperienciaProfissional {
  cargo?: string
  empresa?: string
  atividades?: string
  inicioAno?: number
  inicioMes?: number
  fimAno?: number
  fimMes?: number
  atual?: boolean
}

export interface ConfigTriagem {
  descritivo: string; cargo_buscado: string; sensibilidade: Sensibilidade
  limiar_aprovado: number; limiar_potencial: number
  pesos: { d1: number; d2: number; d3: number; d4: number; d5: number; d8: number; d9: number; d10: number }
  config: {
    d3_cargo?: string; d3_tempo_min?: number; d3_penalizar?: boolean
    d4_ativo?: boolean; d4_tempo_min?: number
    d5_formacoes?: string[]; d5_nivel_min?: string
    d8_ativo?: boolean; d8_eliminatorio?: boolean
    d9_idioma1?: string; d9_nivel1?: string; d9_idioma2?: string; d9_nivel2?: string
    d10_cidades?: string[]; d10_tolerancia?: string
    salario_min?: number; salario_max?: number
    /** Conhecimentos preferenciais: mantido por compatibilidade. */
    conhecimentos?: string[]
    /** Requisitos eliminatórios, com alternativas separadas por "|". */
    conhecimentos_obrigatorios?: string[]
    minimo_conhecimentos_obrigatorios?: number
    /** Títulos aceitos como alternativas ao cargo-alvo. */
    cargos_compativeis?: string[]
    /** Impede aprovação quando o título/carreira não comprovam a função-alvo. */
    cargo_obrigatorio?: boolean
    termos_excluidos?: string[]
  }
}

export interface DadosCandidato {
  nome?: string; telefone?: string; email?: string; linkedin_url?: string
  cidade?: string; estado?: string; cargo_atual?: string; empresa_atual?: string
  experiencias?: string; formacao?: string; idiomas?: string; salario_pret?: string
  historico?: ExperienciaProfissional[]
  perfilParcial?: boolean; habilidades?: string
  dados_brutos: Record<string, unknown>
}

export interface ResultadoScore {
  score_d1: number; score_d2: number; score_d3: number; score_d4: number
  score_d5: number; score_d8: number; score_d9: number; score_d10: number
  score_total: number; classificacao: 'aprovado' | 'potencial' | 'reprovado' | 'pendente'
  destaque: boolean; detalhes: Record<string, string>
}

type GateCargo = { ativo: boolean; atende: boolean; detalhes: string; titulosAderentes: string[] }
type GateConhecimentos = { atende: boolean; total: number; encontrados: string[]; faltantes: string[]; detalhes: string }

function unique(values: string[]): string[] { return [...new Set(values.map(value => value.trim()).filter(Boolean))] }

const STOPWORDS = new Set(['para','com','sem','uma','das','dos','que','por','the','and','with','from','this','will','como','ser','sua','seu','suas','seus','mais','vaga','cargo','area','anos','ano','empresa','profissional','responsavel','responsabilidades','requisitos','desejavel','experiencia','atividades','conhecimento','conhecimentos','necessario','necessaria','atuar','atuacao','sobre','entre','pela','pelo','nas','nos','um','ou','de','da','do','em','na','no','a','o','e'])
const LIDER_KW = ['gerente','gestor','manager','head','director','diretora','diretor','coordenador','supervisor','lider','leader']
const CARNE_KW = ['frigorifico','bovino','suino','frango','carnes','jbs','marfrig','brf','minerva','meatpacking','beef','pork','poultry','abatedouro','carne']
const ALIM_KW = ['alimentos','food','bebidas','laticinios','nestle','unilever','ambev','danone','fmcg','consumo']
const NIVEL_ORDER = ['tecnico','medio','superior','pos','mba','especializacao','mestrado','doutorado','phd']
const NIVEL_MAP: Record<string, number> = { qualquer: 0, tecnico: 1, medio: 1, superior: 2, pos: 3, mba: 3, especializacao: 3, mestrado: 4, doutorado: 5, phd: 5 }
const NIVEL_IDIOMA: Record<string, number> = { basico: 1, basic: 1, basica: 1, intermediario: 2, intermediate: 2, intermedio: 2, avancado: 3, advanced: 3, avanzado: 3, fluente: 4, fluent: 4, nativo: 4, native: 4 }

function meaningfulTokens(value: unknown): string[] {
  return [...new Set(canonical(value).split(' ').filter(w => w.length >= 2 && !STOPWORDS.has(w) && !/^\d+$/.test(w)))]
}
function roleTerms(value: unknown): string[] {
  // Indicações de inclusão e localidade da vaga não são qualificações profissionais.
  const title = String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(?:(?:vaga|vagas) )?(?:(?:afirmativa|exclusiva|destinada|aberta)s? )?(?:para )?(?:todas as pessoas|pessoas? com deficiencia|pcds?|p c d)\b/gi,' ')
    .replace(/(?:\s+[-–—|]\s*|\s*\()[a-z .']+\s*[/,-]\s*(?:ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to)\b[ )\-–—|]*$/i,' ')
  return meaningfulTokens(title).filter(w=>!['clt','pj','remoto','hibrido','presencial','vaga','vagas','talentos','banco'].includes(w))
}
function roleCompatible(candidato: string, esperado: string): boolean {
  const alvo = roleTerms(esperado)
  const source = canonical(candidato)
  return alvo.length > 0 && alvo.every(w=>matches(source,w))
}
function contemExpressao(texto: unknown, termo: unknown, sensibilidade: Sensibilidade): boolean {
  const target = canonical(termo)
  return evidence(texto).some(s=>matches(s,target,sensibilidade))
}
function configSeguro(cfg: ConfigTriagem): ConfigTriagem['config'] { return cfg.config || {} }
function titulosDoCandidato(d: DadosCandidato): string[] { return [d.cargo_atual, ...(d.historico || []).map(item => item.cargo)].map(value => String(value || '').trim()).filter(Boolean) }
function evidenciaProfissional(d: DadosCandidato): string {
  return [d.cargo_atual, d.experiencias, d.habilidades, ...(d.historico || []).flatMap(item=>[item.cargo,item.atividades])].filter(Boolean).join(' · ')
}
function perfilCompleto(d: DadosCandidato): string { return [evidenciaProfissional(d), d.formacao, d.idiomas].filter(Boolean).join(' · ') }

function avaliarCargo(cfg: ConfigTriagem, d: DadosCandidato): GateCargo {
  const config = configSeguro(cfg)
  const alvo = config.d3_cargo || cfg.cargo_buscado
  const cargosAceitos = unique([alvo, ...(config.cargos_compativeis || [])].filter(Boolean))
  const termosAlvo = cargosAceitos.flatMap(roleTerms)
  const termosExcluidos = (config.termos_excluidos || []).filter(termo => contemExpressao(evidenciaProfissional(d), termo, cfg.sensibilidade))
  if (termosExcluidos.length) return { ativo:true, atende:false, detalhes: 'Termos excluídos identificados: ' + termosExcluidos.join(', '), titulosAderentes:[] }
  const ativo = config.cargo_obrigatorio !== false && termosAlvo.length > 0
  if (!ativo) return { ativo: false, atende: true, detalhes: 'Cargo obrigatório não configurado', titulosAderentes: [] }
  const titulos = unique(titulosDoCandidato(d))
  const titulosAderentes = titulos.filter(titulo => cargosAceitos.some(referencia => roleCompatible(titulo, referencia)))
  if (!titulos.length) return { ativo, atende: false, detalhes: 'Sem cargo ou histórico profissional para validar a função-alvo', titulosAderentes: [] }
  return titulosAderentes.length
    ? { ativo, atende: true, detalhes: `Título compatível: ${titulosAderentes.join(' | ')}`, titulosAderentes }
    : { ativo, atende: false, detalhes: `Cargo/família divergente. Esperado: ${cargosAceitos.join(' ou ')}`, titulosAderentes: [] }
}

function alternativas(requisito: string): string[] { return requisito.split(/\s*\|\s*|\s+(?:ou|or)\s+/i).map(item => item.trim()).filter(Boolean) }
function avaliarConhecimentos(cfg: ConfigTriagem, d: DadosCandidato): GateConhecimentos {
  const config = configSeguro(cfg)
  const requisitos = unique(config.conhecimentos_obrigatorios || [])
  if (!requisitos.length) return { atende: true, total: 0, encontrados: [], faltantes: [], detalhes: 'Sem conhecimento eliminatório configurado' }
  const sources = [
    ...(d.historico || []).flatMap((h,i) => [
      { label:'cargo ' + (i+1), text:h.cargo },
      { label:'atividades ' + (i+1), text:h.atividades },
    ]),
    { label:'título', text:d.cargo_atual }, { label:'habilidades declaradas', text:d.habilidades },
    { label:'experiência', text:d.experiencias },
  ].map(s=>({...s, clauses:evidence(s.text)}))
  const encontrados: string[] = []; const faltantes: string[] = []; const origens:string[] = []
  for (const requisito of requisitos) {
    let found = false
    for (const term of alternativas(requisito)) {
      const target = canonical(term)
      const src = sources.find(s=>s.clauses.some(c=>matches(c,target,cfg.sensibilidade)))
      if (!src) continue
      encontrados.push(term)
      origens.push(term+' ('+src.label+')')
      found = true
      break
    }
    if (!found) faltantes.push(requisito)
  }
  const minimo = Math.max(1, Math.min(requisitos.length, config.minimo_conhecimentos_obrigatorios || requisitos.length))
  const atende = encontrados.length >= minimo
  return { atende, total: requisitos.length, encontrados, faltantes, detalhes: `Evidências: ${encontrados.length}/${requisitos.length}${origens.length ? ' · ' + origens.join(', ') : ''}${faltantes.length ? ` · Não identificados: ${faltantes.join(', ')}` : ''}` }
}

function calcD1(cfg: ConfigTriagem, d: DadosCandidato, gateCargo:GateCargo) {
  const perfil = perfilCompleto(d)
  const preferencias = (configSeguro(cfg).conhecimentos || []).map(item => item.trim()).filter(Boolean)
  if (!perfil) return { score: 0, detalhe: 'Sem dados para comparar' }
  const tituloAlvo = roleTerms(configSeguro(cfg).d3_cargo || cfg.cargo_buscado)
  const coberturaLiteral = tituloAlvo.length ? Math.max(0,...titulosDoCandidato(d).map(title=>{
    const source = canonical(title)
    return tituloAlvo.filter(term=>matches(source,term,cfg.sensibilidade)).length/tituloAlvo.length
  })) : 0
  // Um título explicitamente cadastrado como equivalente é evidência forte e
  // não deve perder para a simples diferença de nomenclatura (ex.: Analista SAP).
  const coberturaTitulo = gateCargo.ativo && gateCargo.atende ? Math.max(coberturaLiteral, 0.85) : coberturaLiteral
  const termosVaga = unique(evidence(cfg.descritivo).flatMap(meaningfulTokens))
  const termosPerfil = new Set(evidence(perfil).flatMap(meaningfulTokens))
  const coberturaVaga = termosVaga.length ? termosVaga.filter(term=>termosPerfil.has(term)).length / termosVaga.length : 0
  const base = Math.round((tituloAlvo.length && termosVaga.length ? coberturaTitulo * 0.65 + coberturaVaga * 0.35 : coberturaTitulo || coberturaVaga) * 100)
  if (!preferencias.length) return { score: base, detalhe: `Aderência de título: ${(coberturaTitulo * 100).toFixed(0)}% · Contexto da vaga: ${(coberturaVaga * 100).toFixed(0)}%` }
  const encontrados = preferencias.filter(termo => alternativas(termo).some(t=>contemExpressao(evidenciaProfissional(d), t, cfg.sensibilidade)))
  const conhecimento = Math.round((encontrados.length / preferencias.length) * 100)
  return { score: Math.round(base * 0.7 + conhecimento * 0.3), detalhe: `Aderência: ${base}% · Preferenciais: ${encontrados.length}/${preferencias.length}${encontrados.length ? ` (${encontrados.join(', ')})` : ''}` }
}
/** LinkedIn é evidência de contato, não mérito profissional. */
function calcD2(_cfg: ConfigTriagem, d: DadosCandidato) { return { score: 100, detalhe: d.linkedin_url ? 'LinkedIn informado — critério neutro' : 'LinkedIn não informado — critério neutro' } }
function calcD3(cfg: ConfigTriagem, d: DadosCandidato, cargo: GateCargo) {
  const config = configSeguro(cfg); const tempoMinimo = Math.max(1, config.d3_tempo_min || 3)
  const relevantes = (d.historico || []).filter(item => cargo.titulosAderentes.includes(String(item.cargo || '').trim()))
  const hoje = new Date()
  const atual = hoje.getFullYear()*12 + hoje.getMonth()+1
  const cobertura = new Set<number>()
  for (const item of relevantes) {
    if (!item.inicioAno || (!item.fimAno && !item.atual)) continue
    const inicio = item.inicioAno * 12 + (item.inicioMes || 1)
    const fim = item.atual ? atual : item.fimAno! * 12 + (item.fimMes || 12)
    if (!Number.isInteger(inicio) || inicio < 1900*12 || inicio>atual || fim<inicio) continue
    for(let m=inicio;m<=Math.min(fim,atual);m++) cobertura.add(m)
  }
  const meses = cobertura.size
  if (!meses) return { score: cargo.atende ? 50 : (config.d3_penalizar ? 0 : 20), detalhe: cargo.atende ? 'Cargo aderente, mas sem datas suficientes para calcular o tempo' : 'Sem experiência relevante comprovável' }
  const anos = Math.round((meses / 12) * 10) / 10
  const score = anos >= tempoMinimo + 2 ? 100 : anos >= tempoMinimo ? 85 : anos >= tempoMinimo * 0.65 ? 65 : anos >= 1 ? 45 : 20
  return { score, detalhe: `${anos.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ano(s) em cargo compatível` }
}
function calcD4(cfg: ConfigTriagem, d: DadosCandidato) {
  const config = configSeguro(cfg)
  if (!config.d4_ativo) return { score: 100, detalhe: 'Liderança não avaliada — critério neutro' }
  const temLideranca = titulosDoCandidato(d).some(title=>LIDER_KW.some(term=>matches(canonical(title),term))) ||
    evidence(evidenciaProfissional(d)).some(s=>/\b(?:liderei|liderava|gerenciei|coordenei|supervisionei|gestao de equipes?|lideranca de equipes?|team management)\b/.test(s))
  return temLideranca ? { score: 100, detalhe: 'Liderança identificada' } : { score: 0, detalhe: 'Sem liderança identificada' }
}
function calcD5(cfg: ConfigTriagem, d: DadosCandidato) {
  const config = configSeguro(cfg); const formacoes = (config.d5_formacoes || []).map(norm).filter(Boolean); const nivelMinimo = norm(config.d5_nivel_min || 'qualquer')
  if (!formacoes.length && nivelMinimo === 'qualquer') return { score: 100, detalhe: 'Formação não configurada — critério neutro' }
  const formacao = evidence(d.formacao).filter(s=>!(/\b(?:incomplet[oa]|cursando|trancad[oa]|interrompid[oa]|in progress|ongoing|incomplete|studying)\b/.test(s))).join(' ').replace(/\b(?:graduacao|bacharelado|bacharel|licenciatura|tecnologo|bachelor)\b/g,'superior')
  if (!formacao) return { score: 0, detalhe: d.formacao ? 'Formação em andamento ou sem conclusão comprovada' : 'Formação não informada' }
  const areaAderente = !formacoes.length || formacoes.some(requisito => matches(formacao,canonical(requisito)))
  const nivelCandidato = [...NIVEL_ORDER].reverse().find(nivel => matches(formacao,nivel)) || 'qualquer'
  const nivelAderente = (NIVEL_MAP[nivelCandidato] || 0) >= (NIVEL_MAP[nivelMinimo] || 0)
  if (!areaAderente && !nivelAderente) return { score: 0, detalhe: 'Formação fora do perfil' }
  if (!areaAderente || !nivelAderente) return { score: 45, detalhe: !areaAderente ? 'Área de formação divergente' : 'Nível abaixo do mínimo' }
  return { score: 100, detalhe: `Formação aderente: ${nivelCandidato}` }
}
function calcD8(cfg: ConfigTriagem, d: DadosCandidato) {
  const config = configSeguro(cfg)
  if (!config.d8_ativo && !config.d8_eliminatorio) return { score: 100, detalhe: 'Indústria não avaliada — critério neutro' }
  const texto = evidence([d.empresa_atual, evidenciaProfissional(d), ...(d.historico || []).map(h=>h.empresa)].filter(Boolean).join(' · '))
  if (CARNE_KW.some(termo => texto.some(s=>matches(s,termo)))) return { score: 100, detalhe: 'Experiência em indústria de carne ✓' }
  if (ALIM_KW.some(termo => texto.some(s=>matches(s,termo)))) return { score: 60, detalhe: 'Experiência em alimentos (não carne)' }
  return { score: 0, detalhe: config.d8_eliminatorio ? 'Sem experiência em carne — eliminatório' : 'Sem experiência na indústria priorizada' }
}
function idiomaNA(idioma?: string): boolean { const texto = norm(idioma); return !texto || texto.includes('nao aplicavel') || texto.includes('nao exigido') }
function nivelIdioma(texto: string, idioma: string): number {
  const levels = {...NIVEL_IDIOMA,a1:1,a2:1,b1:2,b2:2,c1:3,c2:4,nativa:4,fluido:4}
  const wanted = canonical(idioma)
  let best = 0
  for (const part of texto.split(/[|;,\n]/)) {
    const words = canonical(part).split(' ')
    const start = words.indexOf(wanted)
    if (start < 0 || /\b(?:nao|sem|sin|never|without)\b/.test(words.slice(0,start).join(' '))) continue
    const rest = words.slice(start+1)
    const end = rest.findIndex(w=>['ingles','espanhol','portugues','alemao','frances','italiano','german','french','italian'].includes(w))
    const level = (end<0 ? rest : rest.slice(0,end)).find(w=>Object.hasOwnProperty.call(levels,w))
    best = Math.max(best,level ? levels[level] : 1)
  }
  return best
}
function calcD9(cfg: ConfigTriagem, d: DadosCandidato) {
  const config = configSeguro(cfg)
  if (idiomaNA(config.d9_idioma1) && idiomaNA(config.d9_idioma2)) return { score: 100, detalhe: 'Idiomas não avaliados — critério neutro' }
  const idioma1 = config.d9_idioma1 || ''; const nivel1 = NIVEL_IDIOMA[norm(config.d9_nivel1 || 'avancado')] || 3
  const idioma2 = config.d9_idioma2 || ''; const nivel2 = NIVEL_IDIOMA[norm(config.d9_nivel2 || 'intermediario')] || 2
  const nota1 = idiomaNA(idioma1) ? 100 : Math.min(100, Math.round((nivelIdioma(d.idiomas || '', idioma1) / nivel1) * 100))
  const nota2 = idiomaNA(idioma2) ? 100 : Math.min(100, Math.round((nivelIdioma(d.idiomas || '', idioma2) / nivel2) * 100))
  return { score: idiomaNA(idioma1) ? nota2 : idiomaNA(idioma2) ? nota1 : Math.round(nota1 * 0.6 + nota2 * 0.4), detalhe: `${idioma1}: ${nota1}%${idioma2 ? ` · ${idioma2}: ${nota2}%` : ''}` }
}
function calcD10(cfg: ConfigTriagem, d: DadosCandidato) {
  const cidades = (configSeguro(cfg).d10_cidades || []).map(norm).filter(Boolean)
  if (!cidades.length) return { score: 100, detalhe: 'Localização não restringida — critério neutro' }
  const cidade = norm(d.cidade?.replace(/[,\/ -]+(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\s*$/i,''))
  if (!cidade) return { score: 35, detalhe: 'Localização não informada' }
  return cidades.some(aceita => cidade === aceita || [cidade,norm(d.estado)].join(' ') === aceita) ? { score: 100, detalhe: `Cidade aderente: ${d.cidade}` } : { score: 0, detalhe: `Fora da região: ${d.cidade}` }
}
function parseSalario(valor?: string): number | null { if (!valor) return null; let numero = String(valor).replace(/[^0-9,.-]/g, ''); if (/^\d{1,3}(?:\.\d{3})+$/.test(numero)) numero=numero.replace(/\./g,''); else if (numero.includes(',') && numero.includes('.')) numero = numero.replace(/\./g, '').replace(',', '.'); else numero = numero.replace(',', '.'); const resultado = Number(numero); return Number.isFinite(resultado) && resultado > 0 ? resultado : null }

export function calcularScore(cfg: ConfigTriagem, d: DadosCandidato): ResultadoScore {
  const config = configSeguro(cfg); const cargo = avaliarCargo(cfg, d); const conhecimentos = avaliarConhecimentos(cfg, d)
  const r1 = calcD1(cfg, d, cargo); const r2 = calcD2(cfg, d); const r3 = calcD3(cfg, d, cargo); const r4 = calcD4(cfg, d); const r5 = calcD5(cfg, d); const r8 = calcD8(cfg, d); const r9 = calcD9(cfg, d); const r10 = calcD10(cfg, d)
  const base = { score_d1:r1.score, score_d2:r2.score, score_d3:r3.score, score_d4:r4.score, score_d5:r5.score, score_d8:r8.score, score_d9:r9.score, score_d10:r10.score }
  const detalhes = { d1:r1.detalhe, d2:r2.detalhe, d3:r3.detalhe, d4:r4.detalhe, d5:r5.detalhe, d8:r8.detalhe, d9:r9.detalhe, d10:r10.detalhe, gate_cargo:cargo.detalhes, gate_conhecimentos:conhecimentos.detalhes }
  const semCriterio = !norm(cfg.cargo_buscado) && !norm(cfg.descritivo) && conhecimentos.total === 0
  if (!semCriterio && (d.perfilParcial || !evidenciaProfissional(d) || (cargo.ativo && !titulosDoCandidato(d).length))) {
    return { ...base, score_total:0, classificacao:'pendente', destaque:false, detalhes:{...detalhes,revisao:'Perfil incompleto. Conferir manualmente na Gupy antes de classificar.'} }
  }
  const motivo = semCriterio ? 'Triagem bloqueada: importe ou configure a vaga antes de avaliar candidatos.' : cargo.ativo && !cargo.atende ? `Cargo/família incompatível: ${cargo.detalhes}` : conhecimentos.total > 0 && !conhecimentos.atende ? `Requisitos essenciais não comprovados: ${conhecimentos.faltantes.join(', ')}` : config.d8_eliminatorio && r8.score < 100 ? 'Critério eliminatório: indústria de carne' : ''
  if (motivo) return { ...base, score_total:0, classificacao:'reprovado', destaque:false, detalhes:{ ...detalhes, eliminado:motivo } }
  const p = cfg.pesos; const totalPesos = Object.values(p).reduce((total, valor) => total + valor, 0) || 100
  let scoreTotal = Math.round((r1.score*p.d1 + r2.score*p.d2 + r3.score*p.d3 + r4.score*p.d4 + r5.score*p.d5 + r8.score*p.d8 + r9.score*p.d9 + r10.score*p.d10) / totalPesos)
  let salarioDetalhe = 'Pretensão não informada — sem impacto'; const salario = parseSalario(d.salario_pret)
  if ((config.salario_min || config.salario_max) && salario) { const minimo = config.salario_min || 0; const maximo = config.salario_max || Infinity; if (salario >= minimo && salario <= maximo) { scoreTotal = Math.min(100, scoreTotal + 3); salarioDetalhe = 'Dentro da faixa — bônus +3' } else if (maximo !== Infinity && salario > maximo * 1.15) { scoreTotal = Math.max(0, scoreTotal - 3); salarioDetalhe = 'Acima da faixa — ajuste -3' } else if (salario < minimo) { scoreTotal = Math.min(100, scoreTotal + 1); salarioDetalhe = 'Abaixo da faixa — bônus +1' } }
  const classificacao = scoreTotal >= cfg.limiar_aprovado ? 'aprovado' : scoreTotal >= cfg.limiar_potencial ? 'potencial' : 'reprovado'
  return { ...base, score_total:scoreTotal, classificacao, destaque:classificacao === 'aprovado' && scoreTotal >= 80, detalhes:{ ...detalhes, salario:salarioDetalhe } }
}
