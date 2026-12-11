import { HttpError } from './http.js';

export const OLLAMA_MODEL = 'qwen3:4b-instruct';
export const VISION_MODEL = 'qwen3-vl:4b-instruct';

export async function ollamaChat({
  model = OLLAMA_MODEL,
  messages,
  tools,
  format,
  options = {},
  keepAlive,
}) {
  let response;

  try {
    response = await fetch(
      'http://127.0.0.1:11434/api/chat',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model,
          messages,
          ...(tools ? { tools } : {}),
          ...(format ? { format } : {}),
          stream: false,
          ...(keepAlive !== undefined ? { keep_alive: keepAlive } : {}),
          options: {
            temperature: 0.1,
            num_ctx: 8192,
            num_predict: 2048,
            ...options
          }
        }),
        signal: AbortSignal.timeout(180000)
      }
    );
  } catch (e) {
    throw new HttpError(
      503,
      'Could not connect to local Ollama.',
      'connection'
    );
  }

  if (!response.ok) {
    throw new HttpError(
      502,
      `Ollama error: ${response.status}`,
      'ollama_error'
    );
  }

  const data = await response.json();

  return {
    message: data.message,
    done_reason: data.done_reason,
    usage: {
      input_tokens: data.prompt_eval_count || 0,
      output_tokens: data.eval_count || 0,
      cost_usd: 0
    }
  };
}
