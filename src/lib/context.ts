// Vocabulário explícito em PT/EN/ES. Equivalências amplas só por configuração do recrutador.
const aliases: [RegExp, string][] = [
  [/\b(?:payroll|folha de pagamentos?|nomina)\b/g, "folha pagamento"],
  [/\b(?:sap )?s ?4 ?hana\b/g, 'sap s4hana'],
  [/\b(?:success ?factors|sfsf)\b/g, 'successfactors'],
  [/\b(?:sap )?sf ec\b/g, 'sap successfactors employee central'],
  [/\b(?:successfactors ec)\b/g, 'successfactors employee central'],
  [/\brole based permissions?\b/g, 'rbp'],
  [/\b(?:metadata framework|meta data framework)\b/g, 'mdf'],
  [/\b(?:power ?bi|pbi)\b/g, 'powerbi'],
  [/\b(?:restful|rest)\b/g, 'rest'],
  [/\b(?:apis|application programming interfaces?)\b/g, 'api'],
  [/\b(?:recursos humanos|human resources|rrhh|hr)\b/g, 'rh'],
  [/\b(?:recrutamento e selecao|reclutamiento y seleccion|recruitment and selection|talent acquisition|atracao de talentos|r s)\b/g, 'recrutamento selecao'],
  [/\b(?:gestao de pessoas|people management|gestion de personas)\b/g, 'gestao pessoas'],
  [/\b(?:seguranca do trabalho|seguridad laboral|occupational safety)\b/g, 'seguranca trabalho'],
  [/\b(?:treinamento e desenvolvimento|learning and development|t d|l d)\b/g, 'treinamento desenvolvimento'],
  [/\b(?:saude e seguranca do trabalho|sst)\b/g, 'saude seguranca trabalho'],
  [/\b(?:controle de qualidade|quality control|control de calidad)\b/g, 'controle qualidade'],
  [/\b(?:quality assurance|garantia da qualidade)\b/g, 'garantia qualidade'],
  [/\b(?:manufacturing|production|produccion)\b/g, 'producao'],
  [/\b(?:deboning|deshuese|desossa)\b/g, 'desossa'],
  [/\b(?:slaughter|faena)\b/g, 'abate'],
  [/\b(?:abatedouros?|slaughterhouse|meatpacking|frigorificos?)\b/g, 'frigorifico'],
  [/\b(?:bovinos?|bovinas?|beef|carne de boi)\b/g, 'bovino'],
  [/\b(?:suinos?|suinas?|pork|carne de porco)\b/g, 'suino'],
  [/\b(?:poultry|aves|frangos?|pollo)\b/g, 'frango'],
  [/\b(?:meat industry|industria carnica|industria de carnes?)\b/g, 'industria carne'],
  [/\b(?:maintenance|mantenimiento)\b/g, 'manutencao'],
  [/\b(?:packaging|empaque|embalagem)\b/g, 'embalagem'],
  [/\b(?:supply chain|cadeia de suprimentos|cadena de suministro)\b/g, 'cadeia suprimentos'],
  [/\b(?:payables|accounts payable|cuentas por pagar)\b/g, 'contas pagar'],
  [/\b(?:accounts receivable|cuentas por cobrar)\b/g, 'contas receber'],
  [/\b(?:accounting|contabilidad)\b/g, 'contabilidade'],
  [/\b(?:procurement|purchasing)\b/g, 'compras'],
  [/\b(?:quality|calidad)\b/g, 'qualidade'],
  [/\b(?:gestora|gestor)\b/g, 'gestor'],
  [/\b(?:engenheira|engineer|ingenier[oa])\b/g, 'engenheiro'],
  [/\b(?:tecnica|technician|tecnico)\b/g, 'tecnico'],
  [/\b(?:assistant|asistente)\b/g, 'assistente'],
  [/\b(?:specialist|especialista)\b/g, 'especialista'],
  [/\b(?:director|diretora|directora)\b/g, 'diretor'],
  [/\b(?:business rules?|regras? de negocio)\b/g, 'regras negocio'],
  [/\b(?:position management|gestao de posicoes)\b/g, 'gestao posicoes'],
  [/\b(?:foundation objects?|objetos de fundacao)\b/g, 'foundation objects'],
  [/\b(?:web hooks?|webhooks?)\b/g, 'webhook'],
  [/\b(?:o data|odata)\b/g, 'odata'],
  [/\b(?:warehouse|almacen)\b/g, 'armazem'],
  [/\b(?:logistics|logistica)\b/g, 'logistica'],
  [/\b(?:analyst|analista)\b/g, 'analista'],
  [/\b(?:manager|gerente|gerenta)\b/g, 'gerente'],
  [/\b(?:coordinator|coord|coordenadora?|coordinadora?)\b/g, 'coordenador'],
  [/\b(?:supervisora|supervisor)\b/g, 'supervisor'],
  [/\b(?:team leader|lider de equipe|lider de time)\b/g, 'lider'],
  [/\b(?:sr|seniora)\b/g, 'senior'], [/\bjr\b/g, 'junior'],
  [/\b(?:english|inglesa)\b/g, 'ingles'], [/\b(?:spanish|espanol)\b/g, 'espanhol'],
  [/\b(?:portuguese|portuguesa)\b/g, 'portugues'],
]

export function norm(value: unknown): string {
  return String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\bc\+\+/g,'cplusplus').replace(/\bc#/g,'csharp').replace(/\.net\b/g,' dotnet')
    .replace(/[^a-z0-9]+/g,' ').trim()
}

