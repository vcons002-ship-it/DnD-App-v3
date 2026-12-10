import { test, expect, request as pwRequest } from './helpers/test';
import { DM_SECRET, PORT } from './playwright.config';
import { WORKSHOP_MODELS } from '../shared/workshopModels';
import { io } from 'socket.io-client';
import type { StateSnapshot } from '../shared/types';

const BASE = `http://localhost:${PORT}`;

// Create a session via the REST API (deterministic code) so the browser tests
// don't have to scrape it out of the DOM.
async function makeSession(): Promise<string> {
  const api = await pwRequest.newContext();
  const res = await api.post(`${BASE}/api/sessions`, {
    headers: { 'x-dm-passphrase': DM_SECRET, 'content-type': 'application/json' },
    data: { name: 'E2E' },
  });
  expect(res.ok()).toBeTruthy();
  const { code } = await res.json();
  await api.dispose();
  return code as string;
}

// End-to-end over the real socket/auth path (which has no unit tests): a player
// and the DM connect as two independent clients and the join → snapshot → claim
// round-trip works across both.
test('player joins by code and the DM opens the same session — two live clients', async ({
  browser,
}) => {
  const code = await makeSession();

  // ---- Player: join by code (no secret), see the seeded roster, claim one ----
  const playerCtx = await browser.newContext();
  const player = await playerCtx.newPage();
  await player.goto(`/join?code=${code}`, { waitUntil: 'networkidle' });
  await player.click('button:has-text("Join")');
  // The join delivered a snapshot → the seeded example characters are visible.
  await expect(player.getByText('Druk', { exact: false }).first()).toBeVisible({
    timeout: 20_000,
  });
  // Claim a character (server-authoritative claim → new snapshot, no crash).
  await player.getByText('Druk', { exact: false }).first().click();
  await expect(player.locator('body')).toBeVisible();

  // ---- DM: log in with the secret and open the SAME session ----
  const dmCtx = await browser.newContext();
  const dm = await dmCtx.newPage();
  await dm.goto(`/dm?code=${code}`, { waitUntil: 'networkidle' });
  await dm.fill('input[type=password]', DM_SECRET);
  await dm.click('button:has-text("Rejoin as DM")');
  await dm.getByRole('button', { name: 'Creatures', exact: true }).click({force:true}) /* pulsing while empty */;
  // DM console mounts (left panel is present) and the same roster is there —
  // proving the DM's snapshot built correctly with a player already connected.
  await expect(dm.getByText('Druk', { exact: false }).first()).toBeVisible({
    timeout: 20_000,
  });

  await playerCtx.close();
  await dmCtx.close();
});

// The roll-reveal animation must fire for EVERY roll, not just combat. Drive a
// plain `/roll` from chat (needs no character/target) and assert the staged
// overlay renders end-to-end — join → snapshot → the fresh roll animates.
test('a plain /roll animates the roll-reveal overlay', async ({ browser }) => {
  const code = await makeSession();
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`/join?code=${code}`, { waitUntil: 'networkidle' });
  await page.click('button:has-text("Join")');
  // Wait for the first snapshot (seeded roster visible) so the roll cue is armed —
  // the first snapshot seeds the "seen" set; only a roll AFTER it animates.
  await expect(page.getByText('Druk', { exact: false }).first()).toBeVisible({
    timeout: 20_000,
  });

  // Type a dice command into the shared chat and send it.
  await page.locator('.player-chat header button').click();
  const chat = page.locator('input[placeholder^="Message"]').first();
  await chat.fill('/roll 2d6+3');
  await chat.press('Enter');

  // The staged overlay appears and is headlined with the rolled expression —
  // proving the generic 'dice' reveal path renders (not just combat attacks).
  const overlay = page.locator('.roll-reveal');
  await expect(overlay).toBeVisible({ timeout: 15_000 });
  await expect(overlay).toContainText('2d6+3');

  await ctx.close();
});

