// The pages of the simulator sign-up, step 1 (design 5.3, 5.4 and 5.6), as static HTML (react-dom/server), in the way of
// pages.test.ts. A file of its own, so that pages.test.ts keeps importing only what existed before and runs on old code.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { suspendConfirm } from '@/app/registration/admin/AccountsTab';
import AdminStudentsTab from '@/app/registration/admin/StudentsTab';
import StatusScreen from '@/app/registration/dashboard/StatusScreen';
import StudentsTab from '@/app/registration/dashboard/StudentsTab';
import SignupPage from '@/app/registration/signup/page';
import { simCodeList, simCodeMessage, WA } from '@/lib/registration/format';
import { categoryLabel, simFeeLastDay } from '@/lib/registration/logic';
import { SETTINGS, TODAY, account, adminOverview, categories, noop, render, resolved, schoolDashboard, student, textOf } from './page-fixtures';

const schoolProps = { reload: async () => null, notify: noop };
const adminProps = { reload: resolved, notify: noop };

describe('simulator sign-up, step 1 (design 5.3, 5.4 and 5.6)', () => {
  const kids = [
    student(1, 1, 'fire-fighter-8-9', { first_name: 'Kid', last_name: 'Zulu', sim_code: 'TESTAB23' }),
    student(2, 1, 'fire-cadet-4-5', { first_name: 'Kid', last_name: 'Yankee', date_of_birth: '2022-02-02', sim_code: 'TESTCD45' }),
    student(3, 1, 'fire-fighter-8-9', { first_name: 'Kid', last_name: 'Alpha', sim_code: 'TESTEF67' }),
  ];
  const USE = 'We record on which days each code is used, and in which simulator. No time, no score, no device.';
  const clubTab = (acc = account(1), students = kids, open = true) => render(h(StudentsTab, { ...schoolProps, startAdding: false,
    data: schoolDashboard({ students, open, account: acc }) }));

  test('club Students tab: the sentence, the registration sentence, and the use sentence only with the agreement', () => {
    const agreed = textOf(clubTab(account(1, { sim_consent_at: '2026-12-10T10:00:00.000Z' })));
    // Class code per club: a student added here is registered for the competition; the others use the class code.
    assert.ok(agreed.includes('Simulator codes. Each student you add here is registered for the MakeX 2027 competition in that category and '
      + 'gets a personal code for the simulators of www.makexlebanon.com. Give each student only their own code. '
      + 'A student types the code once on their device. For young children, type it for them once: it stays saved. On a shared tablet, '
      + 'press “Forget this code on this device” in the simulator at the end of the lesson.'), agreed);
    assert.ok(agreed.includes(USE));
    const notAgreed = textOf(clubTab(account(1, { sim_consent_at: null })));
    assert.ok(notAgreed.includes('Each student you add here is registered for the MakeX 2027 competition in that category'));
    assert.equal(notAgreed.includes(USE), false);
    // no student yet: the sentence, but no "Copy all codes"
    const empty = clubTab(account(1), []);
    assert.ok(textOf(empty).includes('Simulator codes. Each student you add here is registered'));
    assert.equal(empty.includes('Copy all codes'), false);
  });

  test('club Students tab: a Simulator code column (from xl) and the code under the name below xl, each with its Copy', () => {
    const html = clubTab();
    assert.match(html, /<th class="[^"]*hidden xl:table-cell">Simulator code<\/th>/);
    // the column may wrap its header and stays narrow: the table fitted the 1024 px frame of a laptop before it
    assert.equal(/<th class="[^"]*whitespace-nowrap[^"]*">Simulator code<\/th>/.test(html), false);
    assert.match(html, /<div class="mt-1 flex flex-wrap items-center gap-2 xl:hidden"><span class="font-mono[^"]*">FIRE-TEST-AB23<\/span>/);
    assert.match(html, /<td class="hidden [^"]*whitespace-nowrap xl:table-cell"><span class="flex flex-col[^"]*"><span class="font-mono[^"]*">FIRE-TEST-AB23<\/span>/);
    assert.equal(html.split('aria-label="Copy the simulator code of Kid Zulu"').length - 1, 2, 'one Copy under the name (below xl), one in the column (xl and up)');
    // closed registration: the codes and their Copy stay
    const closed = clubTab(account(1), kids, false);
    assert.ok(closed.includes('FIRE-TEST-CD45'));
    assert.equal(closed.split('aria-label="Copy the simulator code of Kid Yankee"').length - 1, 2);
  });

  test('Copy and Copy all codes: the texts, in the order of the tables, with the warning under the button', () => {
    assert.equal(simCodeMessage('TESTAB23'), 'Your MakeX simulator code: FIRE-TEST-AB23\nOpen www.makexlebanon.com/simulator, choose your '
      + 'simulator, and type the code when it asks for it. Keep it for yourself.');
    const html = clubTab();
    assert.ok(textOf(html).includes('Copy all codes Do not post the list in a class group: each student should see only their own code.'));
    // what the tab hands to "Copy all codes": the tables are Fire Cadet first, then Fire Fighter (Alpha before Zulu)
    const fighter = categories().find((c) => c.code === 'fire-fighter-8-9');
    const cadet = categories().find((c) => c.code === 'fire-cadet-4-5');
    assert.ok(fighter && cadet);
    const tables = [...html.matchAll(/<h2[^>]*>([^<]*)<\/h2>/g)].map((m) => m[1]);
    assert.deepEqual(tables, [categoryLabel(cadet), categoryLabel(fighter)]);
    const order = [...html.matchAll(/whitespace-nowrap xl:table-cell"><span class="flex flex-col[^"]*"><span class="font-mono[^"]*">([^<]*)</g)].map((m) => m[1]);
    assert.deepEqual(order, ['FIRE-TEST-CD45', 'FIRE-TEST-EF67', 'FIRE-TEST-AB23']);
    assert.equal(simCodeList('Test School 1', [
      { first_name: 'Kid', last_name: 'Yankee', category: categoryLabel(cadet), sim_code: 'TESTCD45' },
      { first_name: 'Kid', last_name: 'Alpha', category: categoryLabel(fighter), sim_code: 'TESTEF67' },
    ]), `MakeX simulator codes – Test School 1\nGive each student only their own line. Do not post this list in a group.\nKid Yankee – ${categoryLabel(cadet)} – FIRE-TEST-CD45\nKid Alpha – ${categoryLabel(fighter)} – FIRE-TEST-EF67`);
    assert.equal(/USD|\$/.test(textOf(html)), false, 'still no price on the Students tab');
  });

  test('waiting screen: the Simulators paragraph after the first, with the fee in the portal currency and the contact', () => {
    const html = render(h(StatusScreen, {
      data: schoolDashboard({ account: account(1, { status: 'pending' }) }), onReload: async () => false, onLogout: async () => true,
      loadError: null, logoutError: null,
    }));
    const text = textOf(html);
    const contact = SETTINGS.contact_details.trim();
    const end = contact === '' ? '.' : `: ${contact}`;
    assert.ok(text.includes('Simulators. After approval, your school or club gets a class code for its students, and each student you register '
      + `for the competition gets a personal code. The simulator fee is ${SETTINGS.currency} 20.00 per school or club in all cases, to pay `
      + 'within 7 days of approval. If you register students, it is deducted from your registration fees; if not, it is the price of '
      + `simulator access. Class soon? Send us a message with your school or club name and we approve you quickly${textOf(end)}`), text);
    assert.ok(text.indexOf('If this number is wrong') < text.indexOf('Simulators. After approval'));
    assert.ok(text.indexOf('Simulators. After approval') < text.indexOf('While you wait'));
    for (const status of ['rejected', 'suspended'] as const) {
      const other = textOf(render(h(StatusScreen, { data: schoolDashboard({ account: account(1, { status }) }), onReload: async () => false,
        onLogout: async () => true, loadError: null, logoutError: null })));
      assert.equal(other.includes('Simulators. After approval'), false, status);
    }
  });

  test('sign-up: the agreement covers the simulators and the record of their use', () => {
    const text = textOf(render(h(SignupPage)));
    assert.ok(text.includes('I confirm that the parents or guardians of the students I will register agreed to share their names, dates of '
      + 'birth and phone numbers with MakeX Lebanon for the MakeX 2027 competition and its simulators, and that MakeX Lebanon records on which '
      + 'days each student uses the simulators, and which ones. MakeX Lebanon keeps the registration data until 31 March 2028 and the simulator '
      + 'use for 90 days, and then deletes them.'), text);
  });

  test('organiser Students tab: a Simulator code column with Copy', () => {
    const html = render(h(AdminStudentsTab, { ...adminProps, data: adminOverview([account(1)], kids, []) }));
    assert.match(html, /<th class="[^"]*">Simulator code<\/th>/);
    for (const [code, name] of [['FIRE-TEST-AB23', 'Kid Zulu'], ['FIRE-TEST-CD45', 'Kid Yankee'], ['FIRE-TEST-EF67', 'Kid Alpha']]) {
      assert.ok(html.includes(`>${code}</span>`), code);
      assert.ok(html.includes(`aria-label="Copy the simulator code of ${name}"`), name);
    }
  });

  test('suspending a club pauses its students\' codes: the organiser\'s confirm, the WhatsApp text and the club\'s screen say so', () => {
    // Review P5: the class code is paused too; both texts say so, and keep the old words when there is no class code yet.
    assert.equal(suspendConfirm('Test School 1'), 'Suspend Test School 1? They will not be able to see or change their students or send '
      + "payment receipts until you reactivate the account. Their class code and their students' simulator codes stop too.");
    assert.ok(WA.suspended(account(1)).includes("Your class code and your students' simulator codes are paused until the account is active again."));
    assert.ok(suspendConfirm('Test School 1', false).endsWith("Their students' simulator codes stop too."));
    assert.ok(WA.suspended(account(1), false).includes("Your students' simulator codes are paused until the account is active again."));
    const text = textOf(render(h(StatusScreen, { data: schoolDashboard({ account: account(1, { status: 'suspended' }) }),
      onReload: async () => false, onLogout: async () => true, loadError: null, logoutError: null })));
    assert.ok(text.includes("is suspended. Your students' simulator codes are paused until it is active again. Please contact MakeX Lebanon"), text);
  });

  test('approval WhatsApp: the simulator sentence with the fee, the currency and the last day', () => {
    const msg = WA.approved(account(1, { sim_fee_stop_on: '2026-12-19' }), 'https://make-x2026.vercel.app',
      { open: true, reason: 'open', closing_date: null, today: TODAY }, 'USD', simFeeLastDay(account(1, { sim_fee_stop_on: '2026-12-19' })));
    assert.ok(msg.endsWith('register your students. Your school or club has a class code for the MakeX simulators, in the Students tab, and '
      + 'each student you add gets a personal code. The simulator fee is USD 20.00 for your school or club in all cases, to pay by Sunday '
      + '3 January 2027. If you register students, it is deducted from your registration fees; if not, it is the price of simulator access.'), msg);
  });
});
