function plain(value) {
  if(Array.isArray(value))return value.map(plain).filter(Boolean).join('\n')
  if(typeof value!=='string')return ''
  const entities={nbsp:' ',amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",bull:'•',ndash:'–',mdash:'—'}
  return value.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,'')
    .replace(/<li\b[^>]*>/gi,'\n• ').replace(/<\/?(?:br|p|div|h[1-6]|ul|ol|li)\b[^>]*>/gi,'\n')
    .replace(/<[^>]+>/g,'').replace(/&(#x[\da-f]+|#\d+|\w+);/gi,(all,key)=>{
      if(!key.startsWith('#'))return entities[key]??all
      const n=Number(key.slice(1).replace(/^x/i,'0x'))
      return n>0 && n<=0x10ffff?String.fromCodePoint(n):''
    }).replace(/[^\S\n]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{3,}/g,'\n\n').trim()
}

// Filter institutional copy sentence by sentence. Keep the employer's name in
// actual duties (e.g. "Representar a Minerva Foods em auditorias").
export function vacancyText(value) {
  const text=plain(value)
  const segments=text.replace(/([.!?])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ])/g,'$1\n')
    .replace(/\s+(?=(?:responsabilidades e atribuições|requisitos e qualificações|missão do cargo|principais atividades|experiências relevantes|informações adicionais)\s*[:–-])/gi,'\n')
    .split('\n')
  let about=false
  const result=[]
  for(const original of segments){
    const line=original.trim()
    const key=line.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/^[•\s-]+/,'')
    if(!key)continue
    if(/^(?:sobre (?:nos|a (?:empresa|minerva(?: foods)?))|quem somos|conheca (?:a )?minerva(?: foods)?|apresentacao (?:da empresa|da minerva(?: foods)?))\s*[:.!]?$/.test(key)){
      about=true
      continue
    }
    if(/^(?:responsabilidades|atribuicoes|requisitos|qualificacoes|missao|objetivo|sobre a (?:vaga|funcao)|atividades|principais|experiencias|informacoes adicionais|beneficios|buscamos|procuramos|estamos (?:buscando|contratando)|voce|o profissional|a pessoa|gerenciar|coordenar|supervisionar|garantir|liderar|atender|planejar|formacao|experiencia|desenvolver|implementar)\b/.test(key))about=false
    if(about)continue
    if(/^(?:(?:a )?minerva foods (?:e |eh |esta presente|atua |possui |conta com|tem presenca|se destaca)|somos (?:a minerva foods|lider(?:es)? (?:em|na) exportacao)|alem do brasil,? a minerva|com (?:suas|nossas) \d+ unidades industriais|(?:a empresa |estamos )?presente[s]? em .*paises.*(?:plantas|unidades)|(?:nossos produtos sao )?comercializados para clientes do mundo todo)/.test(key))continue
    result.push(line)
  }
  return result.join('\n')
}
