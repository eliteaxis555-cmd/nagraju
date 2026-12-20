// Zero-dependency tests for the LIVE-03 agent live-config auditor and its
// operator CLI (Phase 4, Plan 04-03: LIVE-03, LIVE-01, LIVE-07, SEC-03,
// PRIV-04, T-4-12/T-4-14). Run with:
//   node --test tests/phase4-config-audit.test.mjs
//
// Uses the local expected-contract snapshots plus clone-and-mutate configs;
// no network, database, credentials or env-file reads.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { auditAgentLiveConfig } from '../supabase/functions/_shared/agent-config-audit.ts';
import { parseAuditArgs } from '../scripts/live-config-audit.ts';
import { OUTPUT_VARIABLE_NAMES } from '../supabase/functions/_shared/agent-variables.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const clone = (value) => JSON.parse(JSON.stringify(value));

const LAUNCH_PATH = 'supabase/agent/phase4/expected-launch-config.json';
const PROBE_PATH = 'supabase/agent/phase4/expected-hook-probe-config.json';
const LAUNCH = readJson(LAUNCH_PATH);
const PROBE = readJson(PROBE_PATH);
const LAUNCH_PROFILE = 'launch_hook_off';
const PROBE_PROFILE = 'hook_probe';
const CONCRETE_HOST = 'wbuqyyyucicobxygadfq.supabase.co';
const TOOL_URL = 'https://<project-ref>.supabase.co/functions/v1/live-call/tool-create-ticket';
const HOOK_URL = 'https://<project-ref>.supabase.co/functions/v1/live-call/caller-context';
const CONCRETE_TOOL_URL = `https://${CONCRETE_HOST}/functions/v1/live-call/tool-create-ticket`;
const CONCRETE_HOOK_URL = `https://${CONCRETE_HOST}/functions/v1/live-call/caller-context`;
const EXPECTED_HOOK_VARIABLES = [
  'caller_name',
  'caller_known',
  'language',
  'previous_summary',
  'open_ticket',
  'business_status',
  'transfer_available',
  'transfer_number',
  'is_blocked',
];
const SYNTHETIC_SECRET = 'synthetic_inline_secret_for_audit_test';
const EMPTY_SUMMARY = {
  custom_tools: [],
  start_hook_attached: false,
  on_end_hook_present: false,
  builtin_enabled: [],
};
const SECRET_SHAPES = [
  /sk_[A-Za-z0-9]{10,}/,
  /whsec_[A-Za-z0-9]{10,}/,
  /Bearer [A-Za-z0-9._-]{10,}/,
];

function launchMutate(mutator) {
  const config = clone(LAUNCH);
  mutator(config);
  return config;
}

function probeMutate(mutator) {
  const config = clone(PROBE);
  mutator(config);
  return config;
}

function expectViolation(config, profile, code) {
  const result = auditAgentLiveConfig(config, profile);
  assert.equal(result.ok, false, `expected ok:false for ${code}`);
  assert.ok(
    result.violations.includes(code),
    `expected violation ${code}, got [${result.violations.join(', ')}]`,
  );
  return result;
}

function expectPass(config, profile) {
  const result = auditAgentLiveConfig(config, profile);
  assert.equal(result.ok, true, `unexpected violations: ${result.violations.join(', ')}`);
  assert.deepEqual(result.violations, []);
  return result;
}

function outputVariableMap(names) {
  const map = {};
  for (const name of names) map[name] = '';
  return map;
}

function renameToolEntryToAlias(entry) {
  const copy = { ...entry };
  const name = copy.name;
  delete copy.name;
  copy.tool_name = name;
  return copy;
}

function hostedAliasLaunch() {
  const config = clone(LAUNCH);
  config.tools = config.custom_tools.map(renameToolEntryToAlias);
  delete config.custom_tools;
  config.builtin_tools = config.built_in_tools;
  delete config.built_in_tools;
  config.on_start_config = null;
  delete config.start_hook;
  config.on_end_config = null;
  delete config.on_end_hook;
  config.call_transfer_config = null;
  delete config.transfer;
  config.output_variables = config.output_variables.map((name) => ({ name }));
  return config;
}

function hostedAliasProbe() {
  const config = clone(PROBE);
  config.tools = config.custom_tools.map(renameToolEntryToAlias);
  delete config.custom_tools;
  config.builtin_tools = config.built_in_tools;
  delete config.built_in_tools;
  config.on_start_config = config.start_hook;
  delete config.start_hook;
  config.on_end_config = null;
  delete config.on_end_hook;
  config.call_transfer_config = null;
  delete config.transfer;
  config.output_variables = outputVariableMap(config.output_variables);
  return config;
}

