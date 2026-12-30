import {vacancyText} from '../src/lib/vacancy-text.js'
const fields = ['description','responsibilities','prerequisites','relevantExperiences','additionalInformation']
const hasText = value => Array.isArray(value) ? value.some(hasText) :
  typeof value === 'string' && !!value.replace(/<[^>]*>|&nbsp;|&#160;|\s/gi,'')
const complete = job => ['responsibilities','prerequisites','additionalInformation'].every(k=>vacancyText(job[k]))

// Never replace an existing section with an empty field from a different API version.
export async function enrichJob(job, base, headers, initialUrl) {
  const result=await loadSections(job,base,headers,initialUrl)
  if(!result)return result
  const cleaned={...result}
  for(const key of fields) cleaned[key]=vacancyText(result[key])
  return cleaned
}

async function loadSections(job,base,headers,initialUrl) {
  if (!job || !/^\d+$/.test(String(job.id)) || complete(job)) return job
  const merged = {...job}
  const merge = (row, source) => {
    if (String(row?.id)!==String(job.id)) return
    for (const key of fields) {
      if (vacancyText(row[key]) && (!vacancyText(merged[key]) ||
          (typeof row[key]==='string' && typeof merged[key]==='string' && row[key].includes(merged[key])))) {
        merged[key]=row[key]
        merged.fonteDescricao=source
      }
    }
  }
  const queries = [`${base}/jobs?id=${job.id}&fields=all`,`${base}/jobs/${job.id}?fields=all`]
  if (job.code) queries.push(`${base}/jobs?code=${encodeURIComponent(job.code)}&fields=all`)
  queries.push('https://api.gupy.io/api/v2/jobs/'+job.id)
  for (const url of queries) {
    if(url===initialUrl)continue
    try {
      const response=await fetch(url,{headers,signal:AbortSignal.timeout(3000)})
      if(!response.ok)continue
      const result=await response.json()
      const rows=result?.results ?? result?.data?.results ?? result?.data ?? result
      for(const row of Array.isArray(rows)?rows:[rows]) merge(row,'Gupy API')
      if(complete(merged))return merged
    } catch { /* Keep sections already received. */ }
  }
  // A frozen or internal vacancy must not be reconstructed from a public posting.
  if(job.status==='published' && job.publicationType!=='internal' && (!hasText(merged.responsibilities)||!hasText(merged.prerequisites))) {
    try {
      const response=await fetch('https://minervafoods.gupy.io/jobs/'+job.id,{redirect:'error',signal:AbortSignal.timeout(2500)})
      if(response.ok){
        const html=await response.text()
        const data=html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i)
        if(data) {
          const page=JSON.parse(data[1])?.props?.pageProps
          merge(page?.job ?? page?.jobData,'Gupy pública')
        }
      }
    } catch { /* Display a partial-description notice in the UI. */ }
  }
  return merged
}
