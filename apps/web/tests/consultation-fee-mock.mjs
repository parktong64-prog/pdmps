// Actual app code + actual migration in disposable PGlite. PG and notifications
// are mocked. No live data, real charges, or multi-session lock testing.
import assert from 'node:assert/strict';
import {db,client,reset,scalar} from './payment-db.mjs';
import {readFile,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
const dir=await mkdtemp(join(tmpdir(),'pdmps-fees-'));
const base=new URL('../lib/',import.meta.url);
async function build(src,dst,transforms=[]){
 let s=await readFile(new URL(src,base),'utf8');
 s=stripTypeScriptTypes(s,{mode:'transform'});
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
 const stubs=`export const TIMES=["13:00"]; export const isClosedDay=()=>false; export const isSlotInPast=()=>false;
 export const alimtalkLabels=()=>({dateLabel:"mock",timeLabel:"mock"});
 export const sendReservationNotificationEmail=async()=>({ok:true});
 export const sendReservationConfirmedAlimtalk=async()=>({ok:true});
 export const sendAdminReservationAlert=async()=>({ok:true});
 export const createAdminClient=()=>globalThis.__mockDB;`;
 await writeFile(join(dir,'stubs.mjs'),stubs);
 await build('payments/toss.ts','toss.mjs',[[/import "server-only";/g,''],[/"@\/lib\/(supabase\/admin|booking|notifications\/email|notifications\/alimtalk)"/g,'"./stubs.mjs"'],[/"@\/lib\/i18n\/patient"/g,'"./patient.mjs"']]);
 const {foreignDepositUsd,foreignDepositLabel,foreignText}=await import(pathToFileURL(join(dir,'patient.mjs')));
 const {createPendingReservation,confirmTossPayment,cancelPendingReservation,expireStaleHeldReservations}=await import(pathToFileURL(join(dir,'toss.mjs')));
 process.env.TOSS_SECRET_KEY='mock-only';
 globalThis.__mockDB=client;
 let pgCalls=0, lookupCalls=0, pgMode='ok', pgPaid=null;
 const input=(lang,amount,currency)=>({name:'Synthetic test',phone:'010-0000-0000',email:'test@example.invalid',date:'2099-01-01',time:'13:00',lang,displayedAmount:amount,displayedCurrency:currency});
 const rows=async table=>(await db.query(`select * from ${table}`)).rows;
 async function fresh(fee=50000){await reset(fee);pgCalls=0;lookupCalls=0;pgMode='ok';pgPaid=null;}
 const order=async(lang='ko',amount=50000,currency='KRW')=>{
   const result=await createPendingReservation(input(lang,amount,currency));
   check(result.ok,'create order'); return result;
 };
 const approve=r=>confirmTossPayment({paymentKey:'synthetic-key',orderId:r.orderId,amount:r.amount});
 globalThis.fetch=async(url,options)=>{
   if(options.method==='POST') {
     assert.equal(url,'https://api.tosspayments.com/v1/payments/confirm'); pgCalls++;
     const p=JSON.parse(options.body);
     const reservation=(await rows('reservations'))[0];
     check(!!reservation.payment_confirmation_started_at&&reservation.payment_deadline===null,'durable claim before PG');
     check((await expireStaleHeldReservations()).expired===0,'expiry during approval preserves order');
     check(!(await cancelPendingReservation(p.orderId)).ok,'explicit cleanup cannot remove approving order');
     check(options.headers['Idempotency-Key']===`pdmps-confirm-${p.orderId}`,'stable PG idempotency key');
     pgPaid={...p,totalAmount:p.amount,currency:reservation.lang==='ko'?'KRW':'USD',status:'DONE'};
     if(pgMode==='unknown') {pgPaid=null;throw Error('synthetic timeout');}
     if(pgMode==='timeout-paid')throw Error('synthetic lost response');
     if(pgMode==='mismatch')return {ok:true,json:async()=>({...pgPaid,totalAmount:p.amount+1})};
     return {ok:true,json:async()=>pgPaid};
   }
   assert.match(url,/^https:\/\/api\.tosspayments\.com\/v1\/payments\/synthetic-key$/);
   lookupCalls++;
   return pgPaid?{ok:true,json:async()=>pgPaid}:{ok:false,json:async()=>({code:'UNAUTHORIZED_KEY'})};
 };
 for(const fee of [50000,70000,100000])for(const lang of ['ko','en','zh','ru']){
   await fresh(fee);const amount=lang==='ko'?fee:50;const currency=lang==='ko'?'KRW':'USD';
   if(lang!=='ko'){
     check(foreignDepositUsd(lang)===50,'foreign price');
     check(foreignDepositLabel(lang,{usdSuffix:true})==='$50 USD','foreign label');
     check(foreignText(lang).checkout.payButton(50).includes('50'),'pay button price');
   }
   const r=await order(lang,amount,currency);
   check((await rows('payments'))[0].amount===amount,'persisted quote');
   check(!(await confirmTossPayment({paymentKey:'synthetic-key',orderId:r.orderId,amount:amount+1})).ok&&pgCalls===0,'bad amount rejected before PG');
   await db.exec('update procedures set deposit_amount=90000');
   check((await approve(r)).ok&&pgCalls===1,'original quote approved');
   check((await rows('payments'))[0].status==='paid'&&(await rows('reservations'))[0].status==='confirmed'&&(await rows('reservation_slots'))[0].status==='booked','atomic paid/confirmed/booked');
   check((await approve(r)).ok&&pgCalls===1,'idempotent replay without approval');
   check(!(await confirmTossPayment({paymentKey:'another-key',orderId:r.orderId,amount})).ok,'different replay key rejected');
 }
 await fresh();check(!(await createPendingReservation(input('en',200,'USD'))).ok&&(await rows('reservations')).length===0,'stale displayed fee');
 await fresh();delete process.env.TOSS_SECRET_KEY;
 check(!(await createPendingReservation(input('ko',50000,'KRW'))).ok&&(await rows('reservations')).length===0,'missing secret creates no hold');process.env.TOSS_SECRET_KEY='mock-only';
 await fresh();const originalRpc=client.rpc;
 client.rpc=async()=>({data:null,error:{code:'PGRST202'}});
 check(!(await createPendingReservation(input('ko',50000,'KRW'))).ok&&(await rows('patients')).length===0&&(await rows('reservation_slots')).length===0,'missing migration creates no patient or hold');
 client.rpc=originalRpc;
 await fresh();let r=await order();
 await db.exec("update reservations set payment_deadline=now()-interval '4 minutes'");
 check((await expireStaleHeldReservations()).expired===0,'same five-minute grace in app');
 await db.exec("update reservations set payment_deadline=now()-interval '6 minutes'");
 check((await expireStaleHeldReservations()).expired===1,'stale unattempted order expires');
 check((await rows('payments')).length===0&&(await rows('reservations')).length===0&&(await rows('consultations')).length===0&&(await rows('reservation_slots'))[0].status==='open','complete cleanup');
 check(!(await approve(r)).ok&&pgCalls===0,'expired callback never charges or reports success');
 await fresh();r=await order();pgMode='unknown';
 check(!(await approve(r)).ok&&pgCalls===1&&lookupCalls===1,'unknown response is not success');
 check((await expireStaleHeldReservations()).expired===0&&(await rows('reservations')).length===1,'unknown response survives cleanup');
 check(!(await approve(r)).ok&&pgCalls===1&&lookupCalls===2,'unknown retry only reads PG');
 for(const sql of ["delete from payments", "delete from reservations", "update reservations set status='cancelled'", "update reservation_slots set status='open'", "update reservation_slots set status='blocked'", "update reservations set payment_confirmation_started_at=null"]){
   await assert.rejects(()=>db.exec(sql),/Payment reconciliation required/);count++;
 }
 await fresh();r=await order();pgMode='timeout-paid';
 check((await approve(r)).ok&&pgCalls===1&&lookupCalls===1,'lost approval response recovered by lookup');
 await fresh();r=await order();pgMode='mismatch';
 check(!(await approve(r)).ok&&(await rows('payments'))[0].status==='pending','mismatched PG evidence stays protected');
 await fresh();r=await order();
 await db.exec("create function test_fail_slot() returns trigger language plpgsql as $$ begin if new.status='booked' then raise exception 'Synthetic storage failure'; end if; return new; end; $$; create trigger test_fail_slot before update on reservation_slots for each row execute function test_fail_slot();");
 check(!(await approve(r)).ok,'local finalization failure is not success');
 check((await rows('payments'))[0].status==='pending'&&(await rows('reservations'))[0].status==='pending_payment'&&(await rows('reservation_slots'))[0].status==='held','all finalization writes rolled back');
 await db.exec('drop trigger test_fail_slot on reservation_slots; drop function test_fail_slot()');
 check((await approve(r)).ok&&pgCalls===1&&lookupCalls===1,'retry reconciles saved PG approval');
 await fresh();r=await order();await db.exec('delete from payments');
 check(!(await approve(r)).ok&&pgCalls===0,'missing legacy quote is not guessed');
 await fresh();r=await order();
 check((await cancelPendingReservation(r.orderId)).ok&&(await rows('reservation_slots'))[0].status==='open','unstarted construction failure rollback');
 const fn="public.begin_toss_confirmation(uuid,text,integer,text)";
 check(await scalar("select has_function_privilege('service_role',$1,'execute')",[fn]),'service RPC permission');
 for(const role of ['anon','authenticated'])check(!await scalar('select has_function_privilege($1,$2,\'execute\')',[role,fn]),'public cannot approve');
 console.log(`${count} assertions passed: app + PostgreSQL migration (PGlite); PG/messages mocked; no live data. Multi-session concurrency and deployed schema remain separate gates.`);
}finally{
 delete process.env.TOSS_SECRET_KEY;delete globalThis.__mockDB;await db.close();await rm(dir,{recursive:true,force:true});
}
