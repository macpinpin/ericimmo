const assert = require('node:assert/strict')
const { balanceParts, commissionAmounts } = require('../../src/lib/commissions.ts')
const seller = { role:'seller_agent', agent_id:'a', percentage:'30' }
const buyer = { role:'buyer_agent', agent_id:'b', percentage:'20' }
const percentages = rows => rows.map(p => Number(p.percentage))

for (const rows of [[seller, {...buyer, agent_id:'a'}], [{...buyer, agent_id:'a'}, seller], [seller]]) {
  const merged = balanceParts(rows)
  assert.deepEqual(merged, [{...seller, percentage:'100'}])
  assert.deepEqual(commissionAmounts(100000, percentages(merged)), [100000])
}
const draft = balanceParts([{...buyer,percentage:'2'}, {...seller,percentage:'10'}])
assert.deepEqual(commissionAmounts(1000,percentages(draft)), [900,100])
assert.deepEqual(percentages(balanceParts([{...seller,percentage:'100'}, {...buyer,percentage:''}])), [50,50])
assert.deepEqual(percentages(balanceParts([seller, buyer, {...buyer, role:'consultant', agent_id:'c'}])), [30,20,20])
for (const index of [0,1]) {
  for (let points=0;points<=10000;points++) {
    const rows = [seller, buyer]
    rows[index] = {...rows[index],percentage:String(points/100)}
    const split = percentages(balanceParts(rows,index))
    assert.equal(split[index],points/100)
    assert.equal(split[1-index],(10000-points)/100)
    const cents = commissionAmounts(1367.59,split).map(n=>Math.round(n*100))
    assert.equal(cents[0]+cents[1],136759)
  }
}
console.log('Commissions OK: vendeur unique, brouillons, 50/50, tiers et 20 002 répartitions au centime.')

const { splitAmount } = require('../../src/lib/commissions.ts')
assert.deepEqual(splitAmount(10000, 1, 6666.67), { amounts:[3333.33,6666.67], percentages:[33.33,66.67] })
for(const value of [-1,0.001,100.01,NaN]) assert.equal(splitAmount(100,0,value),null)
assert.equal(splitAmount(0,0,0),null)
for (let cents=0;cents<=10000;cents++) {
  const split=splitAmount(100,0,cents/100)
  assert.deepEqual(split,splitAmount(100,1,(10000-cents)/100))
  assert.equal(split.amounts[0],cents/100)
  assert.equal(Math.round(split.percentages[0]*100)+Math.round(split.percentages[1]*100),10000)
}
assert.deepEqual(splitAmount(0.03,1,0.01),{amounts:[0.02,0.01],percentages:[66.67,33.33]})
console.log('Montants OK dans les deux sens')
