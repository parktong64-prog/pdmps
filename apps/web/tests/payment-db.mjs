// Small Supabase test adapter backed by real PostgreSQL SQL in PGlite.
// External PG/notification calls remain mocked; this is not a multi-session test.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
export const db = new PGlite();
await db.exec(await readFile(new URL('./fixtures/payment-schema.sql', import.meta.url), 'utf8'));
await db.exec(await readFile(new URL('../../../supabase/migrations/20261228073434_protect_toss_confirmation.sql', import.meta.url), 'utf8'));
const ident = s => { if (!/^[a-z_]+$/.test(s)) throw Error('Bad test identifier'); return `"${s}"`; };
export async function scalar(sql, args = []) { return Object.values((await db.query(sql, args)).rows[0])[0]; }
export async function reset(fee = 50000) {
  await db.exec('truncate notifications, admin_alerts, payments, reservations, reservation_slots, consultations, patients, staff, procedures cascade');
  await db.query("insert into procedures(deposit_amount,is_active) values ($1,true)", [fee]);
  await db.exec("insert into staff(role,is_active) values ('doctor',true)");
}
class Query {
  constructor(table) { this.table=table; this.filters=[]; this.op='select'; }
  select() { return this; }
  eq(k,v) { this.filters.push([k,'=',v]); return this; }
  in(k,v) { this.filters.push([k,'in',v]); return this; }
  lt(k,v) { this.filters.push([k,'<',v]); return this; }
  limit(n) { this.max=n; return this; }
  maybeSingle() { this.singular=true; return this; }
  single() { this.singular=true; return this; }
  insert(v) { this.op='insert'; this.payload=v; return this; }
  upsert(v) { this.op='upsert'; this.payload=v; return this; }
  update(v) { this.op='update'; this.payload=v; return this; }
  delete() { this.op='delete'; return this; }
  async run() {
    const args=[]; const param=v=>{args.push(v); return `$${args.length}`;};
    let sql;
    if (this.op==='insert'||this.op==='upsert') {
      const keys=Object.keys(this.payload);
      sql=`insert into ${ident(this.table)} (${keys.map(ident)}) values (${keys.map(k=>param(this.payload[k]))})`;
      if(this.op==='upsert')sql+=` on conflict(phone) do update set ${keys.map(k=>`${ident(k)}=excluded.${ident(k)}`).join(',')}`;
    } else if (this.op==='update') {
      sql=`update ${ident(this.table)} set ${Object.entries(this.payload).map(([k,v])=>`${ident(k)}=${param(v)}`).join(',')}`;
    } else sql = this.op==='delete' ? `delete from ${ident(this.table)}` : `select * from ${ident(this.table)}`;
    if(this.filters.length)sql+=' where '+this.filters.map(([k,op,v])=>op==='in'?`${ident(k)} in (${v.map(param)})`:`${ident(k)} ${op} ${param(v)}`).join(' and ');
    if(this.op==='select'&&this.max)sql+=` limit ${Number(this.max)}`;
    if(this.op!=='select')sql+=' returning *';
    try {
      const {rows}=await db.query(sql,args);
      if(this.singular&&rows.length>1)throw Error('multiple rows');
      return {data:this.singular?(rows[0]??null):rows,error:null};
    } catch(error) { return {data:null,error:{code:error.code??'TEST',message:error.message}}; }
  }
  then(resolve,reject){ return this.run().then(resolve,reject); }
}
export const client={
  from:t=>new Query(t),
  async rpc(name, params={}) {
    try {
      const entries=Object.entries(params);
      const data=await scalar(`select public.${ident(name)}(${entries.map(([k],i)=>`${ident(k)} => $${i+1}`).join(',')})`, entries.map(([,v])=>v));
      return {data,error:null};
    } catch(error) { return {data:null,error:{code:error.code??'TEST',message:error.message}}; }
  }
};