// ---------------------------------------------------------------------------
// Expected snapshots
// ---------------------------------------------------------------------------

test('1. expected launch snapshot passes launch_hook_off; probe snapshot fails launch and passes hook_probe', () => {
  const launchResult = expectPass(clone(LAUNCH), LAUNCH_PROFILE);
  assert.deepEqual(launchResult.summary, {
    custom_tools: ['create_ticket'],
    start_hook_attached: false,
    on_end_hook_present: false,
    builtin_enabled: ['change_output_language', 'end_interaction', 'handle_voicemail'],
  });

  const probeOnLaunch = expectViolation(clone(PROBE), LAUNCH_PROFILE, 'start_hook_attached_on_launch');
  assert.equal(probeOnLaunch.summary.start_hook_attached, true);
  assert.equal(probeOnLaunch.summary.custom_tools.includes('create_ticket'), true);

  const probeResult = expectPass(clone(PROBE), PROBE_PROFILE);
  assert.deepEqual(probeResult.summary, {
    custom_tools: ['create_ticket'],
    start_hook_attached: true,
    on_end_hook_present: false,
    builtin_enabled: ['change_output_language', 'end_interaction', 'handle_voicemail'],
  });
});

// ---------------------------------------------------------------------------
// Custom tool / create_ticket violations
// ---------------------------------------------------------------------------

test('2. extra, missing, disabled and unknown custom tools are rejected', () => {
  for (const toolName of ['branch_lookup', 'price_lookup', 'callback', 'create_callback']) {
    expectViolation(
      launchMutate((c) => {
        c.custom_tools.push({ name: toolName, type: 'api', enabled: true });
      }),
      LAUNCH_PROFILE,
      `unexpected_tool:${toolName}`,
    );
  }

  expectViolation(
    launchMutate((c) => {
      c.custom_tools = [];
    }),
    LAUNCH_PROFILE,
    'missing_create_ticket',
  );

  expectViolation(
    launchMutate((c) => {
      c.custom_tools[0].enabled = false;
    }),
    LAUNCH_PROFILE,
    'missing_create_ticket',
  );

  expectViolation(
    launchMutate((c) => {
      c.custom_tools.push(clone(c.custom_tools[0]));
    }),
    LAUNCH_PROFILE,
    'missing_create_ticket',
  );

  expectViolation(
    launchMutate((c) => {
      c.custom_tools = null;
    }),
    LAUNCH_PROFILE,
    'missing_create_ticket',
  );

  const summaryResult = auditAgentLiveConfig(
    launchMutate((c) => {
      c.custom_tools.push({ name: 'price_lookup', type: 'api', enabled: true });
      c.custom_tools.push({ name: 'branch_lookup', type: 'api', enabled: true });
    }),
    LAUNCH_PROFILE,
  );
  assert.deepEqual(summaryResult.summary.custom_tools, [
    'branch_lookup',
    'create_ticket',
    'price_lookup',
  ]);
});

test('3. create_ticket method, auth, Max wait, failure wording and reply variable mutations fail', () => {
  const cases = [
    ['method GET', (c) => { c.custom_tools[0].method = 'GET'; }, 'create_ticket_method_invalid'],
    ['method empty', (c) => { c.custom_tools[0].method = ''; }, 'create_ticket_method_invalid'],
    ['auth type bearer', (c) => { c.custom_tools[0].auth.type = 'bearer'; }, 'create_ticket_auth_invalid'],
    ['auth header wrong', (c) => { c.custom_tools[0].auth.header_name = 'x-auth'; }, 'create_ticket_auth_invalid'],
    ['auth missing', (c) => { delete c.custom_tools[0].auth; }, 'create_ticket_auth_invalid'],
    ['max wait 3001', (c) => { c.custom_tools[0].max_wait_ms = 3001; }, 'create_ticket_max_wait_invalid'],
    ['max wait 0', (c) => { c.custom_tools[0].max_wait_ms = 0; }, 'create_ticket_max_wait_invalid'],
    ['max wait string', (c) => { c.custom_tools[0].max_wait_ms = '3000'; }, 'create_ticket_max_wait_invalid'],
    ['failure wording wrong', (c) => { c.custom_tools[0].if_it_fails = 'Oops, something failed.'; }, 'create_ticket_failure_wording_invalid'],
    ['failure wording empty', (c) => { c.custom_tools[0].if_it_fails = ''; }, 'create_ticket_failure_wording_invalid'],
    ['reply variable wrong', (c) => { c.custom_tools[0].save_reply_into_variable = 'reply_text'; }, 'create_ticket_reply_variable_invalid'],
    ['reply variable empty', (c) => { c.custom_tools[0].save_reply_into_variable = ''; }, 'create_ticket_reply_variable_invalid'],
  ];
  for (const [label, mutator, code] of cases) {
    expectViolation(launchMutate(mutator), LAUNCH_PROFILE, code);
    if (label) continue;
  }

  // Valid boundary values stay accepted.
  expectPass(
    launchMutate((c) => {
      c.custom_tools[0].max_wait_ms = 1;
      c.custom_tools[0].method = 'post';
      c.custom_tools[0].auth.header_name = 'X-Tool-Secret';
    }),
    LAUNCH_PROFILE,
  );
});

