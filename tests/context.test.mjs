import {test} from 'node:test'
import assert from 'node:assert/strict'
import {calcularScore,sugerirRequisitos} from '../src/lib/engine.ts'
import {evidence} from '../src/lib/context.ts'

test('seções opcionais não criam eliminatórios e nova seção obrigatória reinicia a leitura',()=>{
  const html='Requisitos desejáveis: <ul><li>Excel</li><li>SAP</li></ul>'
  assert.deepEqual(sugerirRequisitos(html),[])
  assert.deepEqual(sugerirRequisitos(html+'<h3>Obrigatórios</h3><li>Python</li>'),['Python'])
  assert.deepEqual(sugerirRequisitos('SAP obrigatório e Excel desejável'),['SAP'])
})

test('negativas pospostas não contam como uso do sistema',()=>{
  assert.deepEqual(evidence('SAP: não tenho experiência'),[])
  assert.deepEqual(evidence('SAP não utilizo no trabalho'),[])
  assert.deepEqual(evidence('SAP não utilizo, mas trabalho com Excel'),['trabalho com excel'])
})

test('comunicação inclusiva e cidade/UF não são termos obrigatórios da função',()=>{
  for (const suffix of ['(PcD)','- Barretos/SP','- Todas as pessoas','(São Paulo - SP)','– Vaga exclusiva para pessoas com deficiência']) {
    const result=calcularScore({cargo_buscado:'Supervisor de Produção '+suffix,config:{},descritivo:'',sensibilidade:'normal',pesos:{d1:100,d2:0,d3:0,d4:0,d5:0,d8:0,d9:0,d10:0},limiar_aprovado:80,limiar_potencial:50},{cargo_atual:'Supervisor de Produção',dados_brutos:{}})
    assert.equal(result.classificacao,'aprovado',suffix)
  }
})
