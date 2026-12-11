// Custom accent colour: readable text, red refused, stored values checked.
import { test, assert } from './runner.js';
import '../accent-math.js';

const A = globalThis.EchoAccent;
const themes = [['light', false], ['dark', false], ['light', true], ['dark', true]];

test('accent: the logo orange fills with readable text, links get a readable shade', () => {
  for (const [theme, hc] of themes) {
    const r = A.compute({ a: '#F4771A' }, theme, hc);
    assert(r.fillOk, `${theme}${hc ? ' hc' : ''}: button text ${r.fillRatio}:1`);
    assert(r.vars['--primary-fill'] === '#F4771A', 'the fill is the exact colour');
    const key = `${theme}${hc ? '-hc' : ''}`;
    for (const s of A.SURFACES[key]) assert(A.contrast(r.vars['--primary'], s) >= 4.5, `${key}: link colour on ${s}`);
    assert(A.contrast(r.vars['--on-primary-container'], r.vars['--primary-container']) >= 4.5, `${key}: container text`);
  }
  assert(A.compute({ a: '#F4771A' }, 'light', false).textAdjusted, 'orange text on white is darkened');
});

test('accent: any colour gets readable link text in every theme', () => {
  for (const a of ['#FFFF00', '#00FFFF', '#7F7F7F', '#101010', '#F0F0F0', '#3DBE7E', '#5D4AB8']) {
    for (const [theme, hc] of themes) {
      const r = A.compute({ a }, theme, hc);
      const key = `${theme}${hc ? '-hc' : ''}`;
      for (const s of A.SURFACES[key]) assert(A.contrast(r.vars['--primary'], s) >= 4.5, `${a} ${key} on ${s}`);
      assert(A.contrast(r.vars['--on-primary'], r.vars['--primary']) >= 4.5, `${a} ${key}: text on the shade`);
    }
  }
});

test('accent: a gradient checks text on both ends and the middle, and warns when it cannot be read', () => {
  const ok = A.compute({ a: '#042B6E', b: '#5D4AB8', angle: 90 }, 'light', false);
  assert(ok.fillOk && ok.fillText === '#FFFFFF', `navy to purple: white text ${ok.fillRatio}:1`);
  assert(ok.vars['--primary-bg'] === 'linear-gradient(90deg, #042B6E, #5D4AB8)');
  assert(ok.vars['--header-bg'] === ok.vars['--primary-bg'], 'the header takes the gradient');
  const bad = A.compute({ a: '#000000', b: '#FFFFFF', angle: 0 }, 'light', false);
  assert(!bad.fillOk, 'black to white cannot carry one text colour');
});

test('accent: red is refused (kept for HELP and urgent), orange is not', () => {
  for (const red of ['#FF0000', '#C42B30', '#E5484D', '#B22423', '#FF3355']) {
    assert(A.compute({ a: red }, 'light', false).red, `${red} counts as red`);
  }
  assert(A.compute({ a: '#042B6E', b: '#E5484D' }, 'light', false).red, 'a red end in a gradient is refused');
  for (const ok of ['#F4771A', '#F7B81F', '#042B6E', '#FF69B4', '#3DBE7E']) {
    assert(!A.compute({ a: ok }, 'light', false).red, `${ok} is allowed`);
  }
  const root = { style: { props: {}, setProperty(k, v) { this.props[k] = v; }, removeProperty(k) { delete this.props[k]; } } };
  assert(!A.apply(root, '{"a":"#FF0000"}', 'light', false) && !Object.keys(root.style.props).length, 'a stored red is never applied');
});

test('accent: stored values are checked', () => {
  assert(A.parse('not json') === null);
  assert(A.parse('{"a":"red"}') === null);
  assert(A.parse('{"a":"#f4771a","b":"nope","angle":"400"}').b === null);
  const v = A.parse('{"a":"#f4771a","b":"#042b6e","angle":-45}');
  assert(v.a === '#F4771A' && v.b === '#042B6E' && v.angle === 315);
});
