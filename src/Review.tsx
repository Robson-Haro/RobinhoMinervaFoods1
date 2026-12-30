import {useEffect,useRef,useState} from 'react'
import type {DadosCandidato, ResultadoScore} from './lib/engine'

type Candidate = DadosCandidato & ResultadoScore & {applicationId: string|number; stepAtual:string}
const clean = (s = '') => s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
const classes = {pendente:'Revisar', aprovado:'Aprovado', potencial:'Potencial', reprovado:'Reprovado'}
const reasonLabels: Record<string,string> = {d1:'Experiência e competências',d2:'LinkedIn',d3:'Tempo na função',d4:'Liderança',d5:'Formação',d8:'Setor',d9:'Idiomas',d10:'Localidade',gate_cargo:'Compatibilidade da função',gate_conhecimentos:'Conhecimentos obrigatórios',salario:'Faixa salarial',eliminado:'Critério não atendido',revisao:'Revisão manual'}
const labels = {query:'Busca', group:'Classificação', city:'Cidade', min:'Nota mínima'}
const initial = {query:'',group:'',city:'',min:''}
const HOLD = 1200

function ConfirmMove({summary, confirm, disabled}: {summary:string; confirm:()=>void; disabled:boolean}) {
  const [phase,setPhase] = useState<'idle'|'press'|'ready'>('idle')
  const press = useRef<{pointer:number; started:number; timeout:number}|null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  function cancel(){
    if(press.current) window.clearTimeout(press.current.timeout)
    press.current = null
    setPhase('idle')
  }
  useEffect(()=>{
    const escape = (event:KeyboardEvent)=>{if(event.key==='Escape') cancel()}
    window.addEventListener('blur',cancel)
    window.addEventListener('keydown',escape)
    document.addEventListener('visibilitychange',cancel)
    return ()=>{
      if(press.current) window.clearTimeout(press.current.timeout)
      window.removeEventListener('blur',cancel)
      window.removeEventListener('keydown',escape)
      document.removeEventListener('visibilitychange',cancel)
    }
  },[])
  useEffect(()=>{if(disabled) cancel()},[disabled])
  function inside(e:React.PointerEvent<HTMLButtonElement>){
    const b=e.currentTarget.getBoundingClientRect()
    return e.clientX>=b.left && e.clientX<b.right && e.clientY>=b.top && e.clientY<b.bottom
  }
  return <>
    <button className={'rb-primary rb-hold '+phase} type="button" disabled={disabled}
      onContextMenu={e=>e.preventDefault()}
      onPointerDown={e=>{
        if(disabled || !e.isPrimary || e.button!==0 || press.current) return
        e.currentTarget.setPointerCapture(e.pointerId)
        press.current={pointer:e.pointerId,started:performance.now(),timeout:window.setTimeout(()=>setPhase('ready'),HOLD)}
        setPhase('press')
      }}
      onPointerMove={e=>{if(press.current?.pointer===e.pointerId && !inside(e)) cancel()}}
      onPointerLeave={cancel} onBlur={cancel} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onPointerUp={e=>{
        if(press.current?.pointer!==e.pointerId) return
        const ok=performance.now()-press.current.started>=HOLD && inside(e)
        cancel()
        if(ok && !disabled) confirm()
      }}
      onClick={e=>{if(e.detail===0 && !disabled) dialog.current?.showModal()}}>
      <span>{phase==='ready'?'Solte para mover':phase==='press'?'Continue segurando…':'Segure 1,2 s para mover'}</span>
    </button>
    <button type="button" disabled={disabled} onClick={()=>dialog.current?.showModal()}>Confirmar sem segurar</button>
    <dialog aria-labelledby="rb-confirm-title" ref={dialog}>
      <h2 id="rb-confirm-title">Mover na Gupy?</h2>
      <p>{summary}</p>
      <div className="rb-row">
        <button autoFocus onClick={()=>dialog.current?.close()}>Cancelar</button>
        <button disabled={disabled} className="rb-primary" onClick={()=>{dialog.current?.close();confirm()}}>Confirmar movimentação</button>
      </div>
    </dialog>
  </>
}

type Props = {
  candidates:Candidate[]; steps:{id:number;name:string}[]; selected:Record<string,boolean>
  setSelected: React.Dispatch<React.SetStateAction<Record<string,boolean>>>
  destination:string; onDestination:(v:string)=>void; loading:boolean; onConfirm:()=>void
  jobId:string; moved:string[]; log:string[]
}

