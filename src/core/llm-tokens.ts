export interface ModelBudgetEstimate {
  model: string;
  provider: string;
  estimatedTokens: number;
  contextWindow: number;
  contextUsagePct: number;
  inputCostPer1KCallsUsd: number;
}

export interface LlmTokenAnalysis {
  characters: number;
  bytes: number;
  words: number;
  lines: number;
  estimatedBaseTokens: number;
  codeDensity: 'prose' | 'mixed' | 'code-heavy';
  models: ModelBudgetEstimate[];
}

interface ModelSpec {
  model: string;
  provider: string;
  tokenMultiplier: number;
  contextWindow: number;
  inputUsdPer1M: number;
}

const MODEL_SPECS: ModelSpec[] = [
  { model: 'Claude Sonnet 4', provider: 'Anthropic', tokenMultiplier: 1.04, contextWindow: 200_000, inputUsdPer1M: 3.0 },
  { model: 'Claude Opus 4', provider: 'Anthropic', tokenMultiplier: 1.04, contextWindow: 200_000, inputUsdPer1M: 15.0 },
  { model: 'GPT-4o', provider: 'OpenAI', tokenMultiplier: 0.98, contextWindow: 128_000, inputUsdPer1M: 2.5 },
  { model: 'GPT-4.1 mini', provider: 'OpenAI', tokenMultiplier: 0.98, contextWindow: 1_000_000, inputUsdPer1M: 0.4 },
  { model: 'Gemini 2.5 Pro', provider: 'Google', tokenMultiplier: 1.0, contextWindow: 1_000_000, inputUsdPer1M: 1.25 },
  { model: 'Gemini 2.5 Flash', provider: 'Google', tokenMultiplier: 1.0, contextWindow: 1_000_000, inputUsdPer1M: 0.15 },
  { model: 'Llama 3.3 70B', provider: 'Meta', tokenMultiplier: 1.02, contextWindow: 128_000, inputUsdPer1M: 0.6 },
];

/**
 * Offline BPE-calibrated tokenizer estimator handling English, Arabic/UTF-8, CJK,
 * punctuation runs, numbers, and source code symbols more accurately than chars/4.
 */
export function estimateBpeTokens(text: string): number {
  if (!text) return 0;
  let tokens = 0;
  // Split into coarse BPE-like chunks: ASCII words, digits, non-ASCII runs, whitespace, symbols
  const chunkRe = /[A-Za-z]+|[0-9]{1,3}|[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]|[\u0600-\u06FF]+|\s+|[^\sA-Za-z0-9]/g;
  let m: RegExpExecArray | null;
  while ((m = chunkRe.exec(text)) !== null) {
    const seg = m[0];
    if (/^[A-Za-z]+$/.test(seg)) {
      tokens += seg.length <= 5 ? 1 : Math.ceil(seg.length / 4.2);
    } else if (/^[0-9]+$/.test(seg)) {
      tokens += 1;
    } else if (/^[\u0600-\u06FF]+$/.test(seg)) {
      // Arabic script averages ~1.8 chars/token in modern BPE vocabularies
      tokens += Math.ceil(seg.length / 1.8);
    } else if (/^[\u4E00-\u9FFF\u3040-\u30FF\uAC00-\uD7AF]$/.test(seg)) {
      tokens += 1.1;
    } else if (/^\s+$/.test(seg)) {
      // Single spaces merge with next word; newlines & indentation add tokens
      const newlines = (seg.match(/\n/g) ?? []).length;
      const extraSpaces = Math.max(0, seg.length - newlines - 1);
      tokens += newlines + Math.floor(extraSpaces / 4);
    } else {
      tokens += 1;
    }
  }
  return Math.max(1, Math.round(tokens));
}

export function analyzeLlmText(text: string): LlmTokenAnalysis {
  const characters = text.length;
  const bytes = Buffer.byteLength(text, 'utf8');
  const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const lines = text ? text.replace(/\r\n/g, '\n').split('\n').length : 0;
  const estimatedBaseTokens = estimateBpeTokens(text);

  const symbolCount = (text.match(/[{}()[\];:=<>/*&|]/g) ?? []).length;
  const symbolRatio = characters > 0 ? symbolCount / characters : 0;
  const codeDensity: LlmTokenAnalysis['codeDensity'] =
    symbolRatio > 0.1 ? 'code-heavy' : symbolRatio > 0.035 ? 'mixed' : 'prose';

  const models: ModelBudgetEstimate[] = MODEL_SPECS.map((spec) => {
    const est = Math.round(estimatedBaseTokens * spec.tokenMultiplier);
    const contextUsagePct = Math.round((est / spec.contextWindow) * 10000) / 100;
    const inputCostPer1KCallsUsd = Math.round(((est * 1000) / 1_000_000) * spec.inputUsdPer1M * 10000) / 10000;
    return {
      model: spec.model,
      provider: spec.provider,
      estimatedTokens: est,
      contextWindow: spec.contextWindow,
      contextUsagePct,
      inputCostPer1KCallsUsd,
    };
  });

  return {
    characters,
    bytes,
    words,
    lines,
    estimatedBaseTokens,
    codeDensity,
    models,
  };
}

export interface CompactResult {
  compacted: string;
  originalTokens: number;
  compactedTokens: number;
  tokensSaved: number;
  savingsPct: number;
}

/**
 * Compacts prompt/code context by removing trailing whitespace, collapsing blank lines,
 * and optionally stripping single-line // comments and minifying JSON blocks.
 */
export function compactContextText(
  input: string,
  options: { stripLineComments?: boolean; minifyJson?: boolean } = {},
): CompactResult {
  const originalTokens = estimateBpeTokens(input);
  let out = input.replace(/\r\n/g, '\n');

  if (options.minifyJson) {
    try {
      const parsed: unknown = JSON.parse(out);
      out = JSON.stringify(parsed);
    } catch {
      // Not pure JSON; continue with text compaction
    }
  }

  const rawLines = out.split('\n').map((line) => {
    const cleaned = line.trimEnd();
    if (options.stripLineComments && /^\s*\/\//.test(cleaned)) {
      return '';
    }
    return cleaned;
  });

  // Only scale indentation when EVERY indented line is a clean multiple of 4 spaces
  // so 2-space Python/YAML nesting levels are NEVER merged into the same level!
  const indentLengths = rawLines
    .map((l) => (/^( +)\S/.exec(l)?.[1]?.length ?? 0))
    .filter((n) => n > 0);
  const canHalve4SpaceIndent = indentLengths.length > 0 && indentLengths.every((n) => n % 4 === 0);

  const lines = canHalve4SpaceIndent
    ? rawLines.map((line) => {
        const m = /^( +)/.exec(line);
        if (!m) return line;
        return ' '.repeat(m[1]!.length / 2) + line.slice(m[1]!.length);
      })
    : rawLines;

  // Collapse consecutive empty lines
  const collapsed: string[] = [];
  let prevEmpty = false;
  for (const l of lines) {
    const empty = l.trim() === '';
    if (empty && prevEmpty) continue;
    collapsed.push(l);
    prevEmpty = empty;
  }

  const compacted = collapsed.join('\n').trim();
  const compactedTokens = estimateBpeTokens(compacted);
  const tokensSaved = Math.max(0, originalTokens - compactedTokens);
  const savingsPct = originalTokens > 0 ? Math.round((tokensSaved / originalTokens) * 1000) / 10 : 0;

  return { compacted, originalTokens, compactedTokens, tokensSaved, savingsPct };
}
