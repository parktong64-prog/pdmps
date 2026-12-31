// Exercise the real failure Server Component. Rendering any fail URL must be read-only.
import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const dir=await mkdtemp(join(tmpdir(),'pdmps-fail-render-'));
try {
  const source=await readFile(new URL('../app/consult/checkout/fail/FailContent.tsx',import.meta.url),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText
    .replaceAll('"react/jsx-runtime"','"./stubs.mjs"').replaceAll('"../ForeignPaymentHelp"','"./stubs.mjs"').replaceAll('"next/link"','"./stubs.mjs"')
    .replaceAll('"@/lib/i18n/patient"','"./stubs.mjs"').replaceAll('"@/lib/payments/toss"','"./stubs.mjs"');
  await writeFile(join(dir,'page.mjs'),compiled);
  await writeFile(join(dir,'stubs.mjs'),`
    export const Fragment="Fragment"; export const jsx=(type,props)=>({type,props}); export const jsxs=jsx;
    export default function Link(){};
    export const isForeign=lang=>lang!=='ko'; export const localePath=(_,p)=>p;
    export const FOREIGN_HELP_EMAIL='test@example.invalid';
    export const foreignText=()=>({fail:{}});
    export async function cancelPendingReservation(){throw Error('Failure-page render mutated a reservation');}
  `);
  const {default:Page}=await import(pathToFileURL(join(dir,'page.mjs')));
  for(const lang of ['ko','en','zh','ru'])for(const code of ['PAY_PROCESS_CANCELED','PAY_PROCESS_ABORTED','REJECT_CARD_COMPANY',undefined]) {
    assert.ok(await Page({lang,searchParams:Promise.resolve({code,orderId:'synthetic-existing-order'})}));
  }
  console.log('16 failure-page render cases passed; no reservation mutations.');
} finally {await rm(dir,{recursive:true,force:true});}
