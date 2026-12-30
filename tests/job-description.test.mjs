import {test} from 'node:test'
import assert from 'node:assert/strict'
import {enrichJob} from '../server/job-description.js'
import {jobDescription} from '../src/lib/job-description.ts'
const description='<p>A Minerva Foods é líder em exportação de carne bovina na América do Sul e atua também no segmento de industrializados, comercializando seus produtos para mais de 100 países. Além do Brasil, a Minerva Foods está presente no Paraguai. Com nossas 46 unidades industriais, oferecemos produtos saudáveis e nutritivos, que são comercializados para clientes do mundo todo por meio de nossos 23 centros de distribuição e 17 escritórios internacionais.</p>'
const job={id:13009417,status:'frozen',description}
test('vaga congelada com introdução longa recebe seções complementares do mesmo ID',async t=>{
  t.mock.method(globalThis,'fetch',async url=>{
    assert.match(url,/jobs\?id=13009417&fields=all/)
    return Response.json({results:[{id:999,prerequisites:'Vaga diferente'},{id:job.id,description:'',responsibilities:'<ul><li>Gerenciar o SESMT</li><li>Coordenar auditorias</li></ul>',prerequisites:'Engenharia de segurança',additionalInformation:'Vale-transporte'}]})
  })
  const result=await enrichJob({...job,relevantExperiences:'Indústria'},'https://example.invalid',{})
  assert.equal(result.description,'')
  const {available,missing,criteria}=jobDescription(result)
  assert.equal(available.length,4)
  assert.deepEqual(missing,[])
  for(const term of ['Gerenciar o SESMT','Coordenar auditorias','Engenharia de segurança','Indústria'])assert.ok(criteria.includes(term))
  assert.doesNotMatch(criteria,/Minerva|bovina|Vale-transporte|Vaga diferente|escritórios/)
})
test('texto misto mantém atividades e menções funcionais à Minerva',()=>{
  const result=jobDescription({description:description+'<p>Representar a Minerva Foods em auditorias.</p>'})
  assert.equal(result.criteria,'Representar a Minerva Foods em auditorias.')
})
test('somente apresentação não vira descrição profissional',async t=>{
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({results:[{id:999,description:'Outra vaga'}]}))
  const data=await enrichJob(job,'https://example.invalid',{})
  assert.equal(data.description,'')
  assert.equal(jobDescription(data).available.length,0)
  assert.equal(jobDescription(data).missing.length,2)
  assert.ok(mock.mock.calls.every(c=>!c.arguments[0].includes('minervafoods.gupy.io')))
})
test('bloco institucional com título e atribuições no mesmo campo',()=>{
 const {criteria}=jobDescription({description:'Sobre nós<br>Somos uma empresa global.<br>Responsabilidades e atribuições:<br>Gerenciar riscos.'})
 assert.equal(criteria,'Responsabilidades e atribuições:\nGerenciar riscos.')
})