test('4. create_ticket URL placeholder-aware https rule rejects bad schemes, query, hash, userinfo, hosts and paths', () => {
  const badUrls = [
    ['http scheme', TOOL_URL.replace('https://', 'http://')],
    ['query string', `${TOOL_URL}?debug=1`],
    ['hash fragment', `${TOOL_URL}#frag`],
    ['userinfo', `https://user@${CONCRETE_HOST}/functions/v1/live-call/tool-create-ticket`],
    ['wrong path', 'https://<project-ref>.supabase.co/tool-create-ticket'],
    ['wrong path suffix', 'https://<project-ref>.supabase.co/functions/v1/live-call/branch-tool-create-ticket'],
    ['wrong host', 'https://evil.example/functions/v1/live-call/tool-create-ticket'],
    ['suffix-trick host', 'https://abc.supabase.co.evil.com/functions/v1/live-call/tool-create-ticket'],
    ['port in host', 'https://wbuqyyyucicobxygadfq.supabase.co:8443/functions/v1/live-call/tool-create-ticket'],
    ['non-string url', null],
  ];
  for (const [, badUrl] of badUrls) {
    expectViolation(
      launchMutate((c) => {
        c.custom_tools[0].url = badUrl;
      }),
      LAUNCH_PROFILE,
      'create_ticket_url_invalid',
    );
  }

  const concreteResult = expectPass(
    launchMutate((c) => {
      c.custom_tools[0].url = CONCRETE_TOOL_URL;
    }),
    LAUNCH_PROFILE,
  );
  assert.ok(!concreteResult.violations.includes('create_ticket_url_invalid'));

  const placeholderResult = expectPass(clone(LAUNCH), LAUNCH_PROFILE);
  assert.ok(!placeholderResult.violations.includes('create_ticket_url_invalid'));
});

// ---------------------------------------------------------------------------
// Inline secrets
// ---------------------------------------------------------------------------