// REST auth regression (audit H1/H2): DM-gated routes must reject a missing
// secret, and the DM's AI endpoints must authenticate WITH it. No browser needed.
test('DM-gated REST routes enforce the secret', async () => {
  const api = await pwRequest.newContext();

  // H2: cross-session library curation was unauthenticated (a stranger could wipe
  // the bestiary). DELETE + POST without the secret are now rejected.
  const del = await api.delete(`${BASE}/api/library/creatures/Goblin`);
  expect(del.status()).toBe(403);
  const post = await api.post(`${BASE}/api/library/creatures`, {
    headers: { 'content-type': 'application/json' },
    data: { name: 'Hax', maxHp: 1 },
  });
  expect(post.status()).toBe(403);
  const plans = await api.get(`${BASE}/api/sessions/unknown/battle-plans`);
  expect(plans.status()).toBe(403);

  // H1: the DM's AI creature lookup is DM-gated; the client used to send NO secret
  // so it always 403'd. With the secret it passes AUTH (the AI backend may be
  // absent → 404/503, but never the 403 that broke the button).
  const look = await api.post(`${BASE}/api/creatures/lookup`, {
    headers: { 'content-type': 'application/json', 'x-dm-passphrase': DM_SECRET },
    data: { name: 'zzznotarealcreature' },
  });
  expect(look.status()).not.toBe(403);

  await api.dispose();
});

// The standalone Monster Library window (audit: /dm/data has no e2e either, so
// this is the first coverage of a second-window route end to end).
test('the Monster Library window opens and lists the session\'s creatures', async ({ page }) => {
  const code = await makeSession();
  await page.goto(`/dm/library?code=${code}`, { waitUntil: 'networkidle' });
  // A second window never inherits the main screen's login — the secret is required.
  await page.fill('input[type=password]', DM_SECRET);
  await page.click('button:has-text("Connect")');

  // The view mounts with its three sources.
  await expect(page.getByText('Monster Library', { exact: false }).first()).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole('button', { name: /Saved library/ })).toBeVisible();

  // "Find new" searches the SRD without needing any session content.
  await page.getByRole('button', { name: /Find new/ }).click();
  await page.locator('input.library-search').fill('goblin');
  await expect(page.locator('.library-card').first()).toBeVisible({ timeout: 10_000 });
});

test('the DM can browse the bundled workshop collection and add a prop', async ({ page }) => {
  const code = await makeSession();
  await page.goto(`/dm/library?code=${code}`);
  await page.fill('input[type=password]', DM_SECRET);
  await page.getByRole('button', { name: 'Connect' }).click();

  const modelsByName = [
    'Plate Spear Soldier', 'Black Werewolf', 'Grick', 'Oak Gate Door', 'Autumn Oak Tree', 'Mossy Granite Rock', 'Ironbound Chest',
  ];
  await page.getByRole('button', { name: /Saved library/ }).click();
  const search = page.locator('input.library-search');
  for (const name of modelsByName) {
    await search.fill(name);
    const model = WORKSHOP_MODELS.find(model => model.id === name.toLowerCase().replaceAll(' ', '-'))!;
    const card = page.getByRole('button', { name: new RegExp(name) });
    await expect(card).toBeVisible();
    const portrait = card.locator('img');
    await expect(portrait).toHaveAttribute('src', model.portrait.url);
    await expect(portrait).toHaveJSProperty('naturalWidth', 512);
    if (name === 'Grick') {
      await card.click();
      const attacks = page.locator('.panel-section').filter({ has: page.getByRole('heading', { name: 'Grick', exact: true }) });
      await expect(attacks).toContainText('Tentacles');
      await expect(attacks).toContainText('2d6+2');
      await expect(attacks).toContainText('Beak');
      await expect(attacks).toContainText('1d6+2');
      const glb = await page.request.get(model.url);
      expect(glb.ok()).toBeTruthy();
      expect((await glb.body()).subarray(0, 4).toString()).toBe('glTF');
    }
  }

  await page.getByRole('button', { name: /Ironbound Chest/ }).click();
  await page.getByRole('button', { name: /Add to this session/ }).click();
  await expect(page.getByRole('button', { name: /Ironbound Chest.*Map object/i })).toBeVisible();
});

