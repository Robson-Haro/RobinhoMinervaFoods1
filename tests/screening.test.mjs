// Node 24: node --test tests/screening.test.mjs. Nenhuma chamada à Gupy real.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {scryptSync} from 'node:crypto'
import handler from '../api/gupy.js'
import {calcularScore, sugerirRequisitos} from '../src/lib/engine.ts'
import {mapearPerfilGupy} from '../src/lib/gupy-profile.ts'

function score(data,config={},role=''){
  return calcularScore({
    cargo_buscado:role,descritivo:'Gestão',sensibilidade:'normal',config,
    limiar_aprovado:80,limiar_potencial:50,
    pesos:{d1:45,d2:0,d3:10,d4:10,d5:10,d8:10,d9:10,d10:5}
  },{dados_brutos:{},...data})
}

for(const [skill,experiencias,expected] of [
  ['SAP','Sem experiência com SAP',false],['SAP','No experience with SAP',false],
  ['SAP','Não tenho domínio de SAP',false],['SAP','Nunca utilizei SAP',false],
  ['SAP','Atuei com SAP e não com Totvs',true],['SAP','Sem experiência com Oracle, mas implementei SAP',true],
  ['SAP','Implementação de SAP em 3 plantas',true],['SAP','SAPATO industrial',false],
  ['SAP HCM','Suporte de HCM na empresa',false],['C++','Desenvolvimento em C#',false],
  ['Excel','Excelência operacional',false],['S/4HANA','Migração de S4 HANA',true],
  ['Gestão de pessoas','Gestão comercial. Atendimento a pessoas jurídicas',false],
  ['Recrutamento e seleção','Implantei processos de R&S',true],['Power BI','Criei dashboards no PowerBI',true],
  ['folha de pagamento','Payroll administration',true],['EC','conhecimento de técnico em projetos',false],
  ['Desossa | Abate','Trabajé en deshuese',true],['Excel','Sin experiencia en Excel',false],
  ['Java','JavaScript',false],['Employee Central','SAP SuccessFactors EC',true]
]) test(skill+' em '+experiencias,()=>{
  const d=score({experiencias},{conhecimentos_obrigatorios:[skill]})
  assert.equal(!d.detalhes.eliminado,expected)
})