test('5. inline secret value keys anywhere are rejected and never echoed in the result', () => {
  const mutations = [
    (c) => { c.secret_value = SYNTHETIC_SECRET; },
    (c) => { c.password = SYNTHETIC_SECRET; },
    (c) => { c.token = SYNTHETIC_SECRET; },
    (c) => { c.bearer = SYNTHETIC_SECRET; },
    (c) => { c.api_key = SYNTHETIC_SECRET; },
    (c) => { c.api_key_value = SYNTHETIC_SECRET; },
    (c) => { c.authorization = SYNTHETIC_SECRET; },
    (c) => { c.cookie = SYNTHETIC_SECRET; },
    (c) => { c.custom_tools[0].auth.secret_value = SYNTHETIC_SECRET; },
    (c) => { c.custom_tools[0].auth.password = SYNTHETIC_SECRET; },
    (c) => { c.custom_tools[0].token = SYNTHETIC_SECRET; },
    (c) => { c.custom_tools[0].bearer = SYNTHETIC_SECRET; },
    (c) => { c.built_in_tools.password = SYNTHETIC_SECRET; },
    // CR-04-06: broadened key patterns and auth/headers container shapes.
    (c) => { c.secret = SYNTHETIC_SECRET; },
    (c) => { c.client_secret = SYNTHETIC_SECRET; },
    (c) => { c.webhook_secret = SYNTHETIC_SECRET; },
    (c) => { c.credential = SYNTHETIC_SECRET; },
    (c) => { c.passwd = SYNTHETIC_SECRET; },
    (c) => { c.apiKey = SYNTHETIC_SECRET; },
    (c) => { c.custom_tools[0].auth.value = SYNTHETIC_SECRET; },
    (c) => { c.custom_tools[0].auth.secret = SYNTHETIC_SECRET; },
    (c) => { c.custom_tools[0].auth.client_secret = SYNTHETIC_SECRET; },
    (c) => { c.custom_tools[0].auth.tokens = [SYNTHETIC_SECRET]; },
    (c) => { c.custom_tools[0].headers = { 'x-tool-secret': SYNTHETIC_SECRET }; },
    (c) => { c.custom_tools[0].headers = { 'x-anything': SYNTHETIC_SECRET }; },
    (c) => { c.custom_tools[0].auth.headers = { 'x-tool-secret': SYNTHETIC_SECRET }; },
    (c) => { c.custom_tools[0].auth.headers = { 'x-anything': SYNTHETIC_SECRET }; },
    (c) => { c.headers = { 'x-tool-secret': SYNTHETIC_SECRET }; },
    (c) => { c.start_hook = clone(PROBE.start_hook); c.start_hook.headers = { 'x-tool-secret': SYNTHETIC_SECRET }; },
  ];
  for (const mutator of mutations) {
    const result = expectViolation(launchMutate(mutator), LAUNCH_PROFILE, 'inline_secret_present');
    assert.ok(!JSON.stringify(result).includes(SYNTHETIC_SECRET));
  }

  // Empty values, documented metadata keys and non-secret key names are not
  // flagged as inline secrets.
  const emptyInline = expectPass(
    launchMutate((c) => {
      c.password = '';
      c.custom_tools[0].auth.token = '   ';
      c.custom_tools[0].auth.secret_env = 'TOOL_SECRET';
      c.custom_tools[0].auth.secret_name = 'TOOL_SECRET';
      c.custom_tools[0].auth.header_name = 'x-tool-secret';
      c.custom_tools[0].auth.type = 'api_key';
      c.custom_tools[0].auth.headers = { 'x-tool-secret': '   ' };
    }),
    LAUNCH_PROFILE,
  );
  assert.ok(!emptyInline.violations.includes('inline_secret_present'));

  // Mutation of allowed metadata/secret-env names must not be mistaken for a
  // literal secret value.
  const metadataResult = auditAgentLiveConfig(
    launchMutate((c) => {
      c.custom_tools[0].auth.secret_env = 'TOOL_SECRET';
      c.custom_tools[0].auth.location = 'header';
      c.custom_tools[0].auth.username = 'api_key';
    }),
    LAUNCH_PROFILE,
  );
  assert.ok(!metadataResult.violations.includes('inline_secret_present'));
});

// ---------------------------------------------------------------------------
// Built-ins, on-end hook, transfer
// ---------------------------------------------------------------------------

test('6. built-ins are locked, on-end hooks are rejected and live transfers are rejected', () => {
  for (const builtin of ['query_knowledge_base', 'call_transfer', 'send_sms']) {
    const result = expectViolation(
      launchMutate((c) => {
        c.built_in_tools[builtin] = true;
      }),
      LAUNCH_PROFILE,
      `unexpected_builtin:${builtin}`,
    );
    assert.ok(result.summary.builtin_enabled.includes(builtin));
  }

  for (const key of ['on_end_hook', 'on_end_config', 'on_end']) {
    const result = expectViolation(
      launchMutate((c) => {
        c[key] = { url: 'https://example.test/on-end' };
      }),
      LAUNCH_PROFILE,
      'on_end_hook_present',
    );
    assert.equal(result.summary.on_end_hook_present, true);
  }
  // Probe profile also rejects an on-end hook.
  expectViolation(
    probeMutate((c) => {
      c.on_end_hook = { enabled: true };
    }),
    PROBE_PROFILE,
    'on_end_hook_present',
  );

  for (const transfer of [
    { enabled: true, number: '+919000000001' },
    { number: '+919000000001' },
    'transfer-on',
    true,
  ]) {
    expectViolation(
      launchMutate((c) => {
        c.transfer = transfer;
      }),
      LAUNCH_PROFILE,
      'transfer_live_unexpected',
    );
  }
  expectViolation(
    launchMutate((c) => {
      delete c.transfer;
      c.call_transfer_config = { enabled: true, number: '+919000000001' };
    }),
    LAUNCH_PROFILE,
    'transfer_live_unexpected',
  );
  // Null and explicitly disabled transfer states are accepted.
  expectPass(
    launchMutate((c) => {
      c.transfer = { enabled: false };
    }),
    LAUNCH_PROFILE,
  );
});