test('the DM can plan a battle on a phone, compare ally support, and reopen a saved battle', async ({ page }) => {
  const code = await makeSession();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/dm?code=${code}`);
  await page.fill('input[type=password]', DM_SECRET);
  await page.getByRole('button', { name: 'Rejoin as DM' }).click();
  const open = async () => {
    await page.getByRole('button', { name: 'Campaign menu' }).click();
    await page.getByRole('button', { name: 'Battle planner' }).click();
  };
  await open();

  const planner = page.getByRole('dialog', { name: 'Battle planner' });
  const estimate = planner.getByRole('region', { name: 'Difficulty estimate' });
  const score = estimate.locator('.battle-score');
  await planner.getByLabel('Battle name').fill('Bridge ambush');
  await planner.getByLabel('Search creatures').fill('Grick');
  await planner.getByRole('button', { name: 'Add Grick as enemy (Saved library)', exact: true }).click();
  await planner.getByLabel('Enemy 1 count').fill('2');
  await expect(score).toContainText('900');
  await expect(score.locator('div').filter({ hasText: 'Party alone' }).locator('strong')).toHaveText('Above High');
  const advice = planner.getByRole('region', { name: 'AI battle assist' });
  await advice.getByLabel('Adjust').selectOption('cr');
  await advice.getByRole('button', { name: 'Suggest changes' }).click();
  await expect(advice.getByRole('heading', { name: /Lower .* Grick from CR 2/ }).first()).toBeVisible();
  await expect(advice.getByText(/Per creature.*HP/).first()).toBeVisible();
  await expect(advice.getByRole('button', { name: 'Apply to draft' }).first()).toBeVisible();
  await advice.getByRole('button', { name: 'Apply to draft' }).first().click();
  await expect(planner.getByText(/Scaled from CR 2/).first()).toBeVisible();
  await expect(score.locator('div').filter({ hasText: 'Party alone' }).locator('strong')).not.toHaveText('Above High');
  // Build the original two-Grick encounter with support for the save/reload check.
  await planner.getByRole('button', { name: 'Remove enemy 1' }).click();
  while (await planner.getByRole('button', { name: 'Remove enemy 1' }).count()) {
    await planner.getByRole('button', { name: 'Remove enemy 1' }).click();
  }
  await planner.getByRole('button', { name: 'Add Grick as enemy (Saved library)', exact: true }).click();
  await planner.getByLabel('Enemy 1 count').fill('2');
  await planner.getByRole('button', { name: 'Add custom ally' }).click();
  await planner.getByLabel('Ally 1 name').fill('Guard captain');
  await planner.getByLabel('Ally 1 effective level').selectOption('5');
  await expect(score.locator('div').filter({ hasText: 'With allies' }).locator('strong')).toHaveText('Moderate');
  expect(await planner.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1)).toBe(true);
  await planner.getByLabel('DM notes').fill('The captain arrives from the north.');
  await planner.getByRole('button', { name: 'Save battle', exact: true }).click();
  await expect(planner.getByText('Battle saved.')).toBeVisible();
  await planner.getByRole('button', { name: 'Close', exact: true }).click();

  // Reopen on desktop to verify the same saved plan works in both layouts.
  await page.setViewportSize({ width: 1440, height: 900 });
  const campaign = page.getByLabel('Campaign menu', { exact: true });
  const plannerButton = page.getByRole('button', { name: 'Battle planner' });
  if (!await plannerButton.isVisible()) await campaign.click();
  await plannerButton.click();
  await planner.getByLabel('Saved battles').selectOption({ label: 'Bridge ambush' });
  await expect(planner.getByLabel('Enemy 1 count')).toHaveValue('2');
  await expect(planner.getByLabel('Ally 1 effective level')).toHaveValue('5');
  await expect(planner.getByLabel('DM notes')).toHaveValue('The captain arrives from the north.');
  const noOverflow = await planner.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth + 1);
  expect(noOverflow).toBe(true);
});

test('the DM can prepare a battle creature and place only the missing tokens', async ({ page, request }) => {
  const code = await makeSession();
  const headers = { 'x-dm-passphrase': DM_SECRET };
  const art = Buffer.from('<svg width="960" height="700" xmlns="http://www.w3.org/2000/svg"><rect width="960" height="700" fill="#544733"/></svg>');
  const { default: sharp } = await import('sharp');
  const response = await request.post(`/api/sessions/${code}/maps`, { headers,
    multipart: { name: 'Placement arena', image: { name: 'arena.png', mimeType: 'image/png', buffer: await sharp(art).png().toBuffer() } } });
  expect(response.ok()).toBeTruthy();
  const map = await response.json();
  const admin = io(BASE, { transports: ['websocket'] });
  const snapshot = async (): Promise<StateSnapshot> => (await admin.timeout(8000).emitWithAck('join', {
    sessionCode: code, role: 'dm', dmPassphrase: DM_SECRET,
  })).snapshot;
  try {
    await snapshot();
    admin.emit('map:setActive', { mapId: map.id });
    await snapshot();
    await page.addInitScript(() => localStorage.setItem('dnd-environment-quality', 'legacy'));
    await page.goto(`/dm?code=${code}`);
    await page.locator('input[type=password]').fill(DM_SECRET);
    await page.getByRole('button', { name: 'Rejoin as DM' }).click();
    await expect(page.getByText('Active: Placement arena')).toBeVisible();
    await page.getByLabel('Campaign menu', { exact: true }).click();
    await page.getByRole('button', { name: 'Battle planner', exact: true }).click();
    const planner = page.getByRole('dialog', { name: 'Battle planner' });
    await planner.getByLabel('Battle name').fill('Unsaved placement draft');
    await planner.getByLabel('Search creatures').fill('Grick');
    await planner.getByRole('button', { name: 'Add Grick as enemy (Saved library)' }).click();
    await planner.getByLabel('Enemy 1 count').fill('2');
    await planner.getByRole('button', { name: 'Add Grick to Creatures', exact: true }).click();
    await expect(planner.getByText('Grick added to Creatures.')).toBeVisible();
    const initial = await snapshot();
    expect(initial.tokens).toHaveLength(0);
    const grick = initial.monsterTemplates.find(template => template.name === 'Grick')!;
    expect(grick.modelType).toBe('grick');
    expect((await admin.timeout(8000).emitWithAck('token:spawn', { mapId: map.id, kind: 'monster', refId: grick.id, x: 250, y: 300, placementId: 'already-placed' })).ok).toBe(true);
    expect((await admin.timeout(8000).emitWithAck('token:spawn', { mapId: map.id, kind: 'monster', refId: grick.id, x: 250, y: 300, placementId: 'already-placed' })).ok).toBe(true);
    expect((await snapshot()).tokens).toHaveLength(1);
    await planner.getByRole('button', { name: 'Place Grick on map', exact: true }).click();
    await expect(planner).toBeHidden();
    const banner = page.locator('.place-banner');
    await expect(banner).toContainText('1 left');
    const stage = await page.locator('.stage-wrap').boundingBox();
    expect(stage).toBeTruthy();
    await page.mouse.click(stage!.x + stage!.width * .55, stage!.y + stage!.height * .55);
    await expect(banner).toContainText('Finished placing Grick');
    expect((await snapshot()).tokens).toHaveLength(2);
    await banner.getByRole('button', { name: 'Back to battle planner' }).click();
    await expect(planner.getByLabel('Battle name')).toHaveValue('Unsaved placement draft');
    await planner.getByRole('button', { name: 'Place Grick on map', exact: true }).click();
    await expect(planner.getByText('This map already has the planned number of Grick.')).toBeVisible();
    const advice = planner.getByRole('region', { name: 'AI battle assist' });
    await advice.getByLabel('Evaluate').selectOption('map');
    await advice.getByLabel('Adjust').selectOption('cr');
    const before = await snapshot();
    await advice.getByRole('button', { name: 'Auto-scale to target' }).click();
    const confirm = page.getByRole('dialog', { name: 'Apply CR to map?' });
    await expect(confirm).toContainText(/Grick.*Encounter XP goes from 900/);
    await confirm.getByRole('button', { name: 'Cancel', exact: true }).click();
    expect((await snapshot()).monsters.map(monster => monster.level)).toEqual(before.monsters.map(monster => monster.level));
    await expect(advice.getByRole('button', { name: 'Apply CR to map', exact: true }).first()).toBeVisible();
    await advice.getByRole('button', { name: 'Auto-scale to target' }).click();
    await confirm.getByRole('button', { name: 'Apply CR to map', exact: true }).click();
    await expect(advice.getByRole('status')).toContainText(/Updated .* on Placement arena to CR/);
    const after = await snapshot();
    expect(after.tokens.map(token => token.id)).toEqual(before.tokens.map(token => token.id));
    expect(after.monsters.some(monster => monster.level < 2)).toBe(true);
    expect(after.monsterTemplates.find(template => template.id === grick.id)?.level).toBe(2);
    await planner.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('dialog', { name: 'Discard unsaved changes?' }).getByRole('button', { name: 'Discard changes' }).click();
    await page.getByRole('button', { name: 'Creatures', exact: true }).click();
    await expect(page.getByRole('complementary', { name: 'Creatures' }).locator('.spawn-row').filter({ hasText: 'Grick' })).toBeVisible();
  } finally { admin.disconnect(); }
});

// The full library chain, across two windows in one browser: find an SRD
// creature → add it to the session → hand placement off to the map window.
// The hand-off is a BroadcastChannel, so both pages must share a context.
test('the Library window adds a creature and arms placement in the map window', async ({
  browser,
}) => {
  const code = await makeSession();
  // The placement banner only renders over a map, so give the session one.
  // A Slides URL needs no file upload.
  const api = await pwRequest.newContext();
  const mapRes = await api.post(`${BASE}/api/sessions/${code}/maps`, {
    headers: { 'x-dm-passphrase': DM_SECRET },
    multipart: { name: 'Arena', slidesUrl: 'https://docs.google.com/presentation/d/e2e/embed' },
  });
  expect(mapRes.ok()).toBeTruthy();
  await api.dispose();
  const ctx = await browser.newContext();

  // Map window (the one that owns the canvas and receives the hand-off).
  const dm = await ctx.newPage();
  await dm.goto(`/dm?code=${code}`, { waitUntil: 'networkidle' });
  await dm.fill('input[type=password]', DM_SECRET);
  await dm.click('button:has-text("Rejoin as DM")');
  // New maps stay in preparation until the DM activates them.
  await dm.getByRole('button', { name: 'Make active', exact: true }).click();
  await dm.getByRole('button', { name: 'Creatures', exact: true }).click({force:true}) /* pulsing while empty */;
  await expect(dm.getByText('Druk', { exact: false }).first()).toBeVisible({ timeout: 20_000 });

  // Library window.
  const lib = await ctx.newPage();
  await lib.goto(`/dm/library?code=${code}`, { waitUntil: 'networkidle' });
  await lib.fill('input[type=password]', DM_SECRET);
  await lib.click('button:has-text("Connect")');
  await expect(lib.getByRole('button', { name: /Find new/ })).toBeVisible({ timeout: 20_000 });

  // Find an SRD creature and add it to this session.
  await lib.getByRole('button', { name: /Find new/ }).click();
  await lib.locator('input.library-search').fill('goblin');
  await lib.locator('.library-card').first().click();
  await lib.getByRole('button', { name: /Add to this session/ }).click();

  // It lands in the session tab (the view switches there automatically).
  const card = lib.locator('.library-card').first();
  await expect(card).toBeVisible({ timeout: 10_000 });
  await card.click();

  // Hand placement to the map window; it arms the shared placement banner.
  await lib.getByRole('button', { name: /Place on map/ }).click();
  await expect(lib.getByText(/click your map window/i)).toBeVisible();
  await expect(dm.locator('.place-banner')).toBeVisible({ timeout: 10_000 });

  await ctx.close();
});

test('the DM console rejects a wrong secret', async ({ page }) => {
  const code = await makeSession();
  await page.goto(`/dm?code=${code}`, { waitUntil: 'networkidle' });
  await page.fill('input[type=password]', 'definitely-wrong');
  await page.click('button:has-text("Rejoin as DM")');
  await expect(page.getByText(/Incorrect DM secret/i)).toBeVisible({ timeout: 10_000 });
});

// Two-step damage is a session-wide combat rule, so the DM's switch has to
// survive the socket round-trip — not just flip a local checkbox. Toggle it off
// in Settings, reopen, and confirm the server sent the new state back.
test('the DM can switch off the two-step damage roll and it sticks', async ({ page }) => {
  const code = await makeSession();
  await page.goto(`/dm?code=${code}`, { waitUntil: 'networkidle' });
  await page.fill('input[type=password]', DM_SECRET);
  await page.click('button:has-text("Rejoin as DM")');
  await page.getByRole('button', { name: 'Creatures', exact: true }).click({force:true}) /* pulsing while empty */;
  await expect(page.getByText('Druk', { exact: false }).first()).toBeVisible({
    timeout: 20_000,
  });

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const box = page.locator('label:has-text("Damage is a separate roll") input[type=checkbox]');
  // Sessions start with the two-step roll on.
  await expect(box).toBeChecked({ timeout: 10_000 });
  await box.click();
  await expect(box).not.toBeChecked({ timeout: 10_000 });
  await page.getByRole('button', { name: '✕' }).first().click();

  // Reopen: the state came back from the server's snapshot, not local memory.
  await page.getByRole('button', { name: /Settings/ }).click();
  await expect(
    page.locator('label:has-text("Damage is a separate roll") input[type=checkbox]'),
  ).not.toBeChecked({ timeout: 10_000 });
});

// The adv/dis switch is armed mid-turn, right before a roll — so it lives in the
// map's dice corner, always legible, not only in a side panel. Assert it is
// visible over the map, arms, and names whose roll it applies to.
test('ADV/DIS is on the map itself and arms the next roll', async ({ page }) => {
  const code = await makeSession();
  // The dice corner lives inside the map stage, so the session needs a map.
  const api = await pwRequest.newContext();
  const mapRes = await api.post(`${BASE}/api/sessions/${code}/maps`, {
    headers: { 'x-dm-passphrase': DM_SECRET },
    multipart: { name: 'Arena', slidesUrl: 'https://docs.google.com/presentation/d/e2e/embed' },
  });
  expect(mapRes.ok()).toBeTruthy();
  await api.dispose();

  await page.goto(`/dm?code=${code}`, { waitUntil: 'networkidle' });
  await page.fill('input[type=password]', DM_SECRET);
  await page.click('button:has-text("Rejoin as DM")');
  await expect(page.getByRole('navigation', { name: 'DM tools' })).toBeVisible();
  // Exercise the map controls, not the empty preparation screen.
  await page.getByRole('button', { name: 'Make active', exact: true }).click();

  // Visible WITHOUT hovering the dice corner — that's the whole point.
  const advBtn = page.locator('.dice-adv-btn.up');
  await expect(advBtn).toBeVisible({ timeout: 10_000 });
  // Legible WITHOUT hover — `toBeVisible` ignores opacity, so assert it directly.
  await page.mouse.move(400, 200);
  await expect(advBtn).toHaveCSS('opacity', '1');
  await expect(page.locator('.dice-adv-armed')).toHaveCount(0);

  await advBtn.click();
  await expect(advBtn).toHaveClass(/on/);
  await expect(page.locator('.dice-adv-armed.adv')).toBeVisible();

  // Clicking again disarms; DIS is the mutually-exclusive other half.
  await advBtn.click();
  await expect(page.locator('.dice-adv-armed')).toHaveCount(0);
  await page.locator('.dice-adv-btn.down').click();
  await expect(page.locator('.dice-adv-armed.dis')).toBeVisible();
});
