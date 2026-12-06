import { readFile, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import ts from '/home/ubuntu/faraway3/node_modules/typescript/lib/typescript.js'
const { LlmClient, messageText } = await import(pathToFileURL('/home/ubuntu/skills/builtin-llm-models/lib/llm.mjs').href)
const root='/home/ubuntu/faraway3'
const en=JSON.parse(await readFile(`${root}/src/i18n/en.json`,'utf8'))
const src=await readFile('/tmp/faraway-showcase/faraway/src/game/story.ts','utf8')
const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
const mod={exports:{}}
new Function('exports','require','module',js)(mod.exports,()=>({}),mod)
const book=mod.exports.BOOKS.en
const narrative=[]
function walk(node,path=[]){
	 if(Array.isArray(node)){
	   if(node.length===2 && typeof node[0]==='string' && typeof node[1]==='string' && ['','fox','rose','sheep','tapir','shoebill','you'].includes(node[0])){
	     narrative.push({path,text:node[1]});return
	   }
	   node.forEach((v,i)=>walk(v,[...path,i]));
	 }
	 else if(node && typeof node==='object') Object.entries(node).forEach(([k,v])=>walk(v,[...path,k]));
}
walk(book)
const uiTasks=Object.entries(en).map(([key,text])=>({id:`ui:${key}`,text}))
const all=[...uiTasks,...narrative.map((x,i)=>({id:`story:${i}`,text:x.text,path:x.path}))]
const mode=process.argv[2]||'pilot'
const chunkSize=20
const chunks=mode==='pilot-story'?[all.filter(x=>x.id.startsWith('story:')).slice(0,20)]:mode==='pilot'?[all.slice(0,20)]:Array.from({length:Math.ceil(all.length/chunkSize)},(_,i)=>all.slice(i*chunkSize,(i+1)*chunkSize))
const llm=new LlmClient({timeoutMs:300000,maxRetries:3})
const collected=[]
for(let ci=0;ci<chunks.length;ci++){
 const batch=chunks[ci]
 const schema={type:'object',properties:{translations:{type:'array',items:{type:'string'},minItems:batch.length,maxItems:batch.length}},required:['translations'],additionalProperties:false}
 const resp=await llm.chat({model:'gpt-6-luna',reasoning:{effort:'low'},max_completion_tokens:1800,response_format:{type:'json_schema',json_schema:{name:'azerbaijani_translations',strict:true,schema}},messages:[
 {role:'system',content:'Translate game copy into natural, warm Azerbaijani (Azərbaycan dili). Preserve the quiet, poetic tone of an exploratory game. Keep proper nouns, speaker names as given only when they are part of content, and preserve every placeholder such as {name}, {n}, {total}, button/control labels, punctuation meaning, and each item as one translation. Use modern Azerbaijani Latin orthography. Return strings in exactly the input order.'},
 {role:'user',content:JSON.stringify(batch.map(x=>x.text))}
 ]})
 const output=JSON.parse(messageText(resp)).translations
 if(output.length!==batch.length||output.some(x=>typeof x!=='string'||!x.length)) throw new Error(`invalid batch ${ci}`)
 collected.push(...batch.map((item,i)=>({id:item.id,text:output[i],path:item.path,source:item.text})))
 console.error(`translated ${Math.min((ci+1)*chunkSize,all.length)}/${all.length}`)
}
await writeFile(`/tmp/faraway-${mode}-translations.json`,JSON.stringify({ui:Object.fromEntries(collected.filter(x=>x.id.startsWith('ui:')).map(x=>[x.id.slice(3),x.text])),stories:collected.filter(x=>x.id.startsWith('story:'))},null,2)+'\n')
console.log(`Saved ${collected.length} items to /tmp/faraway-${mode}-translations.json`)
