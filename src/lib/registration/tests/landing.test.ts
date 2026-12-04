// The public landing of Registration 2027 (src/app/registration/page.tsx) as static HTML: its three steps. At the
// organiser's request, step 3 is its title alone; the ways to pay are shown after login, in Fees & payments.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import RegistrationLanding from '@/app/registration/page';
import { render, textOf } from './page-fixtures';

/** The cards of the steps: each one's heading and, when it has one, its paragraph. */
function steps(html: string): Array<{ title: string; text: string | null }> {
  const grid = /<div class="grid sm:grid-cols-3 gap-4">([\s\S]*?)<\/div><div class="flex/.exec(html);
  assert.ok(grid, 'the grid of the three steps');
  return [...grid[1].matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>(?:<p[^>]*>([\s\S]*?)<\/p>)?/g)].map((m) => ({
    title: textOf(m[1]),
    text: m[2] === undefined ? null : textOf(m[2]),
  }));
}

describe('registration landing', () => {
  test('step 3 keeps its title and has no text under it; steps 1 and 2 keep theirs', () => {
    assert.deepEqual(steps(render(h(RegistrationLanding))), [
      { title: '1. Create your account', text: 'Fill in the form with your school or club details. MakeX Lebanon approves new accounts.' },
      { title: '2. Register your students', text: 'Add each student to a category that fits their age.' },
      { title: '3. Pay and send the receipt', text: null },
    ]);
  });

  test('the page no longer lists the ways to pay', () => {
    const text = textOf(render(h(RegistrationLanding)));
    for (const words of ['bank transfer', 'OMT', 'Whish', 'cash', 'photo of the receipt']) {
      assert.equal(text.includes(words), false, `"${words}" is not on the landing page`);
    }
    assert.match(text, /3\. Pay and send the receipt/);
  });
});
