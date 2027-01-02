// Run both checkout components with isolated hook state and a recording SDK. No live orders.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({ type, props });
const elements = (element) => Array.isArray(element) ? element.flatMap(elements)
  : element?.props ? [element, ...elements(element.props.children)] : [];
function mount(lang) {
  const calls = [], orders = [], state = [];
  let cursor;
  function useState(initial) {
    const index = cursor++;
    if (!(index in state)) state[index] = typeof initial === 'function' ? initial() : initial;
    return [state[index], value => { state[index] = value; }];
  }
  const modules = {
    react: { useState, useEffect() {}, useRef: current => useState({current})[0] },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'next/link': {}, './ForeignPaymentHelp': {}, '@/lib/checkout/draft': {},
    'next/navigation': { useSearchParams: () => new URLSearchParams('date=2099-01-01&time=13:00') },
    '@/lib/funnel/booking-source': { readBookingSource: () => 'unknown' },
    '@/lib/i18n/patient': {
      isForeign: l => l !== 'ko', foreignText: () => ({checkout:{payButton:()=> 'Pay'}, site:{}, schedule:{}}),
      foreignDepositLabel: () => '$50', foreignDepositUsd: () => 50, localePath: (l,path) => '/'+l+path,
    },
    '@tosspayments/payment-sdk': { loadTossPayments: async () => ({
      requestPayment: async (method, data) => calls.push({method,...data}),
    }) },
  };
  function compile(path) {
    const source = readFileSync(new URL('../'+path,import.meta.url),'utf8');
    const compiled = ts.transpileModule(source,{compilerOptions:{
      module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022,
    }}).outputText;
    const exports = {};
    runInNewContext(compiled, {
      exports, require: key => modules[key], process: {env:{NEXT_PUBLIC_TOSS_CLIENT_KEY:'mock'}},
      window: {location:{origin:'https://test.invalid'}},
      fetch: async (url,opts) => {
        const body = JSON.parse(opts.body);
        orders.push({url,...body});
        return {ok:true, json:async()=>({amount:body.displayedAmount,currency:body.displayedCurrency,orderId:'test-id'})};
      },
    });
    return exports;
  }
  modules['@/lib/payments/domestic-cards'] = compile('lib/payments/domestic-cards.ts');
  const panel = modules['./DirectCard'] = compile('app/consult/checkout/DirectCard.tsx');
  const checkout = compile('app/consult/checkout/CheckoutClient.tsx').default;
  function render() {
    cursor = 0;
    const form = checkout({lang,fee:50000}).props.children;
    const nodes = elements(form.type(form.props));
    const direct = nodes.find(n => n.type === panel.default);
    if (direct) nodes.push(...elements(direct.type(direct.props)));
    return nodes;
  }
  const find = (type) => render().filter(n=>n.type===type).map(n=>n.props);
  const change = (field,value) => field.onChange({target:{value,checked:value}});
  for (const field of find('input')) {
    change(field, field.type==='checkbox' ? true : field.type==='tel' ? '01000000000'
      : field.type==='email' ? 'test@example.invalid' : 'Test');
  }
  find('form')[0].onSubmit({preventDefault(){}});
  return {find, change, calls, orders, buttons:()=>find('button'), checks:()=>find('input').filter(f=>f.type==='checkbox')};
}

for (const card of ['KOOKMIN','NONGHYEOP','BC','SAMSUNG','SHINHAN','WOORI','HANA']) {
  const {find, change, calls, orders, buttons, checks} = mount('ko');
  assert.ok(buttons().slice(1).every(b=>b.disabled));
  change(checks()[0],true);
  buttons()[2].onClick();
  assert.equal(buttons()[2]['aria-expanded'],true);
  assert.ok(buttons()[3].disabled);
  change(find('select')[0],card);
  assert.ok(buttons()[3].disabled);
  change(checks()[1],true);
  assert.equal(checks().length,5);
  assert.ok(checks().every(f=>f.checked));
  assert.equal(find('a').filter(a=>a.href.startsWith('https://pages.tosspayments.com/terms/')).length,3);
  change(checks()[3],false);
  buttons()[3].onClick();
  assert.ok(buttons()[3].disabled && orders.length===0);
  change(checks()[3],true);
  const [,standard,,pay] = buttons();
  assert.equal(pay.disabled,false);
  pay.onClick();
  standard.onClick();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(orders.length,1);
  assert.equal(orders[0].paymentTermsAgreed,true);
  assert.equal(orders[0].directCard,card);
  assert.equal(calls.length,1);
  assert.equal(calls[0].method,'카드');
  assert.equal(calls[0].flowMode,'DIRECT');
  assert.equal(calls[0].cardCompany,card);
  assert.equal(calls[0].cardInstallmentPlan,0);
  assert.equal(calls[0].amount,50000);
  assert.equal(calls[0].successUrl,'https://test.invalid/consult/checkout/success');
  assert.equal(calls[0].failUrl,'https://test.invalid/consult/checkout/fail');
}
for (const lang of ['ko','en','zh','ru']) {
  const {find,change,checks,buttons,calls,orders}=mount(lang);
  change(checks()[0],true);
  if(lang!=='ko')assert.equal(find('select').length,0);
  await buttons()[1].onClick();
  assert.equal(orders[0].directCard,undefined);
  assert.equal(calls[0].flowMode,undefined);
  assert.equal(calls[0].method,lang==='ko'?'카드':'해외간편결제');
  if(lang!=='ko')assert.equal(calls[0].provider,'PAYPAL');
}
console.log('Direct checkout, consent, shared payment lock and original checkout paths passed.');
