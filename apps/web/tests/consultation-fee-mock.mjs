// Local model/integration test of actual patient.ts and toss.ts, with all external
// modules, DB and PG calls replaced by in-memory doubles. Node 24+ only.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
const dir=await mkdtemp(join(tmpdir(),'pdmps-fees-'));
const base=new URL('../lib/',import.meta.url);
async function build(src,dst,transforms=[]){
 let s=await readFile(new URL(src,base),'utf8');
 s=stripTypeScriptTypes(s);
 for(const [a,b] of transforms)s=s.replace(a,b);
 await writeFile(join(dir,dst),s);
}
let count=0;
const check=(x,msg)=>{assert.ok(x,msg); count++};
try{
 await writeFile(join(dir,'business.mjs'),'export const BUSINESS={policyDateEn:"Mock"};');
 await build('i18n/patient.zh.ts','patient.zh.mjs');
 await build('i18n/patient.ru.ts','patient.ru.mjs');
 await build('i18n/patient.ts','patient.mjs',[[/"@\/lib\/business"/g,'"./business.mjs"'],[/"\.\/patient.zh"/g,'"./patient.zh.mjs"'],[/"\.\/patient.ru"/g,'"./patient.ru.mjs"']]);
 const stubs=`export const registerPaymentCheck=async(...args)=>{globalThis.__checks.push(args)}; export const recordDecline=async()=>{}; export const TIMES=["13:00"]; export const isClosedDay=()=>false; export const isSlotInPast=()=>false;
 export const alimtalkLabels=()=>({dateLabel:"mock",timeLabel:"mock"});
 export const sendReservationNotificationEmail=async()=>({ok:true});
 export const sendReservationConfirmedAlimtalk=async()=>({ok:true});
 export const sendAdminReservationAlert=async()=>({ok:true});
 export const createAdminClient=()=>globalThis.__mockDB;`;
 await writeFile(join(dir,'stubs.mjs'),stubs);
 await build('payments/toss.ts','toss.mjs',[[/import "server-only";/g,''],[/"@\/lib\/(supabase\/admin|booking|notifications\/payment-failure|notifications\/email|notifications\/alimtalk)"/g,'"./stubs.mjs"'],[/"@\/lib\/i18n\/patient"/g,'"./patient.mjs"']]);
 const {foreignDepositUsd,foreignDepositLabel,foreignText}=await import(pathToFileURL(join(dir,'patient.mjs')));
 const {createPendingReservation,confirmTossPayment,cancelPendingReservation}=await import(pathToFileURL(join(dir,'toss.mjs')));
 process.env.TOSS_SECRET_KEY='mock-only';
 let tables,id,pgCalls;
 function reset(amount=50000){
  id=0;pgCalls=0;globalThis.__checks=[];
  tables={procedures:[{id:'proc',deposit_amount:amount,is_active:true}],staff:[{id:'doc',role:'doctor',is_active:true}],patients:[],consultations:[],reservation_slots:[],reservations:[],payments:[],notifications:[],admin_alerts:[]};
 }
 class Q {
  constructor(table){this.table=table;this.filters=[];this.op='select';this.returning=false;}
  eq(k,v){this.filters.push(x=>x[k]===v);return this}
  in(k,v){this.filters.push(x=>v.includes(x[k]));return this}
  lt(k,v){this.filters.push(x=>x[k]<v);return this}
  limit(n){this.lim=n;return this}
  select(){this.returning=true;return this}
  insert(v){this.op='insert';this.payload=v;return this}
  upsert(v){this.op='insert';this.payload=v;return this}
  update(v){this.op='update';this.payload=v;return this}
  delete(){this.op='delete';return this}
  single(){this.singular=true;return this}
  maybeSingle(){this.singular=true;return this}
  run(){
   let rows=tables[this.table].filter(x=>this.filters.every(f=>f(x)));
   if(this.lim)rows=rows.slice(0,this.lim);
   if(this.op==='insert'){rows=[{id:'id'+(++id),...this.payload}];tables[this.table].push(...rows);}
   if(this.op==='update')rows.forEach(x=>Object.assign(x,this.payload));
   if(this.op==='delete'){
    if(this.table==='reservations'&&rows.some(x=>tables.payments.some(p=>p.reservation_id===x.id)))return {data:null,error:{message:'FK prevents deletion'}};
    tables[this.table]=tables[this.table].filter(x=>!rows.includes(x));
   }
   const result=rows.map(x=>({...x}));
   if(this.singular&&result.length>1)return {data:null,error:{message:'multiple rows'}};
   return {data:this.singular?(result[0]??null):result,error:null};
  }
  then(resolve,reject){return Promise.resolve(this.run()).then(resolve,reject)}
 }
 globalThis.__mockDB={from:t=>new Q(t)};
 globalThis.fetch=async(url,opts)=>{
  assert.equal(url,'https://api.tosspayments.com/v1/payments/confirm');pgCalls++;
  const p=JSON.parse(opts.body);
  const reservation=tables.reservations.find(r=>r.id===p.orderId);
  return {ok:true,json:async()=>({...p,totalAmount:p.amount,currency:reservation.lang==='ko'?'KRW':'USD',status:'DONE'})};
 };
 const input=(lang,amount,currency)=>({name:'Fake',phone:'010-0000-0000',email:'fake@example.invalid',date:'2099-01-01',time:'13:00',lang,displayedAmount:amount,displayedCurrency:currency});
 await writeFile(join(dir,'response.mjs'),'export const NextResponse = Response;');
 await build('ai-traffic/classify.ts','classify.mjs');
 await build('funnel/booking-source.ts','source.mjs',[['"@/lib/ai-traffic/classify"','"./classify.mjs"']]);
 await build('payments/domestic-cards.ts','domestic-cards.mjs');
 await build('../app/api/reservations/route.ts','route.mjs',[
  ['"@/lib/payments/domestic-cards"','"./domestic-cards.mjs"'],
  ['"@/lib/funnel/booking-source"','"./source.mjs"'],
  ['"next/server"','"./response.mjs"'],
  ['"@/lib/payments/toss"','"./toss.mjs"'],
  ['"@/lib/i18n/patient"','"./patient.mjs"'],
 ]);
 const {POST}=await import(pathToFileURL(join(dir,'route.mjs')));
 reset();
 const direct=(fields)=>POST(new Request('http://localhost/api/reservations',{
  method:'POST',body:JSON.stringify({...input('ko',50000,'KRW'),noticeConfirmed:true,directCard:'SHINHAN',paymentTermsAgreed:true,...fields}),
 }));
 for(const fields of [{noticeConfirmed:false},{paymentTermsAgreed:false},{paymentTermsAgreed:undefined},
  {paymentTermsAgreed:'true'},{directCard:undefined},{directCard:'UNKNOWN'},{directCard:'toString'},
  {directCard:['SHINHAN']},{lang:'ru'},{lang:'en'},{lang:'zh'}]){
  check((await direct(fields)).status===400 && id===0 && pgCalls===0,'invalid direct card requests never hold slots');
 }
 const cardOrder=await direct({});
 check(cardOrder.ok && tables.payments.length===1 && tables.payments[0].pg_provider==='toss','direct uses same Toss payment');
 check((await direct({directCard:'HANA'})).status===409 && tables.payments.length===1,'no second payment for held slot');
 for(const lang of ['ko','en','zh','ru']){
  reset();
  const data=lang==='ko'?input(lang,50000,'KRW'):input(lang,50,'USD');
  const submit=(noticeConfirmed,contactConsent)=>POST(new Request('http://localhost/api/reservations',{
   method:'POST',body:JSON.stringify({...data,noticeConfirmed,contactConsent,bookingSource:lang==='ko'?'youtube':'admin'}),
  }));
  for(const value of [undefined,false,null,'true',1]){
   const response=await submit(value);
   check(response.status===400 && !!(await response.json()).error,'explicit notice confirmation required');
   check(id===0 && pgCalls===0,'no slot, order, or payment before confirmation');
  }
  const response=await submit(true);
  check(response.ok && !!(await response.json()).orderId && tables.payments.length===1,'confirmed checkout creates one order');
  check(globalThis.__checks.length===(lang==='ko'?1:0),'no email check without consent');
  if(lang!=='ko'){
   reset();const consented=await submit(true,true);
   check(consented.ok&&globalThis.__checks.length===1&&globalThis.__checks[0][3]===data.email&&globalThis.__checks[0][6]===lang,'consented foreign checkout enqueues email in the booking language');
  }
  check(tables.reservations[0].booking_source===(lang==='ko'?'youtube':'unknown'),'save only validated channels');
 }
 for(const fee of [50000,70000,100000]){
  for(const lang of ['ko','en','zh','ru']){
   reset(fee);const amount=lang==='ko'?fee:50;const currency=lang==='ko'?'KRW':'USD';
   if(lang!=='ko'){
    check(foreignDepositUsd(lang)===50,'foreign price');check(foreignDepositLabel(lang,{usdSuffix:true})==='$50 USD','foreign label');
    check(foreignText(lang).checkout.payButton(50).includes('50'),'foreign pay button');
   }
   const result=await createPendingReservation(input(lang,amount,currency));
   check(result.ok&&result.amount===amount&&result.currency===currency,'request amount');
   check(result.orderName===(lang==='ko'?'안면거상술 방문 상담비':'Facelift In-Person Consultation Fee'),'consultation fee order name');
   check(tables.payments[0].type==='deposit','preserve payment type for existing records');
   check(tables.payments.length===1&&tables.payments[0].status==='pending'&&tables.payments[0].amount===amount,'saved quote');
   let wrong=await confirmTossPayment({paymentKey:'fake-pg',orderId:result.orderId,amount:amount+1});
   check(!wrong.ok&&pgCalls===0,'reject amount before PG');
   tables.procedures[0].deposit_amount=90000; // changed settings do not change quote
   let ok=await confirmTossPayment({paymentKey:'fake-pg',orderId:result.orderId,amount});
   check(ok.ok&&pgCalls===1&&tables.payments.length===1&&tables.payments[0].status==='paid','paid exactly once');
   ok=await confirmTossPayment({paymentKey:'fake-pg',orderId:result.orderId,amount});
   check(ok.ok&&pgCalls===1,'idempotent replay');
  }
 }
 reset();let stale=await createPendingReservation(input('en',200,'USD'));
 check(!stale.ok&&stale.status===409&&tables.reservations.length===0,'stale UI');
 reset(70000);stale=await createPendingReservation(input('ko',50000,'KRW'));
 check(!stale.ok&&stale.status===409&&tables.reservations.length===0,'admin changed fee');
 reset();const old={id:'legacy',status:'pending_payment',lang:'en',slot_id:'slot',consultation_id:'consult',patient_id:'patient'};
 tables.reservations.push(old);
 const wrong=await confirmTossPayment({paymentKey:'legacy-key',orderId:'legacy',amount:50});
 check(!wrong.ok&&pgCalls===0,'old USD 200 not treated as 50');
 const legacy=await confirmTossPayment({paymentKey:'legacy-key',orderId:'legacy',amount:200});
 check(legacy.ok&&tables.payments[0].amount===200,'old USD 200 approved at original value in mock');
 reset();const result=await createPendingReservation(input('zh',50,'USD'));
 check(result.ok,'new order for cancellation');await cancelPendingReservation(result.orderId);
 check(tables.payments.length===0&&tables.reservations.length===0&&tables.reservation_slots[0].status==='open','pending-only cleanup');
 console.log(count+' assertions passed; DB/PG/network calls mocked, no production data.');
}finally{delete process.env.TOSS_SECRET_KEY;delete globalThis.__mockDB;await rm(dir,{recursive:true,force:true});}