// ---------------------------------------------------------------------------
// Output variable contract
// ---------------------------------------------------------------------------

test('7. output_variables must be exactly the 26 names in array order or exact set in object forms', () => {
  const cases = [
    ['missing one', (c) => { c.output_variables = c.output_variables.slice(0, 25); }],
    ['extra var', (c) => { c.output_variables.push('products_requested'); }],
    ['reordered', (c) => {
      const first = c.output_variables[0];
      c.output_variables[0] = c.output_variables[1];
      c.output_variables[1] = first;
    }],
    ['wrong value', (c) => { c.output_variables[0] = 'unknown_variable'; }],
    ['missing property', (c) => { delete c.output_variables; }],
    ['string value', (c) => { c.output_variables = 'call_intent'; }],
    ['empty array', (c) => { c.output_variables = []; }],
    ['object map missing one', (c) => {
      const map = outputVariableMap(c.output_variables);
      delete map.call_summary;
      c.output_variables = map;
    }],
    ['object map extra', (c) => {
      const map = outputVariableMap(c.output_variables);
      map.products_requested = '';
      c.output_variables = map;
    }],
    ['object array extra', (c) => {
      c.output_variables = c.output_variables.map((name) => ({ name }));
      c.output_variables.push({ name: 'products_requested' });
    }],
    ['mixed array', (c) => {
      c.output_variables = [c.output_variables[0], { name: c.output_variables[1] }];
    }],
  ];
  for (const [, mutator] of cases) {
    expectViolation(launchMutate(mutator), LAUNCH_PROFILE, 'output_variable_contract_mismatch');
  }

  // Correct set-based forms pass (order not required for object forms).
  expectPass(
    launchMutate((c) => {
      c.output_variables = c.output_variables.map((name) => ({ name }));
    }),
    LAUNCH_PROFILE,
  );
  expectPass(
    launchMutate((c) => {
      c.output_variables = outputVariableMap(
        c.output_variables.slice().reverse(),
      );
    }),
    LAUNCH_PROFILE,
  );
});

// ---------------------------------------------------------------------------
// Start hook contract
// ---------------------------------------------------------------------------

test('8. start hook must be null on launch and a complete on_start nine-variable hook on probe', () => {
  expectViolation(
    launchMutate((c) => {
      c.start_hook = clone(PROBE.start_hook);
    }),
    LAUNCH_PROFILE,
    'start_hook_attached_on_launch',
  );

  expectViolation(
    probeMutate((c) => {
      c.start_hook = null;
    }),
    PROBE_PROFILE,
    'start_hook_missing',
  );
  expectViolation(
    probeMutate((c) => {
      c.start_hook.attached = false;
    }),
    PROBE_PROFILE,
    'start_hook_missing',
  );

  const probeCases = [
    ['timing on_end', (c) => { c.start_hook.timing = 'on_end'; }, 'start_hook_timing_invalid'],
    ['method GET', (c) => { c.start_hook.method = 'GET'; }, 'start_hook_method_invalid'],
    ['http url', (c) => { c.start_hook.url = HOOK_URL.replace('https://', 'http://'); }, 'start_hook_url_invalid'],
    ['url query', (c) => { c.start_hook.url = `${HOOK_URL}?x=1`; }, 'start_hook_url_invalid'],
    ['url hash', (c) => { c.start_hook.url = `${HOOK_URL}#x`; }, 'start_hook_url_invalid'],
    ['url userinfo', (c) => { c.start_hook.url = `https://user@${CONCRETE_HOST}/functions/v1/live-call/caller-context`; }, 'start_hook_url_invalid'],
    ['url wrong host', (c) => { c.start_hook.url = 'https://evil.example/functions/v1/live-call/caller-context'; }, 'start_hook_url_invalid'],
    ['url suffix trick host', (c) => { c.start_hook.url = 'https://abc.supabase.co.evil.com/functions/v1/live-call/caller-context'; }, 'start_hook_url_invalid'],
    ['url wrong path', (c) => { c.start_hook.url = 'https://<project-ref>.supabase.co/functions/v1/live-call/tool-create-ticket'; }, 'start_hook_url_invalid'],
    ['wrong header', (c) => { c.start_hook.auth.header_name = 'x-auth'; }, 'start_hook_auth_invalid'],
    ['wrong auth type', (c) => { c.start_hook.auth.type = 'bearer'; }, 'start_hook_auth_invalid'],
    ['missing variable', (c) => { c.start_hook.variables = c.start_hook.variables.slice(0, 8); }, 'start_hook_variables_invalid'],
    ['extra variable', (c) => { c.start_hook.variables.push('products_requested'); }, 'start_hook_variables_invalid'],
    ['reordered variables', (c) => {
      const first = c.start_hook.variables[0];
      c.start_hook.variables[0] = c.start_hook.variables[1];
      c.start_hook.variables[1] = first;
    }, 'start_hook_variables_invalid'],
    ['missing auth', (c) => { delete c.start_hook.auth; }, 'start_hook_auth_invalid'],
  ];
  for (const [, mutator, code] of probeCases) {
    expectViolation(probeMutate(mutator), PROBE_PROFILE, code);
  }

  // Concrete-host probe URL ending in the hook path passes.
  const concreteProbe = expectPass(
    probeMutate((c) => {
      c.start_hook.url = CONCRETE_HOOK_URL;
    }),
    PROBE_PROFILE,
  );
  assert.ok(!concreteProbe.violations.includes('start_hook_url_invalid'));

  // Exact placeholder probe URL with all nine in order passes.
  assert.deepEqual(probeMutate((c) => c).start_hook.variables, EXPECTED_HOOK_VARIABLES);
});

