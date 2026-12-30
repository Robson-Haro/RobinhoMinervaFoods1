import type { DadosCandidato, ExperienciaProfissional } from './engine'

type Row = Record<string, any>
const list = (v: unknown): any[] => Array.isArray(v) ? v : v != null ? [v] : []
function text(v: any): string {
  if (Array.isArray(v)) return [...new Set(v.map(text).filter(Boolean))].join(' · ')
  if (v && typeof v === 'object') return text(v.name || v.label || v.value || v.number || v.email || v.description || v.title)
  return String(v ?? '').replace(/<[^>]*>/g,' ').replace(/&nbsp;/g,' ').trim()
}
const first = (...values: any[]) => values.flatMap(list).map(text).find(Boolean) || ''
function number(v: unknown,min:number,max:number) {
  const n = Number(v)
  return Number.isInteger(n) && n>=min && n<=max ? n : undefined
}
function date(v:any) {
  const iso = text(v).match(/^(\d{4})(?:[-/](\d{1,2}))?/)
  const local = text(v).match(/(?:^|\/)(\d{1,2})\/(\d{4})$/)
  return {year:v?.year || iso?.[1] || local?.[2], month:v?.month || iso?.[2] || local?.[1]}
}
function mapExperience(e:Row): ExperienciaProfissional {
  const start = date(e.startDate || e.startedAt)
  const end = date(e.endDate || e.endedAt)
  const current = e.current ?? e.isCurrent ?? e.currentJob ?? e.isCurrentJob
  return {
    cargo:first(e.role,e.position,e.title,e.jobTitle,e.roleName,e.positionName),
    empresa:first(e.organization,e.company,e.organizationName,e.companyName),
    atividades:text([e.activitiesPerformed,e.responsibilities,e.activities,e.description,e.summary,e.skills,e.achievements]),
    inicioAno:number(e.startYear || start.year,1900,2200), inicioMes:number(e.startMonth || start.month,1,12),
    fimAno:number(e.endYear || end.year,1900,2200), fimMes:number(e.endMonth || end.month,1,12),
    atual:/^(true|1|atual|present|current|sim)$/i.test(String(current ?? e.endDate)),
  }
}

/** Combina campos de currículo conhecidos, sem pontuar respostas pessoais ou campos arbitrários. */
export function mapearPerfilGupy(application:Row): DadosCandidato {
  const basic = application.candidate || application.manualCandidate || {}
  const profile = application.candidateProfile || basic
  const sources = [...new Set([profile,profile.resume,profile.curriculum,basic,basic.resume,basic.curriculum,application.resume].filter(Boolean))]
  function fields(...keys:string[]): any[] {
    return sources.flatMap(s=>keys.flatMap(k=>list(s[k]))).filter(Boolean)
  }
  const raw = fields('experience','experiences','professionalExperiences','workExperiences','employmentHistory')
  const historico = [...new Map(raw.filter(x=>typeof x==='object').map(mapExperience)
    .filter(h=>h.cargo || h.atividades || h.empresa).map(h=>[JSON.stringify(h),h])).values()]
  const current = [...historico].sort((a,b)=> Number(b.atual)-Number(a.atual) ||
    (b.inicioAno||0)-(a.inicioAno||0) || (b.inicioMes||0)-(a.inicioMes||0))[0]
  const address = fields('addresses','address')[0] || {}
  const firstName = first(profile.firstName,basic.firstName,profile.name,basic.name)
  const lastName = first(profile.lastName,basic.lastName)
  const education = fields('education','educations','academicEducation','academicBackground')
  const languages = fields('languages','language')
  const experiences = historico.map(h=>text([h.cargo,h.atividades]))
  const summary = fields('professionalSummary','professionalDescription','summary')
  return {
    nome:firstName.endsWith(lastName) ? firstName : [firstName,lastName].filter(Boolean).join(' '),
    telefone:first(profile.phoneNumbers,profile.phoneNumber,basic.mobileNumber,basic.phoneNumber),
    email:first(profile.emailAddresses,profile.emailAddress,basic.email),
    linkedin_url:first(profile.linkedinProfileUrl,profile.linkedinUrl,basic.linkedinProfileUrl),
    cidade:first(address.city,address.cityName,profile.city,basic.city),
    estado:first(address.stateCode,address.state,profile.state,basic.state),
    cargo_atual:first(current?.atual && current.cargo || '',profile.currentRole,basic.currentRole,basic.position,current?.cargo),
    empresa_atual:first(current?.atual && current.empresa || '',profile.currentCompany,basic.currentCompany,current?.empresa),
    experiencias:text([...experiences,...raw.filter(x=>typeof x==='string'),...summary]),
    habilidades:text(fields('skills','competencies','technicalSkills','professionalSkills')),
    formacao:education.map(e=>typeof e==='string'? e:text([e.degree,e.level,e.educationLevel,e.course,e.courseName,e.fieldOfStudy,e.institution,e.status]).split(' · ').join(' ')).join(' | '),
    idiomas:languages.map(l=>typeof l==='string'? l:text([l.name || l.language || l.languageName,l.level || l.proficiency || l.languageLevel])).join(' | '),
    salario_pret:first(application.salaryExpectation,application.salary),
    perfilParcial: application.candidateProfile === null || (!historico.length && !summary.length && !raw.length),
    historico, dados_brutos:application,
  }
}
