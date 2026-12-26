// Calls Groq exactly like the commentary feature does and shows what happens.
//   npm run ai-check        (uses 3 of your 100 daily requests on the commentary model)
import { createLLM, grounded, COMMENTARY_PROMPT } from '../src/ai.js';

const model = process.env.GROQ_COMMENTARY_MODEL || 'openai/gpt-oss-20b';
const llm = createLLM({ apiKey: process.env.GROQ_API_KEY, model });
const facts = { delivery: '13.5', batter: 'Ishan', bowler: 'Harjit', over: 14, ball: 5, runs: 4, extra: null, wicket: false, score: '142/2', overs: '14.0' };
console.log('Model:', model, '| key set:', !!process.env.GROQ_API_KEY);

for (let i = 1; i <= 3; i++) {
  try {
    const line = (await llm([{ role: 'system', content: COMMENTARY_PROMPT }, { role: 'user', content: JSON.stringify(facts) }], { temperature: 0.7, maxTokens: 250 })).trim();
    console.log(`#${i} line: ${JSON.stringify(line)}`);
    console.log(`#${i} empty: ${!line}   grounded: ${line ? grounded(line, facts) : '-'}`);
  } catch (e) {
    console.log(`#${i} FAILED: ${(e as Error).message}`);
  }
}
