// Run from the repository root with Node 24. No database or email credentials.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
function load(name) {
  const js = ts.transpileModule(fs.readFileSync('src/lib/' + name + '.ts','utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
  const exports = {}
  new Function('exports','require',js)(exports, k => {
    assert.equal(k,'./criteria-core')
    return core
  })
  return exports
}
const core = load('criteria-core')
const { matchRating } = load('match-stars')
for (const [ratio, stars] of [[0,0],[.5,1],[.59999,1],[.6,2],[.69999,2],[.7,3],
  [.79999,3],[.8,4],[.9,4],[.90001,5],[.99999,5],[1,5]]) {
  assert.deepEqual(matchRating(ratio), {stars, perfect:ratio === 1})
}
console.log('Match star thresholds and perfect matches OK')
const { computeScore, propertyArea, matchesCriteria } = core
const { filterProperties, EMPTY_FILTERS, visibleFilters } = load('property-search')
const hidden = visibleFilters({...EMPTY_FILTERS,type:'villa',district:'Faro',bedrooms:'3',
  minArea:'50',maxArea:'120',minPrice:'150000',maxPrice:'250000'},new Set(['type']))
assert.deepEqual(hidden,{...EMPTY_FILTERS,type:'villa'})
const flat = { price:300000,type:'apartment',bedrooms:0,area_bruta_privativa:87.5,area_utile:80,
  criteria:{lift:false,terrace:9.75,view:['mer','ville'],exposure:'Sud',access:'Métro proche'} }
const buyer = { property_type:'apartment',area_min:87.5,area_max:87.5 }
const homes = [flat, {...flat, bedrooms:null}, {...flat, bedrooms:2,bathrooms:2},
  {...flat, bedrooms:4,bathrooms:4}]
const searchHomes = filters => filterProperties(homes,{...EMPTY_FILTERS,...filters},{},[])
assert.deepEqual(searchHomes({bedrooms:'T0'}),[flat])
assert.deepEqual(searchHomes({bedrooms:'T2',bathrooms:'2'}),[homes[2]])
assert.deepEqual(searchHomes({bedrooms:'2'}),homes.slice(2))
assert.deepEqual(searchHomes({bathrooms:'3+'}),[homes[3]])
assert.deepEqual(searchHomes(visibleFilters({...EMPTY_FILTERS,bathrooms:'1'},new Set())),homes)
const defs = ['lift','terrace','view','exposure','access'].map((code,i) =>
  ({ code, kind:['boolean','decimal','multiple','single','text'][i],on_search:true,on_match:true,property_types:['apartment'] }))
const choices = {lift:false,terrace:{min:9.75,max:10},view:['mer'],exposure:'Sud',access:'métro'}
assert.equal(propertyArea(flat),87.5)
assert.equal(propertyArea({...flat,area_bruta_privativa:0}),80)
assert.equal(propertyArea({plot:350}),null)
assert.equal(computeScore(buyer,flat),100)
assert.equal(computeScore({...buyer,bedrooms_min:2},flat),85)
assert.equal(computeScore({...buyer,area_max:87.49},flat),90)
assert.equal(computeScore({...buyer,budget_max:280000},flat),85)
assert.equal(computeScore({...buyer,property_type:'land'},flat),0)
assert.equal(computeScore({area_min:1},{type:'land',plot:350}),90)
assert.equal(computeScore({...buyer,criteria:choices},flat,defs),100)
assert.equal(computeScore({...buyer,criteria:{lift:true}},flat,defs),0)
assert.equal(computeScore({...buyer,criteria:{lift:true}},flat,[{...defs[0],on_match:false}]),100)
assert.equal(matchesCriteria({...flat,criteria:{}},{lift:false},defs,'search'),false)
assert.equal(matchesCriteria(flat,{view:['mer','parc']},defs,'search'),false)
assert.equal(matchesCriteria(flat,{terrace:{min:10}},defs,'search'),false)
assert.equal(matchesCriteria({...flat,type:'land'},choices,defs,'search'),false)
const search = (filters,values={}) => filterProperties([flat,{...flat,is_offmarket:true},{type:'land',plot:350}],{...EMPTY_FILTERS,...filters},values,defs)
assert.deepEqual(search({minArea:'87.5',maxArea:'87.5'},choices),[flat])
assert.deepEqual(search({bedrooms:'1'}),[])
assert.deepEqual(search({type:'land',minArea:'20'}),[])
assert.deepEqual(search({type:'land',maxArea:'20'}),[{type:'land',plot:350}])
assert.deepEqual(search({}, {lift:true}),[])
assert.equal(search({type:'land,apartment'}).length,2)
console.log('Public filters and matching OK')

// Render the search and buyer forms with a synthetic catalogue.
const React = require('react')
const { renderToStaticMarkup } = require('react-dom/server')
const compiled = ts.transpileModule(fs.readFileSync('src/components/CriteriaFields.tsx','utf8'), {
  compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX }
}).outputText
const rows = {}
const rowCode = ts.transpileModule(fs.readFileSync('src/components/PriorityRow.tsx','utf8'), {
  compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX }
}).outputText
new Function('exports','require',rowCode)(rows, name => name.startsWith('@/') ? {} : require(name))
const fields = {}
new Function('exports','require',compiled)(fields, name => name === './PriorityRow' ? rows : name === '@/lib/property-criteria' ? {} : require(name))
const common = {category:'Pièces',property_types:[],on_buyer:true,on_search:true,on_property:true}
const catalogue = {criteria:[
  {...common,code:'hangar',label:'Hangar',kind:'boolean',options:[]},
  {...common,code:'views',label:'Vue',kind:'multiple',options:['Mer','Parc']},
]}
for (const value of [undefined,true]) {
  const html = renderToStaticMarkup(React.createElement(fields.default,{
    mode:'search',catalogue,values:{hangar:value,views:['Mer','Parc']},onChange:()=>{}
  }))
  assert.equal((html.match(/<select/g)||[]).length,1)
  assert.equal((html.match(/type="checkbox"/g)||[]).length,1)
  assert.equal(html.includes('checked=""'),value===true)
  assert.doesNotMatch(html,/>Oui<|>Non<|Pas important|Hors matching/)
  for (const item of ['Mer','Parc']) assert.ok(html.includes('aria-label="Retirer '+item+'"'))
}
const lifted = {...flat,criteria:{lift:true}}
const pool = [flat,lifted,{...flat,criteria:{}}]
assert.deepEqual(filterProperties(pool,EMPTY_FILTERS,{lift:true},defs),[lifted])
assert.deepEqual(filterProperties(pool,EMPTY_FILTERS,{},defs),pool)
for (const mode of ['property','buyer']) {
  const html = renderToStaticMarkup(React.createElement(fields.default,{
    mode,catalogue,values:{hangar:true},onChange:()=>{},
    priorities:mode==='buyer' ? {values:{hangar:2},set:()=>{}} : undefined
  }))
  assert.equal((html.match(/type="checkbox"/g)||[]).length,2)
  if(mode==='property') {
    assert.doesNotMatch(html,/Priorité|Obligatoire|<select|Non renseigné/)
    assert.match(html,/checked=""/)
  } else {
    assert.doesNotMatch(html,/>Oui<|>Non<|Pas important|Non renseigné/)
    assert.match(html,/checked=""/)
    assert.match(html,/selected="">2 · Important/)
  }
}
for (const hangar of [undefined,false,true]) {
  const values = hangar === undefined ? {} : {hangar}
  const html = renderToStaticMarkup(React.createElement(fields.default,{
    mode:'property',catalogue,values,onChange:()=>{}
  }))
  assert.equal(html.includes('checked=""'),hangar===true)
  assert.doesNotMatch(html,/<select/)
  const buyerHtml = renderToStaticMarkup(React.createElement(fields.default,{
    mode:'buyer',catalogue,values,onChange:()=>{},priorities:{values:{},set:()=>{}}
  }))
  assert.equal(buyerHtml.includes('checked=""'),hangar===true)
  assert.equal(buyerHtml.includes('selected="">1 · Obligatoire'),hangar===true)
  assert.doesNotMatch(buyerHtml,/>Oui<|>Non<|Pas important|Non renseigné/)
  const defs = [...catalogue.criteria,{...catalogue.criteria[0],code:'hidden',on_property:false},
    {...catalogue.criteria[0],code:'other',property_types:['land']}]
  assert.deepEqual(core.propertyCriteriaForSave(values,defs,'villa'),{hangar:hangar===true})
}
console.log('Search filters, property checkboxes and buyer priorities OK')

