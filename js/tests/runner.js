// Tiny in-browser test runner for tests.html. No framework, no build step.
const tests = [];

export function test(name, fn) { tests.push({ name, fn }); }
/** A test that is listed but not run (with the reason shown), e.g. while it is being fixed. */
export function skip(name, fn, reason) { tests.push({ name, fn, skip: reason || 'skipped' }); }

export function assert(cond, msg = 'assertion failed') { if (!cond) throw new Error(msg); }
export function near(a, b, eps = 1e-4, msg = '') {
  if (!(Math.abs(a - b) <= eps)) throw new Error(`${msg} expected ${b}, got ${a} (±${eps})`);
}
export function nearArray(a, b, eps = 1e-4, msg = '') {
  assert(a.length === b.length, `${msg} length ${a.length} ≠ ${b.length}`);
  for (let i = 0; i < a.length; i++) {
    if (!(Math.abs(a[i] - b[i]) <= eps)) throw new Error(`${msg} index ${i}: expected ${b[i]}, got ${a[i]}`);
  }
}
export async function throws(fn, match, msg = 'expected an error') {
  try { await fn(); } catch (e) {
    if (match && !String(e.message).match(match)) throw new Error(`${msg}: wrong error "${e.message}"`);
    return;
  }
  throw new Error(msg);
}

export async function run(root) {
  const list = document.createElement('ol');
  list.className = 'results';
  root.append(list);
  let pass = 0;
  let skipped = 0;
  for (const t of tests) {
    const li = document.createElement('li');
    if (t.skip) {
      li.className = 'skip';
      li.textContent = `– ${t.name} (skipped: ${t.skip})`;
      skipped++;
      list.append(li);
      continue;
    }
    try {
      await t.fn();
      li.className = 'pass';
      li.textContent = `✓ ${t.name}`;
      pass++;
    } catch (e) {
      li.className = 'fail';
      li.textContent = `✗ ${t.name}: ${e.message}`;
    }
    list.append(li);
  }
  const summary = document.createElement('p');
  const total = tests.length - skipped;
  summary.className = pass === total ? 'summary pass' : 'summary fail';
  summary.textContent = `${pass} of ${total} passed${skipped ? `, ${skipped} skipped` : ''}`;
  root.prepend(summary);
  document.title = `${pass === total ? 'PASS' : 'FAIL'} ${pass}/${total} · EchoSign tests`;
  window.__testResult = { pass, total, failed: total - pass, skipped };
  return window.__testResult;
}
