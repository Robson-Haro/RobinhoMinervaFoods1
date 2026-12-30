import {vacancyText} from './vacancy-text.js'
const sections = [
  ['description','Sobre a função'],
  ['responsibilities','Responsabilidades e atribuições'],
  ['prerequisites','Requisitos e qualificações'],
  ['relevantExperiences','Experiências relevantes'],
  ['additionalInformation','Informações adicionais'],
] as const

export function jobDescription(job:Record<string,unknown>){
  const parts=sections.map(([key,title])=>({key,title,text:vacancyText(job?.[key])}))
  const missing=parts.filter(p=>!p.text && (p.key==='responsibilities'||p.key==='prerequisites')).map(p=>p.title)
  const available=parts.filter(p=>p.text)
  // Additional information (e.g. benefits) is visible but not a scoring criterion.
  const criteria=available.filter(p=>p.key!=='additionalInformation').map(p=>p.text).join('\n\n')
  return {available,missing,criteria}
}
