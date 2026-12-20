const assert = require('node:assert/strict')
const {agentSearchKey, buyerSearchKey, filterOptions} = require('../../src/lib/transaction-search.ts')
const rows = [
  {id:'22dd0c9f-abc1', first_name:'Élodie', last_name:'D’Œuvre', email:'contact@example.invalid', label:'suivi par Eric'},
  {id:'12345678-def2', name:'Titus Tutit', email:null},
].map(b=>({...b,searchKey:buyerSearchKey(b)}))
for (const term of ['lodi', 'ÉLO', "d'oeu", 'tact@ex', 'DD0C', 'réf. 22dd', '  OEUV  elod ', 'EXAMPLE 0c9']) {
  assert.deepEqual(filterOptions(rows,term),[rows[0]])
}
assert.deepEqual(filterOptions(rows,'tut'),[rows[1]])
assert.deepEqual(filterOptions(rows,'Eric'),[])
assert.deepEqual(filterOptions(rows,'  '),rows)
console.log('Recherche acheteurs OK')

const agents = [
  {name:'Profil public', first_name:'Éric', last_name:'Pérniaux', email:'compte@example.invalid', contact_email:'pro@agence.invalid', agency:'Silex Immo'},
  {name:'Maria Santos', agency:null},
].map(a=>({...a,searchKey:agentSearchKey(a)}))
for (const term of ['pern', 'ÉRI', 'compte@', 'PRO@AG', 'ilex', 'immo eric', 'prof']) {
  assert.deepEqual(filterOptions(agents,term),[agents[0]])
}
assert.deepEqual(filterOptions(agents,'sant'),[agents[1]])
assert.deepEqual(filterOptions(agents,'inconnu'),[])
console.log('Recherche agents OK')