// Role columns put X first on the first click and retain alphabetical tie-breaking.
const { sortedPeople, nextOrder, roles } = require('../../src/lib/person-directory.ts')
const people = [
  { personne_id:'c',identity_name:'Zulu',email:null,agent:true,vendeur:true,acheteur:false },
  { personne_id:'b',identity_name:'Bernard',email:null,agent:false,vendeur:false,acheteur:true },
  { personne_id:'a',identity_name:'André',email:null,agent:true,vendeur:true,acheteur:true },
]
const initial = { column:'identity_name', descending:false }
const ids = order => sortedPeople(people,order).map(row=>row.personne_id).join('')
assert.equal(ids(initial),'abc')
assert.equal(ids(nextOrder(initial,'identity_name')),'cba')
for (const role of roles) {
  const first = nextOrder(initial,role)
  assert.equal(ids(first),role==='acheteur'?'abc':'acb')
  assert.equal(ids(nextOrder(first,role)),role==='acheteur'?'cab':'bac')
}
console.log('All four person directory sort orders OK')

{
const { matchesContacts, relationRows, fields } = require('../../src/lib/person-directory.ts')
assert(matchesContacts(people,'ANDRE'))
const groups = [
  { parent_name:'Réseau Nord', agency_name:'Paris', agent_id:'1', agent:people[0], collegues:[people[1]], acheteurs:[people[2]], vendeurs:[people[1],people[2],{ identity_name:'Victor' }] },
  { parent_name:'Groupe Sud', agency_name:'Lyon', agent_id:'2', agent:people[1], collegues:[people[0]], acheteurs:[{ identity_name:'Zoé',email:'z@example.invalid' }], vendeurs:[people[0]] }
]
assert.equal(relationRows(groups,'Z@EXAMPLE','agent',false).length,1)
assert.equal(relationRows(groups,'andre zulu','agent',false).length,1)
assert.equal(relationRows(groups,'absent','agent',false).length,0)
assert.equal(relationRows(groups,'reseau paris victor','parent',false).length,1)
assert.equal(relationRows(groups,'reseau lyon','agency',false).length,0)
for (const field of fields) {
  const first = reverse => relationRows(groups,'',field,reverse)[0][field][0].identity_name
  assert.notEqual(first(true),first(false))
  assert.equal(relationRows(groups,'',field,false).length,2)
}
const hierarchy = [
  [null, null, 'Adam'], [null, 'Zurich', 'Anne'], ['Silex', 'LLN', 'Alice'],
  ['Silex', 'BXL', 'Zoé'], ['Silex', 'BXL', 'Éric'], ['Atlas', 'Paris', 'Paul'],
  [null, 'Anvers', 'Jean'],
].map(([parent_name, agency_name, identity_name]) => ({
  parent_name, agency_name, agent_id: identity_name, agent: { identity_name, email: null },
}))
assert.deepEqual(relationRows(hierarchy, '', 'parent', false).map(r => r.key),
  ['Paul', 'Éric', 'Zoé', 'Alice', 'Jean', 'Anne', 'Adam'])
assert.deepEqual(relationRows(hierarchy, 'silex', 'parent', false).map(r => r.key),
  ['Éric', 'Zoé', 'Alice'])
const filtered = relationRows(groups,'victor','agent',false)
assert.equal(filtered.length,1)
assert.equal(filtered[0].key,'1')
assert.deepEqual(filtered[0].vendeurs.map(c=>c.identity_name),['André','Bernard','Victor'])
assert.deepEqual(relationRows([{agent_id:'3',agent:people[0]}],'','vendeurs',false)[0].vendeurs,[])
console.log('Agent relations: search, all six sorts, missing and multiple sellers OK')
}

