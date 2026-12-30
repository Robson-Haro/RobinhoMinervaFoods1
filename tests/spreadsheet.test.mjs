import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import {parseArquivo,mapearCandidato} from '../src/lib/parser.ts'
test('leitura sob demanda da planilha aceita valores numéricos',async()=>{
  const book=XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet([{nome:'Exemplo',pretensao:8000}]),'Teste')
  const result=await parseArquivo(new File([XLSX.write(book,{type:'buffer',bookType:'xlsx'})],'teste.xlsx'))
  const c=mapearCandidato(result.rows[0],{nome:'nome',salario:'pretensao'})
  assert.equal(c.nome,'Exemplo')
  assert.equal(c.salario_pret,'8000')
})
