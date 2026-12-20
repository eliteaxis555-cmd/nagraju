// Zero-dependency fake-client tests for the Phase 6 Supabase admin store
// adapter (KNOW-01, KNOW-03, KNOW-04, OPS-01, OPS-02, T-6-07, T-6-08).
// Run with: node --test tests/phase6-admin-store.test.mjs
//
// Hand-written fake clients record every RPC and read query; no network,
// database, credentials or env-file reads are used. Fixtures are synthetic.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSupabaseAdminStore } from '../supabase/functions/_shared/admin-store-supabase.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');

const ACTOR_ID = '00000000-0000-4000-8000-000000000601';
const USER_ID = '00000000-0000-4000-8000-000000000611';
const ITEM_ID = '00000000-0000-4000-8000-000000000612';
const BRANCH_ID = '00000000-0000-4000-8000-000000000613';
const STAFF_ID = '00000000-0000-4000-8000-000000000614';
const NOW_MS = Date.UTC(2026, 11, 20, 10, 0, 0);
const SINCE_ISO = new Date(NOW_MS - 15 * 60 * 1000).toISOString();

const BRANCH_COLUMNS =
  'code,name,sells,phone_e164,address,landmark,hours,is_head_office,needs_confirmation,active,sort';
const CATALOG_COLUMNS =
  'category,brand,series,price,price_unit,price_approx,pack_sizes,recommended,on_request,notes,needs_confirmation,active';
const BUSINESS_HOURS_COLUMNS = 'day_of_week,open_time,close_time,closed';
const HOLIDAY_COLUMNS = 'day,name';
const DATASET_SETTINGS_COLUMNS =
  'catalog_version,published_catalog_version,languages,transfer_enabled,start_hook_mode,timezone';
const RELEASE_SETTINGS_COLUMNS =
  'sarvam_org_id,sarvam_workspace_id,deployment_id,deployment_status,deployment_app_version,deployment_synced_at,active_version_patch_verified,catalog_version,published_catalog_version,start_hook_mode,ticket_tool_mode';
const AGENT_VERSION_COLUMNS =
  'id,agent_id,app_version,catalog_version,hook_mode,note,changed_by,created_at';
const STAGING_TEST_COLUMNS = 'id,staging_tested_at,applied_agent_version';

function deepFreeze(value) {
  if (value === null || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) deepFreeze(value[key]);
  return Object.freeze(value);
}

function makeFakeRpcClient(responses = []) {
  const calls = [];
  let index = 0;
  return {
    calls,
    async rpc(name, params) {
      calls.push({ name, params });
      const entry = responses[index];
      index += 1;
      if (entry instanceof Error) throw entry;
      if (typeof entry === 'function') return entry(name, params);
      if (entry === undefined) return { data: null, error: null };
      return entry;
    },
  };
}

function resolveEntry(entry, fallback) {
  const value = typeof entry === 'function' ? entry() : entry;
  if (value instanceof Error) throw value;
  if (value === undefined) return fallback;
  return value;
}