// ---------------------------------------------------------------------------
// Hosted aliases and canonical-key precedence
// ---------------------------------------------------------------------------

test('9. hosted field aliases are accepted and mutations through aliases are still caught', () => {
  const aliasLaunch = expectPass(hostedAliasLaunch(), LAUNCH_PROFILE);
  assert.deepEqual(aliasLaunch.summary.custom_tools, ['create_ticket']);
  assert.deepEqual(aliasLaunch.summary.builtin_enabled, [
    'change_output_language',
    'end_interaction',
    'handle_voicemail',
  ]);

  const aliasProbe = expectPass(hostedAliasProbe(), PROBE_PROFILE);
  assert.equal(aliasProbe.summary.start_hook_attached, true);
  assert.deepEqual(aliasProbe.summary.custom_tools, ['create_ticket']);

  // api_tools alias is also accepted.
  const apiToolsLaunch = clone(LAUNCH);
  apiToolsLaunch.api_tools = apiToolsLaunch.custom_tools;
  delete apiToolsLaunch.custom_tools;
  expectPass(apiToolsLaunch, LAUNCH_PROFILE);

  // Alias mutations produce the matching violations.
  expectViolation(
    (() => {
      const c = hostedAliasLaunch();
      c.tools.push({ tool_name: 'price_lookup', enabled: true });
      return c;
    })(),
    LAUNCH_PROFILE,
    'unexpected_tool:price_lookup',
  );

  expectViolation(
    (() => {
      const c = hostedAliasLaunch();
      c.on_end_config = { url: 'https://example.test/on-end' };
      return c;
    })(),
    LAUNCH_PROFILE,
    'on_end_hook_present',
  );

  expectViolation(
    (() => {
      const c = hostedAliasLaunch();
      c.on_end = { enabled: true };
      return c;
    })(),
    LAUNCH_PROFILE,
    'on_end_hook_present',
  );

  expectViolation(
    (() => {
      const c = hostedAliasLaunch();
      c.call_transfer_config = { enabled: true, number: '+919000000001' };
      return c;
    })(),
    LAUNCH_PROFILE,
    'transfer_live_unexpected',
  );

  expectViolation(
    (() => {
      const c = hostedAliasLaunch();
      c.on_start_config = clone(PROBE.start_hook);
      return c;
    })(),
    LAUNCH_PROFILE,
    'start_hook_attached_on_launch',
  );

  expectViolation(
    (() => {
      const c = hostedAliasLaunch();
      c.output_variables.push({ name: 'products_requested' });
      return c;
    })(),
    LAUNCH_PROFILE,
    'output_variable_contract_mismatch',
  );

  // Canonical key precedence: own canonical key wins over aliases even when
  // null/empty.
  expectViolation(
    (() => {
      const c = clone(LAUNCH);
      c.custom_tools = [];
      c.tools = [clone(LAUNCH.custom_tools[0])];
      return c;
    })(),
    LAUNCH_PROFILE,
    'missing_create_ticket',
  );

  const launchCanonicalStart = clone(LAUNCH);
  launchCanonicalStart.start_hook = null;
  launchCanonicalStart.on_start_config = clone(PROBE.start_hook);
  expectPass(launchCanonicalStart, LAUNCH_PROFILE);

  const probeCanonicalStart = clone(PROBE);
  probeCanonicalStart.on_start_config = null;
  expectPass(probeCanonicalStart, PROBE_PROFILE);
});

