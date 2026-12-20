const assert = require('node:assert/strict')
const {buyerSearchKey, filterBuyers} = require('../../src/lib/buyer-search.ts')
const rows = [
  {id:'22dd0c9f-abc1', first_name:'Élodie', last_name:'D’Œuvre', email:'contact@example.invalid', label:'suivi par Eric'},
  {id:'12345678-def2', name:'Titus Tutit', email:null},
].map(b=>({...b,searchKey:buyerSearchKey(b)}))
for (const term of ['lodi', 'ÉLO', "d'oeu", 'tact@ex', 'DD0C', 'réf. 22dd', '  OEUV  elod ', 'EXAMPLE 0c9']) {
  assert.deepEqual(filterBuyers(rows,term),[rows[0]])
}
assert.deepEqual(filterBuyers(rows,'tut'),[rows[1]])
assert.deepEqual(filterBuyers(rows,'Eric'),[])
assert.deepEqual(filterBuyers(rows,'  '),rows)
console.log('Recherche acheteurs OK')
