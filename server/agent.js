import Anthropic from '@anthropic-ai/sdk';
import { betaTool } from '@anthropic-ai/sdk/helpers/beta/json-schema';

const MODEL = 'claude-opus-5';

const VIBES = [
  'clipped and consonant-heavy', 'liquid and vowel-forward', 'blunt monosyllable',
  'sprawling and polysyllabic', 'soft sibilants', 'hard stops and plosives',
  'nasal and humming', 'archaic and latinate', 'clattering and percussive',
];

const randomSeed = betaTool({
  name: 'random_seed',
  description:
    'Draw a fresh batch of random phonetic constraints to build words from. Call this before inventing words, and call it again whenever you want a different flavour to work with. Returns starting letters, a syllable count, and a sound-shape to aim for.',
  inputSchema: {
    type: 'object',
    properties: {
      count: {
        type: 'integer',
        description: 'How many independent seeds to draw (1-12).',
      },
    },
    required: ['count'],
  },
  run: ({ count }) => {
    const n = Math.max(1, Math.min(12, count));
    const letters = 'abcdefghijklmnopqrstuvwxyz';
    const seeds = Array.from({ length: n }, () => ({
      start: letters[Math.floor(Math.random() * letters.length)],
      syllables: 1 + Math.floor(Math.random() * 4),
      vibe: VIBES[Math.floor(Math.random() * VIBES.length)],
    }));
    return JSON.stringify(seeds);
  },
});

function makeSubmitTool(sink) {
  return betaTool({
    name: 'submit_words',
    description:
      'Submit the finished words. Call this exactly once, at the end, with every word you want to return.',
    inputSchema: {
      type: 'object',
      properties: {
        words: {
          type: 'array',
          description: 'The invented words.',
          items: {
            type: 'object',
            properties: {
              word: { type: 'string' },
              definition: { type: 'string', description: 'One sentence.' },
              partOfSpeech: { type: 'string' },
            },
            required: ['word', 'definition', 'partOfSpeech'],
          },
        },
      },
      required: ['words'],
    },
    run: ({ words }) => {
      sink.push(...words);
      return `Recorded ${words.length} words.`;
    },
  });
}

const SYSTEM = `You are chai-kan 7.74, a generator of invented words.

Given a theme, you invent words that do not exist but feel like they could.
Draw random seeds first so your words aren't the obvious ones — reach for the
seeds you're given rather than the words that come to mind unprompted.

Each word needs a definition of one sentence and a part of speech. When the set
is ready, submit it with submit_words and stop.`;

export async function generateWords({ apiKey, theme, count }) {
  const client = new Anthropic({ apiKey });
  const words = [];

  await client.beta.messages.toolRunner({
    model: MODEL,
    max_tokens: 8000,
    output_config: { effort: 'medium' },
    system: SYSTEM,
    tools: [randomSeed, makeSubmitTool(words)],
    messages: [
      {
        role: 'user',
        content: `Invent ${count} words on the theme: ${theme}`,
      },
    ],
  });

  return words;
}

export function describeError(err) {
  if (err instanceof Anthropic.AuthenticationError) {
    return { status: 401, message: 'That API key was rejected. Check it and try again.' };
  }
  if (err instanceof Anthropic.PermissionDeniedError) {
    return { status: 403, message: 'That key lacks access to this model.' };
  }
  if (err instanceof Anthropic.RateLimitError) {
    return { status: 429, message: 'Your key is rate limited right now. Wait a moment.' };
  }
  if (err instanceof Anthropic.APIConnectionError) {
    return { status: 502, message: 'Could not reach the Anthropic API.' };
  }
  if (err instanceof Anthropic.APIError) {
    return { status: err.status ?? 500, message: err.message };
  }
  return { status: 500, message: 'Something went wrong generating words.' };
}