export function canonical(value: unknown): string {
  let s = norm(value)
  for (const [pattern, replacement] of aliases) s = s.replace(pattern, replacement)
  return s
}

const negative = /\b(?:nao|nunca|sem|nenhum[ao]?|jamais|sin|ningun[ao]?|no (?:experience|knowledge|skills?|exposure|tengo|cuento|manejo|domino)|not|never|without|lack of|desconheco|busco aprender|pretendo aprender|quero aprender|interesse em aprender|desejo aprender|willing to learn)\b/
const cuts = /(?:[\n;|·•!?]+|\.(?:\s+|$)|\b(?:mas|porem|contudo|but|pero|entretanto|however)\b|,\s*(?=(?:tenho|possuo|usei|utilizei|trabalhei|domino|implementei|atuo|experi[eê]ncia)\b))/i

/** Segmenta antes de normalizar para não misturar empregos, campos ou frases.
 * Uma negativa só afeta a parte seguinte da oração. Casos ambíguos exigem leitura humana. */
export function evidence(value: unknown, vacancy = false): string[] {
  const result = new Set<string>()
  for (const phrase of String(value ?? '').replace(/<\/?(?:li|br|p|div)\b[^>]*>/gi, ';').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi,' ').split(cuts)) {
    let s = canonical(phrase).replace(/\bnao (?:so|apenas|somente)\b/g, '')
    if (/\b(?:nao|nunca|jamais) (?:tenho|possuo|domino|utilizo|conheco|utilizei|usei|trabalhei|tive|aprendi|sei|pratiquei)\b/.test(s) &&
        !/\b(?:e|and|y) (?:nao|nunca|jamais)\b/.test(s)) continue
    if (vacancy && /\b(?:nao e|opcional|desejavel|desejaveis|diferencial|preferencial|plus|nao obrigatori[ao]s?|nao exigid[ao]s?|nao necessari[ao]s?)\b/.test(s)) continue
    if (/\b(?:nao (?:tenho|possuo|domino|utilizo|conheco)$|sem experiencia$|nao se aplica$|nenhum conhecimento$|nao domino\b$)/.test(s)) continue
    const stop = s.search(negative)
    if (stop >= 0) s = s.slice(0, stop).trim()
    if (s) result.add(s)
  }
  return [...result]
}

function singular(w: string) {
  return w.length > 4 ? w.replace(/oes$/, 'ao').replace(/s$/, '') : w
}

export function matches(source: string, target: string, mode: 'strict'|'normal'|'flex' = 'normal'): boolean {
  if (!target || !source) return false
  if ((' '+source+' ').includes(' '+target+' ')) return true
  if (mode === 'strict') return false
  const clean = (s:string) => s.split(' ').filter(w=> !['da','de','do','das','dos','em','of','del','e','and'].includes(w)).map(singular)
  const words = clean(source), requested = clean(target)
  if (!requested.length) return false
  for (let i=0; i<words.length; i++) {
    if (words[i] !== requested[0]) continue
    let j = 1
    for (let k=i+1; j<requested.length && k<words.length && k<i+requested.length+(mode==='flex'?2:0); k++) {
      if (words[k] === requested[j]) j++
      else if (mode !== 'flex') break
    }
    if (j === requested.length) return true
  }
  return false
}

const catalog = ['SAP S/4HANA','SAP','ABAP','API','REST','SOAP','JSON','XML','SQL','Power BI','Protheus','TOTVS','Salesforce','Python','Java','.NET','SuccessFactors','Employee Central','MDF','RBP','OData','CPI','Gupy','Excel','C#','C++','JavaScript']
export function sugerirRequisitos(teor: string): string[] {
  // Cabeçalhos se aplicam à lista inteira até mudar de seção.
  const sections = teor.replace(/<\/?(?:ul|ol|li|p|br|div|h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]*>/g,' ').replace(/&nbsp;/gi,' ')
    .replace(/\b(obrigat[óo]ri[oa]s?|desej[áa]ve(?:l|is)|opcional)\s*(?:,| e )\s*/gi, '$1;')
  const clauses:string[] = []
  let optional = false
  for (const part of sections.split(/[;\n]+/)) {
    const heading = norm(part.split(':')[0])
    if (!heading) continue
    if (/^(?:(?:requisitos?|conhecimentos?|qualificacoes|habilidades|competencias|itens|serao?|sao) )?(?:desejaveis|desejavel|opcionais|opcional|diferenciais|diferencial|um diferencial|preferenciais|nice to have|optional|preferidos)$/.test(heading)) {
      optional = true
      continue
    }
    if (/^(?:pre requisitos|requisitos(?: e qualificacoes)?|obrigatorios|necessarios|exigencias|must have|required)$/.test(heading) || /\bobrigatori[ao]s?\b/.test(heading)) optional = false
    if (!optional) clauses.push(...evidence(part,true))
  }
  const suggestions = new Set<string>()
  for (const clause of clauses) {
    const terms = catalog.filter(t=>matches(clause,canonical(t),'strict') && !(t==='SAP' && clause.includes('sap s4hana')))
    if (/\b(?:ou|or)\b/.test(clause) && terms.length === 2) suggestions.add(terms.join(' | '))
    else if (!/\b(?:ou|or)\b/.test(clause)) terms.forEach(t=>suggestions.add(t))
  }
  return [...suggestions].slice(0,6)
}