export function Review({candidates,steps,selected,setSelected,destination,onDestination,loading,onConfirm,jobId,moved,log}:Props) {
  const [filters,setFilters]=useState(initial)
  const [limit,setLimit]=useState(40)
  const update=(patch:Partial<typeof initial>)=>{setFilters(f=>({...f,...patch}));setLimit(40)}
  const visible=candidates.filter(c=>
    (!filters.group || c.classificacao===filters.group) && (!filters.min || c.score_total>=Number(filters.min))
    && (!filters.city || clean(c.cidade).includes(clean(filters.city)))
    && (!filters.query || clean([c.nome,c.cargo_atual,c.empresa_atual,c.email].join(' ')).includes(clean(filters.query))))
  const active=(Object.keys(initial) as Array<keyof typeof initial>).filter(k=>filters[k])
  const ids=candidates.filter(c=>selected[c.applicationId]).map(c=>c.applicationId)
  const hidden=ids.length-visible.slice(0,limit).filter(c=>selected[c.applicationId]).length
  const target=steps.find(s=>String(s.id)===destination)
  const summary=ids.length+' candidatura(s) da vaga '+jobId+' → '+(target?.name || 'Escolha uma etapa')
  return <section className="rb-panel rb-review" aria-labelledby="rb-review-title">
    <div className="rb-row"><h2 id="rb-review-title">Revisão de perfis</h2><span role="status">{visible.length} de {candidates.length} perfis</span></div>
    <fieldset disabled={loading}>
      <div className="rb-fields">
        <label>Pesquisar<input type="search" placeholder="Nome, cargo, empresa ou e-mail" value={filters.query} onChange={e=>update({query:e.target.value})}/></label>
        <label>Classificação<select value={filters.group} onChange={e=>update({group:e.target.value})}>
          <option value="">Todas</option>{Object.entries(classes).map(([v,l])=><option key={v} value={v}>{l}</option>)}
        </select></label>
        <label>Cidade<input type="search" placeholder="Todas as cidades" value={filters.city} onChange={e=>update({city:e.target.value})}/></label>
        <label>Nota mínima<input type="number" min="0" max="100" placeholder="0 a 100" value={filters.min} onChange={e=>update({min:e.target.value===''?'':String(Math.min(100,Math.max(0,+e.target.value)))})}/></label>
      </div>
      {!!active.length && <div className="rb-row rb-chips">
        {active.map(k=><button key={k} onClick={()=>update({[k]:''})}>{labels[k]} • {k==='group'?classes[filters.group as keyof typeof classes]:filters[k]} ×</button>)}
        <button onClick={()=>update(initial)}>Limpar filtros</button>
      </div>}
      {!visible.length && <p>Nenhum perfil corresponde aos filtros. Limpe os filtros para voltar à lista.</p>}
      <div className="rb-list">
        {visible.slice(0,limit).map(c=>{
          const id=String(c.applicationId)
          const done=moved.includes(id)
          return <article key={id} className={selected[id]?'picked':''}>
            <label><input type="checkbox" disabled={done || !c.applicationId} checked={!!selected[id]} onChange={e=>{const checked=e.target.checked;setSelected(old=>({...old,[id]:checked}))}}/>
              <span>{c.nome || 'Candidatura '+id}<small>{[c.cargo_atual,c.empresa_atual,c.cidade].filter(Boolean).join(' · ') || 'Dados profissionais incompletos'}</small></span>
            </label>
            <div className="rb-score"><strong>{c.classificacao==='pendente'?'—':c.score_total}</strong> {classes[c.classificacao] || 'Revisar'}</div>
            <details><summary>Ver análise</summary>
              <p>{c.email || 'E-mail não informado'} · {done?'Movido':c.stepAtual}</p>
              {Object.entries(c.detalhes||{}).map(([key,value])=>value && <p key={key}><b>{reasonLabels[key] || key.replace(/_/g,' ')}</b> — {String(value)}</p>)}
            </details>
          </article>
        })}
        {limit<visible.length && <button onClick={()=>setLimit(n=>n+40)}>Mostrar mais perfis ({visible.length-limit})</button>}
      </div>
      <div className="rb-move">
        <div className="rb-row"><h3>{ids.length} selecionado(s)</h3>{!!ids.length && <button onClick={()=>setSelected({})}>Limpar seleção</button>}</div>
        {!!hidden && <p role="alert">{hidden} selecionado(s) fora da lista visível. Limpe os filtros e mostre mais perfis ou limpe a seleção para continuar.</p>}
        <div className="rb-row">
          <label>Etapa de destino<select value={destination} onChange={e=>onDestination(e.target.value)}>
            <option value="">Escolha uma etapa</option>{steps.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
          </select></label>
          <ConfirmMove key={JSON.stringify([ids,destination,hidden])} summary={summary} confirm={onConfirm}
            disabled={loading||!ids.length||!target||!!hidden}/>
        </div>
        <p>{summary}. A confirmação altera a Gupy imediatamente.</p>
      </div>
    </fieldset>
    <div role="status">{log.map((l,i)=><p key={i}>{l}</p>)}</div>
  </section>
}