// ---------------------------------------------------------------------------
// Invalid inputs and summary safety
// ---------------------------------------------------------------------------

test('10. invalid inputs return invalid_config with an empty summary and never throw', () => {
  for (const bad of [null, undefined, [], 'config', 42, true]) {
    const result = auditAgentLiveConfig(bad, LAUNCH_PROFILE);
    assert.equal(result.ok, false);
    assert.deepEqual(result.violations, ['invalid_config']);
    assert.deepEqual(result.summary, EMPTY_SUMMARY);
  }
  for (const badProfile of ['other', '', 'LAUNCH_HOOK_OFF', undefined, null]) {
    const result = auditAgentLiveConfig(clone(LAUNCH), badProfile);
    assert.equal(result.ok, false);
    assert.deepEqual(result.violations, ['invalid_config']);
    assert.deepEqual(result.summary, EMPTY_SUMMARY);
  }
});

// ---------------------------------------------------------------------------
// Static source assertions and local CLI smoke tests (no network)
// ---------------------------------------------------------------------------

test('11. audit module is pure erasable TypeScript importing the shared constants only', () => {
  const source = read('supabase/functions/_shared/agent-config-audit.ts');
  assert.match(
    source,
    /import\s*\{\s*CALM_FAILURE_REPLY\s*\}\s*from\s*'\.\/tool-request\.ts'/,
  );
  assert.match(
    source,
    /import\s*\{\s*OUTPUT_VARIABLE_NAMES\s*\}\s*from\s*'\.\/agent-variables\.ts'/,
  );
  for (const forbidden of [
    'node:',
    'process.env',
    'Deno.env',
    'fetch(',
    'console.',
    'enum ',
    'namespace ',
  ]) {
    assert.ok(
      !source.includes(forbidden),
      `agent-config-audit.ts must not contain ${forbidden}`,
    );
  }
  for (const pattern of SECRET_SHAPES) {
    assert.doesNotMatch(source, pattern);
  }
  assert.ok(source.includes('export function auditAgentLiveConfig('));
});

test('12. audit CLI is guarded, env-free, network-free and prints only a safe verdict', () => {
  const source = read('scripts/live-config-audit.ts');
  assert.match(
    source,
    /import\s*\{\s*auditAgentLiveConfig\s*\}\s*from\s*'\.\.\/supabase\/functions\/_shared\/agent-config-audit\.ts'/,
  );
  for (const forbidden of ['process.env', 'fetch(', '.env.local']) {
    assert.ok(!source.includes(forbidden), `live-config-audit.ts must not contain ${forbidden}`);
  }
  for (const pattern of SECRET_SHAPES) {
    assert.doesNotMatch(source, pattern);
  }
  assert.ok(source.includes('import.meta.url'));
  assert.ok(source.includes('fileURLToPath'));
  assert.ok(source.includes('process.argv[1]'));
  assert.ok(source.includes('--config'));
  assert.ok(source.includes('--profile'));
  assert.ok(!source.includes('console.log(parsed'));
  assert.ok(!source.includes('JSON.stringify(parsed'));
  assert.ok(source.includes('export function parseAuditArgs('));
});

test('13. parseAuditArgs validates required flags and names only the offending flag', () => {
  assert.deepEqual(parseAuditArgs(['--config=snapshot.json', '--profile=hook_probe']), {
    config: 'snapshot.json',
    profile: 'hook_probe',
  });
  assert.deepEqual(
    parseAuditArgs(['--profile=launch_hook_off', '--config=/tmp/config.json']),
    { config: '/tmp/config.json', profile: 'launch_hook_off' },
  );

  assert.throws(() => parseAuditArgs(['--profile=launch_hook_off']), /--config/);
  assert.throws(() => parseAuditArgs(['--config=snapshot.json']), /--profile/);
  assert.throws(() => parseAuditArgs(['--config=']), /--config/);
  assert.throws(() => parseAuditArgs(['--profile=']), /--profile/);
  assert.throws(() => parseAuditArgs(['--config']), /--config/);
  assert.throws(
    () => parseAuditArgs(['--config=snapshot.json', '--profile=not_a_profile']),
    (error) => /--profile/.test(error.message) && !error.message.includes('not_a_profile'),
  );
  assert.throws(
    () => parseAuditArgs(['--config=snapshot.json', '--profile=hook_probe', '--bogus=1']),
    /Unknown flag: --bogus/,
  );
  assert.throws(
    () => parseAuditArgs(['--config=snapshot.json', '--profile=hook_probe', 'positional']),
    /Unknown flag/,
  );
  assert.throws(
    () => parseAuditArgs(['--bogus', '--config=snapshot.json']),
    /--bogus/,
  );
});

