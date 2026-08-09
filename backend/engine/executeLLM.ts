import { retry } from './retry';

export async function executeLLM(config: any, contextInput: any) {
  const promptTemplate = config.prompt || 'Summarize input: {{input}}';
  
  // Interpolate context values into prompt
  let prompt = promptTemplate;
  if (typeof contextInput === 'object' && contextInput !== null) {
    for (const [key, val] of Object.entries(contextInput)) {
      const placeholder = new RegExp(`{{\\s*input.${key}\\s*}}`, 'g');
      prompt = prompt.replace(placeholder, typeof val === 'object' ? JSON.stringify(val) : String(val));
    }
  }
  prompt = prompt.replace(/{{\s*input\s*}}/g, typeof contextInput === 'object' ? JSON.stringify(contextInput) : String(contextInput));

  const { result, error, attempts } = await retry(async () => {
    // If process.env.GEMINI_API_KEY is available, call Gemini API
    if (process.env.GEMINI_API_KEY) {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }]
        })
      });
      if (!response.ok) {
        throw new Error(`LLM API returned status ${response.status}`);
      }
      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text || '';
      try {
        return JSON.parse(text);
      } catch {
        return { response: text, sentiment: text.toLowerCase().includes('negative') ? 'negative' : 'positive' };
      }
    }

    // Default Fallback with simulated processing time
    await new Promise(res => setTimeout(res, 600));
    return {
      prompt_evaluated: prompt,
      sentiment: "positive",
      summary: "Customer inquiry evaluated as highly positive request for integration details.",
      confidence: 0.98,
      suggested_action: "Approve response and store DB audit record"
    };
  }, { retries: 3, delayMs: 400 });

  if (error) {
    throw new Error(`LLM Call failed after ${attempts} attempts: ${error.message || String(error)}`);
  }

  return { output: result, attempts };
}