{
  const {filterMatchBuyers} = require('../../src/lib/match-buyers.ts')
  const buyer = {agent_id:'me',name:'Élodie Martin',phone:'+32 123 456',email:'elodie@example.test'}
  const hidden = {agent_id:'other',name:'Secret',email:'private@example.test',phone:'444555'}
  const records = new Map([['a',buyer],['b',hidden]])
  const mine = {buyer_id:'a',buyer_agent_id:'me'}
  const partner = {buyer_id:'b',buyer_agent_id:'other',buyer:hidden,buyer_agent:{name:'André Immo'}}
  const find = query => filterMatchBuyers([mine,partner],records,'me',query)
  assert.deepEqual(find(''),[mine,partner])
  for (const q of ['martin elodie','123456','elodie@']) assert.deepEqual(find(q),[mine])
  assert.deepEqual(find('andre'),[partner])
  for (const q of ['secret','private@','444555']) assert.deepEqual(find(q),[])
  console.log('Buyer search and partner privacy OK')
}

{
  const {filterMatchProperties,matchResults} = require('../../src/lib/match-buyers.ts')
  const own = {status:'new',buyer_agent_id:'me',seller_agent_id:'me',property:{title:'Villa',location:'Bruxelles',ref:'REF-11'}}
  const other = {...own,seller_agent_id:'them',property:{title:'Maison rénovée',concelho:'Faro',ref:'REF-22'}}
  const incoming = {...own,buyer_agent_id:'them'}
  const seen = {...own,status:'seen'}
  const ignored = {...other,status:'dismissed'}
  const all = [own,other,incoming,seen,ignored]
  assert.deepEqual(filterMatchProperties([...all,{property:null}],'faro renovee'),[other,ignored])
  assert.deepEqual(filterMatchProperties(all,'ref-11'),[own,incoming,seen])
  assert.deepEqual(matchResults(all,'me','seen','all','mine').rows,[own,incoming])
  assert.deepEqual(matchResults(all,'me','all','all','partners').rows,[other])
  assert.deepEqual(matchResults(all,'me','new','mine','partners').rows,[other])
  assert.deepEqual(matchResults(all,'me','new','partners','mine').rows,[incoming])
  assert.equal(matchResults(all,'me','new','partners','all').propertyPartners,0)
  assert.deepEqual(matchResults(all,'me','seen','all','all').rows,[seen])
  console.log('Property search, combined ownership, counts and new status OK')
}