test('14. CLI smoke test on temp synthetic files exits 0 for the expected launch snapshot and 1 for mutants/missing files', () => {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), 'gsd-04-03-live-config-audit-'));
  try {
    const goodPath = path.join(tmpDir, 'expected-launch.json');
    writeFileSync(goodPath, JSON.stringify(LAUNCH, null, 2), 'utf8');
    const goodRun = spawnSync(
      process.execPath,
      [
        'scripts/live-config-audit.ts',
        `--config=${goodPath}`,
        '--profile=launch_hook_off',
      ],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(goodRun.status, 0, goodRun.stderr);
    const goodLine = goodRun.stdout.trim().split(/\r?\n/).filter(Boolean).pop();
    assert.ok(goodLine, `expected verdict line, got: ${goodRun.stdout}`);
    const goodOut = JSON.parse(goodLine);
    assert.deepEqual(Object.keys(goodOut).sort(), ['ok', 'profile', 'summary', 'violations']);
    assert.equal(goodOut.profile, 'launch_hook_off');
    assert.equal(goodOut.ok, true);
    assert.deepEqual(goodOut.violations, []);
    assert.deepEqual(goodOut.summary.custom_tools, ['create_ticket']);
    assert.ok(!goodRun.stdout.includes('supabase.co'), 'raw config URL must not be echoed');
    assert.ok(!goodRun.stdout.includes('create_ticket_url'), 'raw config values must not be echoed');

    const mutant = clone(LAUNCH);
    mutant.custom_tools.push({ name: 'price_lookup', type: 'api', enabled: true });
    const badPath = path.join(tmpDir, 'mutant.json');
    writeFileSync(badPath, JSON.stringify(mutant, null, 2), 'utf8');
    const badRun = spawnSync(
      process.execPath,
      [
        'scripts/live-config-audit.ts',
        `--config=${badPath}`,
        '--profile=launch_hook_off',
      ],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(badRun.status, 1);
    const badLine = badRun.stdout.trim().split(/\r?\n/).filter(Boolean).pop();
    const badOut = JSON.parse(badLine);
    assert.equal(badOut.ok, false);
    assert.ok(badOut.violations.includes('unexpected_tool:price_lookup'));
    assert.ok(!badRun.stdout.includes('supabase.co'));

    const missingPath = path.join(tmpDir, 'missing.json');
    const missingRun = spawnSync(
      process.execPath,
      [
        'scripts/live-config-audit.ts',
        `--config=${missingPath}`,
        '--profile=launch_hook_off',
      ],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(missingRun.status, 1);
    assert.ok(missingRun.stderr.includes('missing.json'));
    assert.ok(!missingRun.stdout.includes('supabase.co'));

    const invalidPath = path.join(tmpDir, 'invalid.json');
    writeFileSync(invalidPath, '{not json', 'utf8');
    const invalidRun = spawnSync(
      process.execPath,
      [
        'scripts/live-config-audit.ts',
        `--config=${invalidPath}`,
        '--profile=launch_hook_off',
      ],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(invalidRun.status, 1);
    assert.ok(invalidRun.stderr.includes('invalid.json'));
    assert.ok(!invalidRun.stderr.includes('{not json'));

    const badArgsRun = spawnSync(
      process.execPath,
      ['scripts/live-config-audit.ts', `--config=${goodPath}`, '--profile=bad'],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(badArgsRun.status, 1);
    assert.match(badArgsRun.stderr, /--profile/);
    assert.ok(!badArgsRun.stderr.includes('bad\n'));
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('15. output variable contract constant remains the exact 26 names', () => {
  assert.equal(OUTPUT_VARIABLE_NAMES.length, 26);
  assert.equal(OUTPUT_VARIABLE_NAMES[0], 'call_intent');
  assert.equal(OUTPUT_VARIABLE_NAMES[25], 'call_summary');
  assert.ok(!OUTPUT_VARIABLE_NAMES.includes('products_requested'));
});
