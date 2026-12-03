const fs = require('fs');
const vm = require('vm');

const source = fs.readFileSync('index.html', 'utf8');
const inlineScripts = [...source.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
  .map((script) => script[1])
  .filter((script) => script.trim());
for (const script of inlineScripts) {
  new vm.Script(script);
}

const match = source.match(/function buildTrendPoints\([\s\S]*?\n}\n\nfunction formatStoredTimestamp/);
if (!match) throw new Error('buildTrendPoints was not found in index.html');
const functionSource = match[0].replace(/\n\nfunction formatStoredTimestamp$/, '');
const context = {};
vm.createContext(context);
vm.runInContext(`${functionSource}; this.buildTrendPoints = buildTrendPoints;`, context);

const records = [
  { comparable_context: true, timestamp_ms: 1000, heart_rate: null },
  { comparable_context: true, timestamp_ms: 2000, heart_rate: 0 },
  { comparable_context: true, timestamp_ms: 3000, heart_rate: 75 },
  { comparable_context: false, timestamp_ms: 4000, heart_rate: 90 },
];
const selected = context.buildTrendPoints(records, 'heart_rate', true);
if (selected.length !== 2) throw new Error(`Expected two valid selected-context points, got ${selected.length}`);
if (selected[0].y !== 0 || selected[1].y !== 75) throw new Error('Valid zero and positive measurements were not preserved correctly');
if (selected[0].record !== records[1]) throw new Error('Chart points must retain their source recording for selection');
if (context.buildTrendPoints([], 'heart_rate', true).length !== 0) throw new Error('Empty chart data should return no points');
if (context.buildTrendPoints([{comparable_context:true,timestamp_ms:1,heart_rate:null}], 'heart_rate', true).length !== 0) {
  throw new Error('Missing measurements must not be plotted as zero');
}
console.log('trend chart data tests passed');
