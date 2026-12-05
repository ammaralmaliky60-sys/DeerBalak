const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const elements = new Map();
const get = id => {
  if (!elements.has(id)) elements.set(id, { addEventListener() {}, value: '', setCustomValidity(v) { this.error = v; }, reportValidity() {}, setSelectionRange() {} });
  return elements.get(id);
};
const source = fs.readFileSync('app.js', 'utf8').replace(/    start\(\);\s*$/, '');
const context = vm.createContext({
  document: {
    getElementById: get,
    querySelectorAll: () => [],
    body: { setAttribute() {}, removeAttribute() {} }
  }, console, Intl
});
vm.runInContext(source, context);
assert.equal(vm.runInContext('parseMoney("١٢٬٥٠٠")', context), 12500);
assert.ok(Number.isNaN(vm.runInContext('parseMoney("2.5")', context)));
const input = get('budget-input');
input.value = '2.5';
context.testInput = input;
vm.runInContext('formatInput(testInput)', context);
assert.equal(input.value, '2.5');
assert.ok(input.error);
input.value = '12500';
vm.runInContext('formatInput(testInput)', context);
assert.equal(input.value, '12,500');
assert.equal(input.error, '');
assert.equal(vm.runInContext('validateBackup({budget: 0, items: [], history: Array.from({length: 1001}, () => ({budget: 100, spent: 0, closedAt: "2026-11-14", items: []}))}).history.length', context), 1001);
assert.equal(vm.runInContext('lineTotal(parseItem("حليب", "2,500", "0.5"))', context), 1250);
const formatBudgetPercent = vm.runInContext('formatBudgetPercent', context);
for (const [percent, label] of [
  [0, '0%'], [0.01, 'أقل من 1%'], [50, '50%'],
  [79.99, 'أقل من 80%'], [80, '80%'], [99.99, 'أقل من 100%'],
  [100, '100%'], [100.01, 'أكثر من 100%'], [110, '110%']
]) {
  assert.equal(formatBudgetPercent(percent), label);
}

const validateBackup = vm.runInContext('validateBackup', context);
const items = ['1', '2'].map(id => ({
  id, name: 'مادة ' + id, price: 1_000_000_000, quantityMilli: 1_000_000
}));
const round = { budget: 10_000, spent: 2_000_000_000_000, closedAt: '2026-11-21', items };
const backup = { budget: 0, items: [], history: [round] };
assert.equal(validateBackup(backup).history[0].spent, round.spent);
assert.throws(() => validateBackup({ ...backup, budget: round.spent }));
assert.throws(() => validateBackup({ budget: 100, items: [items[0], items[0]], history: [] }));
assert.equal(vm.runInContext('parseItem("حليب", "٢٥٠٠", "٠٫٥").quantityMilli', context), 500);
console.log('PASS: spending labels around budget thresholds and restoring rounds above the budget limit.');
const html = fs.readFileSync('index.html', 'utf8');
for (const match of source.matchAll(/byId\("([^"\n]+)"\)/g)) assert.ok(html.includes(`id="${match[1]}"`), `Missing element ${match[1]}`);
console.log('PASS: amounts, invalid input preservation, recovery after correction, 1001-round history, fractional quantities, DOM references.');

(async () => {
  vm.runInContext('database = {}; writeState = async update => ({ previous: state, next: update(state) }); render = () => {}; globalThis.warningCount = 0; warning = () => { globalThis.warningCount++; };', context);
  await vm.runInContext('commit(() => ({budget:10000,items:[{id:"a",price:25000,quantityMilli:1000}],history:[]}))', context);
  assert.equal(context.warningCount, 1, 'First purchase over budget warns');
  await vm.runInContext('commit(current => ({...current,items:[...current.items,{id:"b",price:1000,quantityMilli:1000}]}))', context);
  assert.equal(context.warningCount, 1, 'Purchases while over budget do not repeat the warning');
  await vm.runInContext('commit(current => ({...current,items:current.items.slice(0,1)}), {warn:false})', context);
  assert.equal(context.warningCount, 1, 'Deleting does not repeat the warning');
  await vm.runInContext('commit(current => ({...current,budget:30000}))', context);
  assert.equal(context.warningCount, 1, 'Within budget does not warn');
  console.log('PASS: warning on crossing the budget, deletion, and budget recovery.');
})().catch(error => { console.error(error); process.exitCode = 1; });