test('sugestões não tornam diferenciais obrigatórios',()=>{
  assert.deepEqual(sugerirRequisitos('SAP não é um requisito; Excel obrigatório, Power BI desejável'),['Excel'])
  assert.deepEqual(sugerirRequisitos('Python ou Java'),['Python | Java'])
})
test('nível e função não são intercambiáveis',()=>{
  for(const [role,cargo_atual,expected] of [
    ['Supervisor de Produção','Auxiliar de Produção',false],['Supervisor de Produção','Supervisora de Produção',true],
    ['Supervisor de Produção','Production Supervisor',true],['Analista de RH Sênior','Analista de RH Júnior',false]
  ]) assert.equal(!score({cargo_atual},{},role).detalhes.eliminado,expected)
})
test('perfis complementares e tempo sem duplicação',()=>{
  const data=mapearPerfilGupy({candidate:{address:{city:'São Paulo'}},candidateProfile:{
    experience:[{role:'Analista',startDate:'2020-01',endDate:'2021-12',responsibilities:'Python',description:'Power BI'}],
    experiences:[{role:'Analista',startDate:'2021-01',endDate:'2022-12'}],
    education:[{degree:'Superior',course:'Engenharia',status:'cursando'}],
    skills:[{name:'SQL'}]
  }})
  assert.equal(data.cidade,'São Paulo')
  const d=score(data,{d5_nivel_min:'superior',conhecimentos_obrigatorios:['Power BI','Python','SQL']},'Analista')
  assert.match(d.detalhes.gate_conhecimentos,/3\/3/)
  assert.match(d.detalhes.d3,/^3 ano/)
  assert.notEqual(d.score_d5,100)
  assert.equal(score(mapearPerfilGupy({candidateProfile:null})).classificacao,'pendente')
})
test('idiomas, liderança e localidade não herdam evidências de termos próximos',()=>{
  assert.equal(score({idiomas:'Inglês básico; espanhol fluente'},{d9_idioma1:'inglês'}).score_d9,33)
  assert.equal(score({idiomas:'English advanced; Spanish basic'},{d9_idioma1:'inglês'}).score_d9,100)
  assert.equal(score({cargo_atual:'Service Analyst',experiencias:'Atuei com um supervisor'},{d4_ativo:true}).score_d4,0)
  assert.equal(score({cidade:'Rio Branco'},{d10_cidades:['Rio']}).score_d10,0)
})
test('Gupy simulada: deduplicação, filtro por ID, paginação, revalidação, PATCH 204',async t=>{
  const cookie=await fixture(t)
  const original=process.env.GUPY_API_TOKEN
  process.env.GUPY_API_TOKEN='fixture'
  t.after(()=>{if(original===undefined)delete process.env.GUPY_API_TOKEN;else process.env.GUPY_API_TOKEN=original})
  const steps=[{id:1,name:'Cadastro'},{id:2,name:'Entrevista'},{id:3,name:'Reprovação'},{id:4,name:'Contratação'}]
  const apps=[{id:44,currentStepId:1,candidateId:101},{id:45,currentStepId:2,currentStepName:'Cadastro'},
    {id:44,currentStepId:1,candidateId:101},{id:47,currentStepId:1,status:'rejected'},{id:48,currentStepId:1,candidateId:102}]
  let writes=0
  t.mock.method(globalThis,'fetch',async(url,o={})=>{
    if(o.method==='PATCH'){writes++;return new Response(null,{status:204})}
    if(url.includes('/steps'))return Response.json({results:steps})
    if(url.includes('/applications?'))return Response.json({results:apps})
    if(url.includes('/candidates?'))return Response.json(url.includes('pageToken=second')?
      {results:[{id:102}]}:{results:[{id:101},{id:999}],nextPageToken:'second'})
    throw new Error('Requisição inesperada')
  })
  async function request(action,applicationId,stepId){
    const res={status(code){this.code=code;return this},json(body){this.body=body},setHeader(){}}
    await handler({headers:{cookie,'content-type':'application/json'},query:{action,jobId:'99'},method:action==='move'?'POST':'GET',body:{jobId:99,applicationId,stepId}},res)
    return res
  }
  const {body}=await request('applications')
  assert.deepEqual(body.results.map(x=>x.id),[44,48])
  assert.equal(body.enrichedProfiles,2)
  assert.equal(body.missingProfiles,0)
  for (const [id,dest] of [[44,1],[44,3],[44,4],[44,10],[45,2],[47,2]])assert.ok((await request('move',id,dest)).code>=400)
  assert.equal(writes,0)
  assert.equal((await request('move',44,2)).code,200)
  assert.equal(writes,1)
})
test('alimentos sem evidência de carne não satisfazem o eliminatório setorial',()=>{
  assert.match(score({experiencias:'Atuei em alimentos'},{d8_eliminatorio:true}).detalhes.eliminado,/indústria/)
  assert.equal(score({experiencias:'Atuei no frigorífico'},{d8_eliminatorio:true}).score_d8,100)
})
test('HTML de pré-requisitos respeita itens e negativos',()=>{
  assert.deepEqual(sugerirRequisitos('<li>Excel</li><li>Power BI desejável</li>'),['Excel'])
})

async function access(action,cookie='',password='demo'){
  const res={status(code){this.code=code;return this},json(body){this.body=body},setHeader(name,value){this[name]=value}}
  await handler({query:{action},method:['login','logout','move'].includes(action)?'POST':'GET',headers:{cookie,'content-type':'application/json'},body:{password}},res)
  return res
}
async function fixture(t){
  const previous=process.env.ROBINHO_PORTAL_AUTH
  const salt='c'.repeat(36)
  process.env.ROBINHO_PORTAL_AUTH=[salt,scryptSync('demo',salt,32).toString('hex'),'a'.repeat(64)].join('.')
  t.after(()=>{if(previous===undefined)delete process.env.ROBINHO_PORTAL_AUTH;else process.env.ROBINHO_PORTAL_AUTH=previous})
  const r=await access('login')
  assert.equal(r.code,200)
  assert.match(r['Set-Cookie'],/HttpOnly; Secure; SameSite=Strict/)
  return r['Set-Cookie'].split(';')[0]
}
test('leitura e movimento exigem sessão válida e não acionam a Gupy sem ela', async t=>{
  const cookie=await fixture(t)
  const network=t.mock.method(globalThis,'fetch',()=>{throw Error('unexpected')})
  assert.equal((await access('session',cookie)).code,200)
  assert.equal((await access('login','','senha errada')).code,401)
  for(const action of ['jobs','applications','steps','jobinfo','move']){
    assert.equal((await access(action)).code,401)
    assert.equal((await access(action,cookie+'a')).code,401)
  }
  assert.equal(network.mock.callCount(),0)
  assert.match((await access('logout',cookie))['Set-Cookie'],/Max-Age=0/)
})
