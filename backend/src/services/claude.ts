import Anthropic from '@anthropic-ai/sdk';
import { logger } from '../utils/logger';

const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-4-6';
const MAX_RETRIES = 2;

export interface ClaudeMessage {
  system?: string;
  user: string;
}

export async function callClaude(
  message: ClaudeMessage,
  retryCount = 0
): Promise<string> {
  try {
    const response = await client.messages.create({
      model: MODEL,
      max_tokens: 2048,
      system: message.system,
      messages: [{ role: 'user', content: message.user }],
    });

    const content = response.content[0];
    if (content.type === 'text') {
      return content.text;
    }
    throw new Error('Unexpected response type from Claude');
  } catch (error: any) {
    if (retryCount < MAX_RETRIES) {
      logger.warn(`Claude API error, retrying (${retryCount + 1}/${MAX_RETRIES})...`, { error: error.message });
      await sleep(2000 * (retryCount + 1));
      return callClaude(message, retryCount + 1);
    }
    logger.error('Claude API failed after retries:', { error: error.message });
    throw error;
  }
}

export async function callClaudeJSON<T>(message: ClaudeMessage): Promise<T> {
  const raw = await callClaude(message);
  try {
    // extract JSON from response even if wrapped in markdown code blocks
    const jsonMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/) || raw.match(/(\{[\s\S]*\})/);
    const jsonStr = jsonMatch ? jsonMatch[1] : raw;
    return JSON.parse(jsonStr.trim()) as T;
  } catch {
    logger.error('Failed to parse Claude JSON response:', { raw });
    throw new Error('Claude returned invalid JSON: ' + raw.substring(0, 200));
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
