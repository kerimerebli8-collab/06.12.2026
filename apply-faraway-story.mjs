import { readFile, writeFile } from 'node:fs/promises'
import ts from '/home/ubuntu/faraway3/node_modules/typescript/lib/typescript.js'
const sourcePath='/tmp/faraway-showcase/faraway/src/game/story.ts'
const destPath='/home/ubuntu/faraway3/src/game/faraway/story.ts'
const data=JSON.parse(await readFile('/tmp/faraway-full-translations.json','utf8'))
const src=await readFile(sourcePath,'utf8')
const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
const mod={exports:{}}
new Function('exports','require','module',js)(mod.exports,()=>({}),mod)
const book=structuredClone(mod.exports.BOOKS.en)
const rows=data.stories
if(!rows.length) throw new Error('No dialogue translations were saved')
for(const row of rows){
 const a=(row.source.match(/\{[^}]+\}/g)||[]).sort().join('|')
 const b=(row.text.match(/\{[^}]+\}/g)||[]).sort().join('|')
 if(a!==b) throw new Error(`Placeholder mismatch at ${row.id}: ${row.source} => ${row.text}`)
 let n=book
 for(const k of row.path.slice(0,-1)) n=n[k]
 n[row.path.at(-1)]=row.text
}
const azJson=JSON.stringify(book,null,2)
const dest=await readFile(destPath,'utf8')
const marker="export const BOOKS: Record<Locale, Book> = { 'zh-CN': zh, en, az: en }"
if(!dest.includes(marker)) throw new Error('Expected source insertion marker was not found')
const localized=dest.replace(marker,`const az: Book = ${azJson}\n\nexport const BOOKS: Record<Locale, Book> = { 'zh-CN': zh, en, az }`)
await writeFile(destPath,localized)
console.log(`Applied ${rows.length} translated dialogue items; placeholders validated.`)