function makeFakeReadClient(config = {}) {
  const calls = [];
  const tables = config.tables || {};

  function makeBuilder(table) {
    const tableConfig = tables[table] || {};
    const builder = {
      select(columns, options) {
        calls.push({ op: 'select', table, columns, options });
        return builder;
      },
      eq(column, value) {
        calls.push({ op: 'eq', table, column, value });
        return builder;
      },
      or(filter) {
        calls.push({ op: 'or', table, filter });
        return builder;
      },
      not(column, operator, value) {
        calls.push({ op: 'not', table, column, operator, value });
        return builder;
      },
      order(column, options) {
        calls.push({ op: 'order', table, column, options });
        return builder;
      },
      limit(count) {
        calls.push({ op: 'limit', table, count });
        return builder;
      },
      async maybeSingle() {
        calls.push({ op: 'maybeSingle', table });
        if (tableConfig.singleThrows) throw new Error('single query boom');
        return resolveEntry(tableConfig.single, { data: null, error: null });
      },
      then(onFulfilled, onRejected) {
        calls.push({ op: 'await', table });
        let entry;
        if (tableConfig.listThrows) {
          entry = new Error('list query boom');
        } else if (tableConfig.await !== undefined) {
          entry = tableConfig.await;
        } else if (tableConfig.list !== undefined) {
          entry = tableConfig.list;
        } else {
          entry = { data: [], error: null };
        }
        return Promise.resolve()
          .then(() => resolveEntry(entry, { data: [], error: null }))
          .then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  return {
    calls,
    from(table) {
      calls.push({ op: 'from', table });
      if (config.fromThrows) throw new Error('from boom');
      return makeBuilder(table);
    },
  };
}

const SUCCESS_DATA = { ok: true, changed: true, marker: 'rpc-json' };

test('1. createSupabaseAdminStore maps all thirteen RPCs with exact names, parameter keys and without mutating inputs', async () => {
  const item = deepFreeze({ category: 'wires', brand: 'Synthetic Brand' });
  const rows = deepFreeze([{ category: 'wires', brand: 'Synthetic Brand' }]);
  const branch = deepFreeze({ name: 'Synthetic Branch', active: true });
  const hours = deepFreeze([{ day_of_week: 1, closed: false, open_time: '09:00', close_time: '18:00' }]);
  const holidays = deepFreeze([{ day: '2026-01-01', name: 'Synthetic Holiday' }]);
  const staff = deepFreeze({
    name: 'Synthetic Staff',
    phone_e164: '+919000000601',
    days: [1, 2],
    from_time: '09:00',
    to_time: '18:00',
  });
  const settingsPatch = deepFreeze({ languages: ['Telugu'], mask_pii: true });
  const publishInput = deepFreeze({
    catalog_version: 4,
    knowledge_text: 'Synthetic knowledge text',
    preview: 'Synthetic preview',
    included: [{ kind: 'branch' }],
    excluded: [{ reason: 'needs_confirmation' }],
    warnings: ['HOURS_NOT_ENTERED'],
    note: 'Synthetic note',
  });
  const publishInputNoNote = deepFreeze({
    catalog_version: 4,
    knowledge_text: 'Synthetic knowledge text',
    preview: 'Synthetic preview',
    included: [],
    excluded: [],
    warnings: [],
  });
  const recordInput = deepFreeze({
    publication_id: 12,
    app_id: 'Synthetic App',
    agent_version: 4,
    apply_method: 'mcp',
    note: 'Synthetic note',
  });
  const recordInputNoNote = deepFreeze({
    publication_id: 12,
    app_id: 'Synthetic App',
    agent_version: 4,
    apply_method: 'paste',
  });
  const stagingInput = deepFreeze({ publication_id: 12, note: 'Synthetic note' });
  const stagingInputNoNote = deepFreeze({ publication_id: 12 });
  const step = deepFreeze({ step: 'sync', status: 'succeeded', deployment_id: 'synthetic-deployment' });
  const profilePatch = deepFreeze({ full_name: 'Synthetic User', role: 'manager', active: true });

  const cases = [
    {
      label: 'saveCatalogItem',
      run: (store) => store.saveCatalogItem(ACTOR_ID, ITEM_ID, item),
      name: 'save_catalog_item',
      params: { p_actor: ACTOR_ID, p_item_id: ITEM_ID, p_item: item },
    },
    {
      label: 'saveCatalogItem create null id',
      run: (store) => store.saveCatalogItem(ACTOR_ID, null, item),
      name: 'save_catalog_item',
      params: { p_actor: ACTOR_ID, p_item_id: null, p_item: item },
    },
    {
      label: 'importCatalogItems',
      run: (store) => store.importCatalogItems(ACTOR_ID, rows),
      name: 'import_catalog_items',
      params: { p_actor: ACTOR_ID, p_items: rows },
    },
    {
      label: 'saveBranch',
      run: (store) => store.saveBranch(ACTOR_ID, BRANCH_ID, branch),
      name: 'save_branch',
      params: { p_actor: ACTOR_ID, p_branch_id: BRANCH_ID, p_branch: branch },
    },
    {
      label: 'saveBranch create null id',
      run: (store) => store.saveBranch(ACTOR_ID, null, branch),
      name: 'save_branch',
      params: { p_actor: ACTOR_ID, p_branch_id: null, p_branch: branch },
    },
    {
      label: 'saveBusinessHours',
      run: (store) => store.saveBusinessHours(ACTOR_ID, hours),
      name: 'save_business_hours',
      params: { p_actor: ACTOR_ID, p_hours: hours },
    },
    {
      label: 'saveHolidays',
      run: (store) => store.saveHolidays(ACTOR_ID, holidays),
      name: 'save_holidays',
      params: { p_actor: ACTOR_ID, p_holidays: holidays },
    },
    {
      label: 'saveStaffMember',
      run: (store) => store.saveStaffMember(ACTOR_ID, STAFF_ID, staff),
      name: 'save_staff_member',
      params: { p_actor: ACTOR_ID, p_staff_id: STAFF_ID, p_member: staff },
    },
    {
      label: 'saveStaffMember create null id',
      run: (store) => store.saveStaffMember(ACTOR_ID, null, staff),
      name: 'save_staff_member',
      params: { p_actor: ACTOR_ID, p_staff_id: null, p_member: staff },
    },
    {
      label: 'updateSettings',
      run: (store) => store.updateSettings(ACTOR_ID, settingsPatch),
      name: 'update_settings',
      params: { p_actor: ACTOR_ID, p_patch: settingsPatch },
    },
    {
      label: 'updateAgentModes',
      run: (store) => store.updateAgentModes(ACTOR_ID, 'full', 'lite'),
      name: 'update_agent_modes',
      params: { p_actor: ACTOR_ID, p_start_hook_mode: 'full', p_ticket_tool_mode: 'lite' },
    },
    {
      label: 'publishKnowledgeBlock with note',
      run: (store) => store.publishKnowledgeBlock(ACTOR_ID, publishInput),
      name: 'publish_knowledge_block',
      params: {
        p_actor: ACTOR_ID,
        p_catalog_version: publishInput.catalog_version,
        p_knowledge_text: publishInput.knowledge_text,
        p_preview: publishInput.preview,
        p_included: publishInput.included,
        p_excluded: publishInput.excluded,
        p_warnings: publishInput.warnings,
        p_note: publishInput.note,
      },
    },
    {
      label: 'publishKnowledgeBlock without note defaults null',
      run: (store) => store.publishKnowledgeBlock(ACTOR_ID, publishInputNoNote),
      name: 'publish_knowledge_block',
      params: {
        p_actor: ACTOR_ID,
        p_catalog_version: publishInputNoNote.catalog_version,
        p_knowledge_text: publishInputNoNote.knowledge_text,
        p_preview: publishInputNoNote.preview,
        p_included: publishInputNoNote.included,
        p_excluded: publishInputNoNote.excluded,
        p_warnings: publishInputNoNote.warnings,
        p_note: null,
      },
    },
    {
      label: 'recordKnowledgeApplied with note',
      run: (store) => store.recordKnowledgeApplied(ACTOR_ID, recordInput),
      name: 'record_knowledge_applied',
      params: {
        p_actor: ACTOR_ID,
        p_publication_id: recordInput.publication_id,
        p_app_id: recordInput.app_id,
        p_agent_version: recordInput.agent_version,
        p_apply_method: recordInput.apply_method,
        p_note: recordInput.note,
      },
    },
    {
      label: 'recordKnowledgeApplied without note defaults null',
      run: (store) => store.recordKnowledgeApplied(ACTOR_ID, recordInputNoNote),
      name: 'record_knowledge_applied',
      params: {
        p_actor: ACTOR_ID,
        p_publication_id: recordInputNoNote.publication_id,
        p_app_id: recordInputNoNote.app_id,
        p_agent_version: recordInputNoNote.agent_version,
        p_apply_method: recordInputNoNote.apply_method,
        p_note: null,
      },
    },
    {
      label: 'markKnowledgeStagingTested with note',
      run: (store) => store.markKnowledgeStagingTested(ACTOR_ID, stagingInput),
      name: 'mark_knowledge_staging_tested',
      params: { p_actor: ACTOR_ID, p_publication_id: 12, p_note: 'Synthetic note' },
    },
    {
      label: 'markKnowledgeStagingTested without note defaults null',
      run: (store) => store.markKnowledgeStagingTested(ACTOR_ID, stagingInputNoNote),
      name: 'mark_knowledge_staging_tested',
      params: { p_actor: ACTOR_ID, p_publication_id: 12, p_note: null },
    },
    {
      label: 'applyDeploymentStep',
      run: (store) => store.applyDeploymentStep(ACTOR_ID, step),
      name: 'apply_deployment_step',
      params: { p_actor: ACTOR_ID, p_step: step },
    },
    {
      label: 'saveUserProfile',
      run: (store) => store.saveUserProfile(ACTOR_ID, USER_ID, profilePatch),
      name: 'save_user_profile',
      params: { p_actor: ACTOR_ID, p_user_id: USER_ID, p_patch: profilePatch },
    },
  ];

  for (const entry of cases) {
    const client = makeFakeRpcClient([{ data: SUCCESS_DATA, error: null }]);
    const store = createSupabaseAdminStore(client);
    const result = await entry.run(store);
    assert.deepEqual(result, { ok: true, data: SUCCESS_DATA }, entry.label);
    assert.equal(client.calls.length, 1, entry.label);
    assert.deepEqual(client.calls[0], { name: entry.name, params: entry.params }, entry.label);
  }
  assert.deepEqual(item, { category: 'wires', brand: 'Synthetic Brand' });
  assert.deepEqual(rows, [{ category: 'wires', brand: 'Synthetic Brand' }]);
});

test('2. RPC wrappers reject invalid response shapes and pass through only plain-object ok:true data', async () => {
  const invalidResponses = [
    { data: null, error: null },
    { data: 'text', error: null },
    { data: 42, error: null },
    { data: [1, 2], error: null },
    undefined,
    { error: null },
  ];
  for (const response of invalidResponses) {
    const client = makeFakeRpcClient([response]);
    const result = await createSupabaseAdminStore(client).updateSettings(ACTOR_ID, { mask_pii: true });
    assert.deepEqual(result, { ok: false, error: 'invalid_rpc_response' }, JSON.stringify(response));
  }

  for (const response of [
    { data: {}, error: null },
    { data: { ok: false }, error: null },
    { data: { ok: 'true' }, error: null },
    { data: { ok: 1 }, error: null },
  ]) {
    const result = await createSupabaseAdminStore(
      makeFakeRpcClient([response]),
    ).updateSettings(ACTOR_ID, { mask_pii: true });
    assert.deepEqual(result, { ok: false, error: 'rpc_error' }, JSON.stringify(response));
  }

  const dataCodeCases = [
    [{ data: { ok: false, error: 'invalid_payload' }, error: null }, 'invalid_payload'],
    [{ data: { ok: false, error: 'forbidden_actor' }, error: null }, 'forbidden_actor'],
    [{ data: { ok: false, error: 'item_not_found: detail' }, error: null }, 'item_not_found'],
    [{ data: { ok: false, error: { message: 'branch_not_found' } }, error: null }, 'branch_not_found'],
    [{ data: { ok: false, error: 'unknown detail' }, error: null }, 'rpc_error'],
    [{ data: { ok: true }, error: { message: 'forbidden_actor' } }, 'forbidden_actor'],
    [{ data: { ok: true }, error: { message: 'boom +919000000601 raw-secret' } }, 'rpc_error'],
  ];
  for (const [response, expected] of dataCodeCases) {
    const result = await createSupabaseAdminStore(makeFakeRpcClient([response])).saveCatalogItem(
      ACTOR_ID,
      ITEM_ID,
      { price: 1 },
    );
    assert.deepEqual(result, { ok: false, error: expected }, JSON.stringify(response));
    assert.ok(!JSON.stringify(result).includes('raw-secret'));
    assert.ok(!JSON.stringify(result).includes('+919000000601'));
  }
});

test('3. RPC wrappers map all known error codes, hide unknown messages and convert throws to store_error', async () => {
  const knownErrors = [
    'forbidden_actor',
    'invalid_payload',
    'invalid_action',
    'invalid_reason',
    'invalid_import',
    'item_not_found',
    'branch_not_found',
    'staff_not_found',
    'publication_not_found',
    'user_not_found',
    'stale_catalog_version',
    'last_admin_required',
    'self_change_forbidden',
    'already_on_version',
  ];

  for (const code of knownErrors) {
    for (const message of [code, `${code}: extra detail`, `prefix ${code} suffix`]) {
      const rpcClient = makeFakeRpcClient([{ data: null, error: { code: 'P0001', message } }]);
      const result = await createSupabaseAdminStore(rpcClient).saveBranch(ACTOR_ID, null, { name: 'B' });
      assert.deepEqual(result, { ok: false, error: code }, `${code} :: ${message}`);

      const dataClient = makeFakeRpcClient([{ data: { ok: false, error: message }, error: null }]);
      const dataResult = await createSupabaseAdminStore(dataClient).saveBranch(ACTOR_ID, null, { name: 'B' });
      assert.deepEqual(dataResult, { ok: false, error: code }, `data ${code} :: ${message}`);
    }
  }

  const unknown = await createSupabaseAdminStore(
    makeFakeRpcClient([{ data: null, error: { message: 'boom +919000000601 raw-db-secret-value' } }]),
  ).saveUserProfile(ACTOR_ID, USER_ID, { role: 'manager' });
  assert.deepEqual(unknown, { ok: false, error: 'rpc_error' });
  assert.ok(!JSON.stringify(unknown).includes('raw-db-secret-value'));
  assert.ok(!JSON.stringify(unknown).includes('+919000000601'));

  const thrown = await createSupabaseAdminStore(
    makeFakeRpcClient([new Error('transport down +919000000601 raw-secret')]),
  ).publishKnowledgeBlock(ACTOR_ID, { catalog_version: 1 });
  assert.deepEqual(thrown, { ok: false, error: 'store_error' });
  assert.ok(!JSON.stringify(thrown).includes('transport down'));
  assert.ok(!JSON.stringify(thrown).includes('raw-secret'));

  const nullInput = await createSupabaseAdminStore(
    makeFakeRpcClient([{ data: { ok: true, changed: false }, error: null }]),
  ).markKnowledgeStagingTested(ACTOR_ID, null);
  assert.equal(nullInput.ok, true);
});

test('4. getKnowledgeDataset selects allowlisted columns and returns {ok:true,dataset} with all five keys and never data', async () => {
  const branchRow = { code: 'head_office', name: 'Synthetic Head Office', active: true };
  const catalogRow = { category: 'wires', brand: 'Synthetic Brand', needs_confirmation: true };
  const hoursRow = { day_of_week: 1, closed: false, open_time: '09:00', close_time: '18:00' };
  const holidayRow = { day: '2026-01-01', name: 'Synthetic Holiday' };
  const settingsRow = {
    catalog_version: 4,
    published_catalog_version: 3,
    languages: ['Telugu'],
    transfer_enabled: false,
    start_hook_mode: 'off',
    timezone: 'Asia/Kolkata',
  };
  const client = makeFakeReadClient({
    tables: {
      branches: { list: { data: [branchRow], error: null } },
      catalog_items: { list: { data: [catalogRow], error: null } },
      business_hours: { list: { data: [hoursRow], error: null } },
      holidays: { list: { data: [holidayRow], error: null } },
      settings: { single: { data: settingsRow, error: null } },
    },
  });
  const result = await createSupabaseAdminStore(client).getKnowledgeDataset();
  assert.equal(result.ok, true);
  assert.deepEqual(Object.keys(result).sort(), ['dataset', 'ok']);
  assert.equal('data' in result, false);
  assert.deepEqual(Object.keys(result.dataset).sort(), [
    'branches',
    'business_hours',
    'catalog_items',
    'holidays',
    'settings',
  ]);
  assert.deepEqual(result.dataset, {
    branches: [branchRow],
    catalog_items: [catalogRow],
    business_hours: [hoursRow],
    holidays: [holidayRow],
    settings: settingsRow,
  });

  assert.deepEqual(client.calls, [
    { op: 'from', table: 'branches' },
    { op: 'select', table: 'branches', columns: BRANCH_COLUMNS, options: undefined },
    { op: 'await', table: 'branches' },
    { op: 'from', table: 'catalog_items' },
    { op: 'select', table: 'catalog_items', columns: CATALOG_COLUMNS, options: undefined },
    { op: 'await', table: 'catalog_items' },
    { op: 'from', table: 'business_hours' },
    { op: 'select', table: 'business_hours', columns: BUSINESS_HOURS_COLUMNS, options: undefined },
    { op: 'await', table: 'business_hours' },
    { op: 'from', table: 'holidays' },
    { op: 'select', table: 'holidays', columns: HOLIDAY_COLUMNS, options: undefined },
    { op: 'await', table: 'holidays' },
    { op: 'from', table: 'settings' },
    { op: 'select', table: 'settings', columns: DATASET_SETTINGS_COLUMNS, options: undefined },
    { op: 'eq', table: 'settings', column: 'id', value: 1 },
    { op: 'maybeSingle', table: 'settings' },
  ]);

  // Empty/missing table data normalises to [] and settings to {}.
  const emptyClient = makeFakeReadClient({
    tables: {
      branches: { list: { data: null, error: null } },
      catalog_items: { list: { data: undefined, error: null } },
      business_hours: { list: { error: null } },
      holidays: { list: { data: 'not-an-array', error: null } },
      settings: { single: { data: null, error: null } },
    },
  });
  const empty = await createSupabaseAdminStore(emptyClient).getKnowledgeDataset();
  assert.deepEqual(empty, {
    ok: true,
    dataset: {
      branches: [],
      catalog_items: [],
      business_hours: [],
      holidays: [],
      settings: {},
    },
  });

  // Any select error or thrown query returns store_error.
  const failureCases = [
    { tables: { branches: { list: { data: null, error: { message: 'boom' } } } } },
    { tables: { catalog_items: { list: { data: null, error: { message: 'boom' } } } } },
    { tables: { business_hours: { listThrows: true } } },
    { tables: { holidays: { list: { data: null, error: { message: 'boom' } } } } },
    { tables: { settings: { single: { data: null, error: { message: 'boom' } } } } },
    { tables: { settings: { singleThrows: true } } },
    { fromThrows: true },
  ];
  for (const cfg of failureCases) {
    const failed = await createSupabaseAdminStore(makeFakeReadClient(cfg)).getKnowledgeDataset();
    assert.deepEqual(failed, { ok: false, error: 'store_error' }, JSON.stringify(cfg));
    assert.ok(!JSON.stringify(failed).includes('boom'));
  }
});

test('5. getReleaseSettings selects allowlisted columns, returns {ok:true,settings} and maps missing/error to store_error', async () => {
  const settings = {
    sarvam_org_id: 'synthetic-org',
    sarvam_workspace_id: 'synthetic-workspace',
    deployment_id: 'synthetic-deployment',
    deployment_status: 'active',
    deployment_app_version: 4,
    deployment_synced_at: '2026-12-20T09:00:00.000Z',
    active_version_patch_verified: false,
    catalog_version: 4,
    published_catalog_version: 4,
    start_hook_mode: 'off',
    ticket_tool_mode: 'on',
  };
  const client = makeFakeReadClient({
    tables: { settings: { single: { data: settings, error: null } } },
  });
  const result = await createSupabaseAdminStore(client).getReleaseSettings();
  assert.deepEqual(result, { ok: true, settings });
  assert.deepEqual(Object.keys(result).sort(), ['ok', 'settings']);
  assert.deepEqual(client.calls, [
    { op: 'from', table: 'settings' },
    { op: 'select', table: 'settings', columns: RELEASE_SETTINGS_COLUMNS, options: undefined },
    { op: 'eq', table: 'settings', column: 'id', value: 1 },
    { op: 'maybeSingle', table: 'settings' },
  ]);

  for (const cfg of [
    { tables: { settings: { single: { data: null, error: null } } } },
    { tables: { settings: { single: { data: undefined, error: null } } } },
    { tables: { settings: { single: { data: [], error: null } } } },
    { tables: { settings: { single: { data: null, error: { message: 'boom' } } } } },
    { tables: { settings: { singleThrows: true } } },
    { fromThrows: true },
  ]) {
    const failed = await createSupabaseAdminStore(makeFakeReadClient(cfg)).getReleaseSettings();
    assert.deepEqual(failed, { ok: false, error: 'store_error' }, JSON.stringify(cfg));
  }
});

test('6. getCurrentCallCount applies the 15-minute started_at/ended_at window and validates count', async () => {
  const client = makeFakeReadClient({
    tables: {
      calls: { await: { data: null, error: null, count: 3 } },
    },
  });
  const result = await createSupabaseAdminStore(client).getCurrentCallCount(NOW_MS);
  assert.deepEqual(result, { ok: true, count: 3 });
  assert.deepEqual(Object.keys(result).sort(), ['count', 'ok']);
  assert.deepEqual(client.calls, [
    { op: 'from', table: 'calls' },
    { op: 'select', table: 'calls', columns: 'id', options: { count: 'exact', head: true } },
    { op: 'or', table: 'calls', filter: `started_at.gte.${SINCE_ISO},ended_at.is.null` },
    { op: 'await', table: 'calls' },
  ]);

  const zero = await createSupabaseAdminStore(
    makeFakeReadClient({ tables: { calls: { await: { data: null, error: null, count: 0 } } } }),
  ).getCurrentCallCount(NOW_MS);
  assert.deepEqual(zero, { ok: true, count: 0 });

  for (const tableCfg of [
    { await: { data: null, error: { message: 'boom' }, count: 1 } },
    { await: { data: null, error: null } },
    { await: { data: null, error: null, count: -1 } },
    { await: { data: null, error: null, count: '3' } },
    { await: { data: null, error: null, count: NaN } },
    { awaitThrows: true },
  ]) {
    const failed = await createSupabaseAdminStore(
      makeFakeReadClient({ tables: { calls: tableCfg } }),
    ).getCurrentCallCount(NOW_MS);
    assert.deepEqual(failed, { ok: false, error: 'store_error' }, JSON.stringify(tableCfg));
  }

  for (const badNow of [NaN, Infinity, undefined, null, '1700000000000']) {
    const unused = makeFakeReadClient({ tables: { calls: { await: { data: null, error: null, count: 1 } } } });
    const failed = await createSupabaseAdminStore(unused).getCurrentCallCount(badNow);
    assert.deepEqual(failed, { ok: false, error: 'store_error' });
    assert.equal(unused.calls.length, 0);
  }
});

test('7. getAgentVersion queries allowlisted columns ordered newest-first and returns version or null', async () => {
  const row = {
    id: 1,
    agent_id: '00000000-0000-4000-8000-000000000620',
    app_version: 3,
    catalog_version: 4,
    hook_mode: 'off',
    note: 'Synthetic note',
    changed_by: ACTOR_ID,
    created_at: '2026-12-20T09:00:00.000Z',
  };
  const client = makeFakeReadClient({
    tables: { agent_versions: { single: { data: row, error: null } } },
  });
  const result = await createSupabaseAdminStore(client).getAgentVersion(3);
  assert.deepEqual(result, { ok: true, version: row });
  assert.deepEqual(Object.keys(result).sort(), ['ok', 'version']);
  assert.deepEqual(client.calls, [
    { op: 'from', table: 'agent_versions' },
    { op: 'select', table: 'agent_versions', columns: AGENT_VERSION_COLUMNS, options: undefined },
    { op: 'eq', table: 'agent_versions', column: 'app_version', value: 3 },
    { op: 'order', table: 'agent_versions', column: 'created_at', options: { ascending: false } },
    { op: 'limit', table: 'agent_versions', count: 1 },
    { op: 'maybeSingle', table: 'agent_versions' },
  ]);

  const absent = await createSupabaseAdminStore(
    makeFakeReadClient({ tables: { agent_versions: { single: { data: null, error: null } } } }),
  ).getAgentVersion(3);
  assert.deepEqual(absent, { ok: true, version: null });

  for (const cfg of [
    { tables: { agent_versions: { single: { data: undefined, error: null } } } },
    { tables: { agent_versions: { single: { data: 'text', error: null } } } },
    { tables: { agent_versions: { single: { data: null, error: { message: 'boom' } } } } },
    { tables: { agent_versions: { singleThrows: true } } },
    { fromThrows: true },
  ]) {
    const expected =
      cfg.tables && cfg.tables.agent_versions && cfg.tables.agent_versions.single && cfg.tables.agent_versions.single.data === undefined
        ? { ok: true, version: null }
        : { ok: false, error: 'store_error' };
    const res = await createSupabaseAdminStore(makeFakeReadClient(cfg)).getAgentVersion(3);
    assert.deepEqual(res, expected, JSON.stringify(cfg));
  }
});

test('8. hasStagingTest checks applied_agent_version with non-null staging_tested_at and returns boolean', async () => {
  const client = makeFakeReadClient({
    tables: {
      knowledge_publications: {
        single: {
          data: { id: 12, staging_tested_at: '2026-12-20T09:30:00.000Z', applied_agent_version: 4 },
          error: null,
        },
      },
    },
  });
  const result = await createSupabaseAdminStore(client).hasStagingTest(4);
  assert.deepEqual(result, { ok: true, tested: true });
  assert.deepEqual(Object.keys(result).sort(), ['ok', 'tested']);
  assert.deepEqual(client.calls, [
    { op: 'from', table: 'knowledge_publications' },
    {
      op: 'select',
      table: 'knowledge_publications',
      columns: STAGING_TEST_COLUMNS,
      options: undefined,
    },
    { op: 'eq', table: 'knowledge_publications', column: 'applied_agent_version', value: 4 },
    { op: 'not', table: 'knowledge_publications', column: 'staging_tested_at', operator: 'is', value: null },
    { op: 'limit', table: 'knowledge_publications', count: 1 },
    { op: 'maybeSingle', table: 'knowledge_publications' },
  ]);

  for (const [single, expectedTested] of [
    [{ data: { id: 12, staging_tested_at: null, applied_agent_version: 4 }, error: null }, false],
    [{ data: { id: 12, staging_tested_at: '', applied_agent_version: 4 }, error: null }, false],
    [{ data: null, error: null }, false],
    [{ data: undefined, error: null }, false],
  ]) {
    const res = await createSupabaseAdminStore(
      makeFakeReadClient({ tables: { knowledge_publications: { single } } }),
    ).hasStagingTest(4);
    assert.deepEqual(res, { ok: true, tested: expectedTested }, JSON.stringify(single));
  }

  for (const cfg of [
    { tables: { knowledge_publications: { single: { data: null, error: { message: 'boom' } } } } },
    { tables: { knowledge_publications: { single: { data: 'text', error: null } } } },
    { tables: { knowledge_publications: { singleThrows: true } } },
    { fromThrows: true },
  ]) {
    const res = await createSupabaseAdminStore(makeFakeReadClient(cfg)).hasStagingTest(4);
    assert.deepEqual(res, { ok: false, error: 'store_error' }, JSON.stringify(cfg));
  }
});

test('9. getAgentAppId selects sarvam_app_id from agents and returns trimmed string or null', async () => {
  const client = makeFakeReadClient({
    tables: { agents: { single: { data: { sarvam_app_id: '  AI-Inbound--synthetic  ' }, error: null } } },
  });
  const result = await createSupabaseAdminStore(client).getAgentAppId();
  assert.deepEqual(result, { ok: true, app_id: 'AI-Inbound--synthetic' });
  assert.deepEqual(Object.keys(result).sort(), ['app_id', 'ok']);
  assert.deepEqual(client.calls, [
    { op: 'from', table: 'agents' },
    { op: 'select', table: 'agents', columns: 'sarvam_app_id', options: undefined },
    { op: 'limit', table: 'agents', count: 1 },
    { op: 'maybeSingle', table: 'agents' },
  ]);

  for (const single of [
    { data: { sarvam_app_id: '   ' }, error: null },
    { data: { sarvam_app_id: '' }, error: null },
    { data: { sarvam_app_id: null }, error: null },
    { data: { sarvam_app_id: 42 }, error: null },
    { data: {}, error: null },
    { data: null, error: null },
    { data: undefined, error: null },
  ]) {
    const res = await createSupabaseAdminStore(
      makeFakeReadClient({ tables: { agents: { single } } }),
    ).getAgentAppId();
    assert.deepEqual(res, { ok: true, app_id: null }, JSON.stringify(single));
  }

  for (const cfg of [
    { tables: { agents: { single: { data: null, error: { message: 'boom' } } } } },
    { tables: { agents: { single: { data: 'text', error: null } } } },
    { tables: { agents: { singleThrows: true } } },
    { fromThrows: true },
  ]) {
    const res = await createSupabaseAdminStore(makeFakeReadClient(cfg)).getAgentAppId();
    assert.deepEqual(res, { ok: false, error: 'store_error' }, JSON.stringify(cfg));
  }
});

test('10. admin-store-supabase.ts is pure, uses only RPCs and allowlisted read selects, and has no direct writes/logging/env', () => {
  const source = read('supabase/functions/_shared/admin-store-supabase.ts');

  assert.ok(!source.includes('node:'), 'must not import node builtins');
  assert.ok(!source.includes('Deno.'), 'must not use Deno');
  assert.ok(!source.includes('process.env'), 'must not read process.env');
  assert.ok(!source.includes('fetch('), 'must not fetch');
  assert.ok(!source.includes('console.'), 'must not log');
  assert.ok(!/\benum\s+/.test(source), 'must not use enum declarations');
  assert.ok(!/\bnamespace\s+/.test(source), 'must not use namespace declarations');
  assert.ok(!/sk_[A-Za-z0-9]{10,}/.test(source), 'must not contain sk_ literals');
  assert.ok(!/whsec_[A-Za-z0-9]{10,}/.test(source), 'must not contain whsec_ literals');
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{10,}/.test(source), 'must not contain bearer literals');
  assert.ok(!source.includes('.env.local'), 'must not reference env files');
  assert.ok(!source.includes('--no-verify-jwt'), 'must not contain deploy flags');
  assert.ok(!source.includes('SUPABASE_SERVICE_ROLE_KEY'), 'must not reference service-role env names');
  assert.ok(!source.includes('@supabase/supabase-js'), 'must not import supabase-js');

  // Read-only adapter: no direct writes.
  assert.ok(!source.includes('.insert('), 'must not insert rows directly');
  assert.ok(!source.includes('.update('), 'must not update rows directly');
  assert.ok(!source.includes('.delete('), 'must not delete rows directly');
  assert.ok(!source.includes('.upsert('), 'must not upsert rows directly');

  assert.equal(
    (source.match(/client\.rpc\(/g) ?? []).length,
    1,
    'all RPCs must route through one runRpc helper',
  );
  assert.equal(
    (source.match(/\.from\(/g) ?? []).length,
    10,
    'read helpers must use the ten allowlisted select queries',
  );
  assert.equal(
    (source.match(/\.select\(/g) ?? []).length,
    10,
    'read helpers must select allowlisted columns',
  );
  assert.equal(
    (source.match(/\.maybeSingle\(\)/g) ?? []).length,
    5,
    'read helpers must await maybeSingle for single-row reads',
  );
  assert.ok(source.includes('createSupabaseAdminStore'));

  for (const rpcName of [
    'save_catalog_item',
    'import_catalog_items',
    'save_branch',
    'save_business_hours',
    'save_holidays',
    'save_staff_member',
    'update_settings',
    'update_agent_modes',
    'publish_knowledge_block',
    'record_knowledge_applied',
    'mark_knowledge_staging_tested',
    'apply_deployment_step',
    'save_user_profile',
  ]) {
    assert.ok(source.includes(`'${rpcName}'`), `adapter must call ${rpcName}`);
  }
  for (const paramKey of [
    'p_actor',
    'p_item_id',
    'p_item',
    'p_items',
    'p_branch_id',
    'p_branch',
    'p_hours',
    'p_holidays',
    'p_staff_id',
    'p_member',
    'p_patch',
    'p_start_hook_mode',
    'p_ticket_tool_mode',
    'p_catalog_version',
    'p_knowledge_text',
    'p_preview',
    'p_included',
    'p_excluded',
    'p_warnings',
    'p_note',
    'p_publication_id',
    'p_app_id',
    'p_agent_version',
    'p_apply_method',
    'p_step',
    'p_user_id',
  ]) {
    assert.ok(source.includes(paramKey), `adapter must send ${paramKey}`);
  }
  for (const table of [
    "from('branches')",
    "from('catalog_items')",
    "from('business_hours')",
    "from('holidays')",
    "from('settings')",
    "from('calls')",
    "from('agent_versions')",
    "from('knowledge_publications')",
    "from('agents')",
  ]) {
    assert.ok(source.includes(table), `adapter must read ${table}`);
  }
  for (const columns of [
    BRANCH_COLUMNS,
    CATALOG_COLUMNS,
    BUSINESS_HOURS_COLUMNS,
    HOLIDAY_COLUMNS,
    DATASET_SETTINGS_COLUMNS,
    RELEASE_SETTINGS_COLUMNS,
    AGENT_VERSION_COLUMNS,
    STAGING_TEST_COLUMNS,
  ]) {
    assert.ok(source.includes(`'${columns}'`), `adapter must select allowlisted columns: ${columns}`);
  }
  for (const code of [
    'forbidden_actor',
    'invalid_payload',
    'invalid_action',
    'invalid_reason',
    'invalid_import',
    'item_not_found',
    'branch_not_found',
    'staff_not_found',
    'publication_not_found',
    'user_not_found',
    'stale_catalog_version',
    'last_admin_required',
    'self_change_forbidden',
    'already_on_version',
    'rpc_error',
    'invalid_rpc_response',
    'store_error',
  ]) {
    assert.ok(source.includes(`'${code}'`), `adapter must map ${code}`);
  }
});
