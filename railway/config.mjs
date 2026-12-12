// Writes OpenMAIC's model configuration (openmaic.yml) from the service's variables.
//
//   node config.mjs OUT_FILE
//
// Since 1.6.0 OpenMAIC reads providers only from openmaic.yml or from the web app's
// Model Settings; the old *_API_KEY variables alone do nothing. This turns the keys a
// deployer set on Railway into providers, so a key in the Variables tab just works.
//
// Exit codes: 0 file written, 1 no key set (nothing written: the web app's own setup
// asks for a provider), 3 a variable is wrong (the message says which).
//
// Keys and base URLs are written as ${VAR} references, never as values: OpenMAIC reads
// them from the environment, so the file holds no secret.
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const out = process.argv[2];
const env = process.env;
const fail = (msg) => {
  console.log(msg);
  process.exit(3);
};
const write = (text) => {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, text, { mode: 0o644 });
};

// A whole configuration of the deployer's own, used as is.
if (env.OPENMAIC_CONFIG_YAML?.trim()) {
  write(env.OPENMAIC_CONFIG_YAML.endsWith('\n') ? env.OPENMAIC_CONFIG_YAML : `${env.OPENMAIC_CONFIG_YAML}\n`);
  console.log('Model configuration: OPENMAIC_CONFIG_YAML, used as is.');
  process.exit(0);
}

// Providers the template knows, in the order the default model is chosen from.
// `models` is what the model picker offers (OpenMAIC only lets the server key pay for
// models listed here or named by a slot); <ID>_MODELS replaces the list.
const KNOWN = [
  {
    id: 'openrouter',
    key: 'OPENROUTER_API_KEY',
    base: 'OPENROUTER_BASE_URL',
    models: ['deepseek/deepseek-v4-flash', 'deepseek/deepseek-v4-pro', 'google/gemini-3.5-flash', 'openai/gpt-5.4-mini', 'anthropic/claude-sonnet-4.6'],
  },
  { id: 'openai', key: 'OPENAI_API_KEY', base: 'OPENAI_BASE_URL', models: ['gpt-5.4-mini', 'gpt-5.5', 'gpt-5.4'] },
  { id: 'anthropic', key: 'ANTHROPIC_API_KEY', base: 'ANTHROPIC_BASE_URL', models: ['claude-sonnet-4-6', 'claude-haiku-4-5', 'claude-opus-4-7'] },
  { id: 'google', key: 'GOOGLE_API_KEY', base: 'GOOGLE_BASE_URL', models: ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview'] },
  { id: 'deepseek', key: 'DEEPSEEK_API_KEY', base: 'DEEPSEEK_BASE_URL', models: ['deepseek-flash', 'deepseek-v4-pro'] },
];

const list = (v) =>
  (v || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const providers = [];
for (const p of KNOWN) {
  if (!env[p.key]?.trim()) continue;
  let preset = p.id;
  let models = list(env[`${p.id.toUpperCase()}_MODELS`]);
  const base = env[p.base]?.trim();
  if (base) {
    if (!/^https?:\/\/[^\s]+$/.test(base)) fail(`${p.base} must be a URL starting with https:// (it is set to "${base}").`);
    // A non-OpenAI server behind OPENAI_BASE_URL speaks the plain chat API.
    if (p.id === 'openai' && !/^https:\/\/api\.openai\.com(\/|$)/.test(base)) {
      preset = 'openai-compatible';
      if (!models.length && !env.LLM_MODEL?.trim())
        fail('OPENAI_BASE_URL points at another OpenAI-compatible server, so OpenMAIC needs to know its model names: set OPENAI_MODELS (comma-separated) or LLM_MODEL.');
    }
  }
  if (!models.length && preset === p.id) models = [...p.models];
  providers.push({ ...p, preset, models, baseRef: base ? p.base : null });
}

if (!providers.length) {
  if (env.LLM_MODEL?.trim())
    fail(`LLM_MODEL is set to "${env.LLM_MODEL.trim()}", but no provider key is: set OPENROUTER_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_API_KEY or DEEPSEEK_API_KEY too.`);
  process.exit(1);
}

// LLM_MODEL: "provider:model" (provider = openrouter, openai, anthropic, google or
// deepseek), or a bare model id of the first provider that has a key.
let slot;
const wanted = env.LLM_MODEL?.trim();
if (wanted) {
  const i = wanted.indexOf(':');
  const prefix = i > 0 ? wanted.slice(0, i) : '';
  const known = KNOWN.find((p) => p.id === prefix);
  if (known) {
    const p = providers.find((x) => x.id === prefix);
    if (!p) fail(`LLM_MODEL uses the provider "${prefix}", but ${known.key} is not set.`);
    if (!wanted.slice(i + 1).trim()) fail(`LLM_MODEL "${wanted}" names no model after the colon.`);
    slot = { provider: p, model: wanted.slice(i + 1).trim() };
  } else {
    slot = { provider: providers[0], model: wanted };
  }
} else {
  const p = providers[0];
  if (!p.models.length) fail(`Set LLM_MODEL (or ${p.id.toUpperCase()}_MODELS) to the model OpenMAIC should use.`);
  slot = { provider: p, model: p.models[0] };
}
if (!slot.provider.models.includes(slot.model)) slot.provider.models.unshift(slot.model);

const q = (s) => JSON.stringify(s); // a double-quoted YAML string
let yml = '# Written by the Railway template on every start from the service variables.\n';
yml += '# Edit the variables, not this file. OPENMAIC_CONFIG_YAML replaces it entirely.\n';
yml += 'providers:\n';
for (const p of providers) {
  yml += `  ${p.id}:\n    preset: ${p.preset}\n    apiKey: ${q('${' + p.key + '}')}\n`;
  if (p.baseRef) yml += `    baseUrl: ${q('${' + p.baseRef + '}')}\n`;
  yml += `    models: [${p.models.map(q).join(', ')}]\n`;
}
yml += 'slots:\n';
yml += `  llm: ${q(`${slot.provider.id}:${slot.model}`)}\n`;
write(yml);
console.log(
  `Model configuration: ${providers.map((p) => p.id).join(', ')}; default model ${slot.provider.id}:${slot.model}.`,
);
