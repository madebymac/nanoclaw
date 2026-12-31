/**
 * Shared ask_question payload schema + normalization.
 *
 * Producers (host-side approvals, container-side ask_user_question MCP tool)
 * emit an `ask_question` payload. Options may be bare strings for ergonomics,
 * but are normalized here into a consistent shape before delivery, persistence,
 * and rendering.
 */

export interface OptionInput {
  label: string;
  selectedLabel?: string;
  value?: string;
}

export type RawOption = string | OptionInput;

export interface NormalizedOption {
  label: string;
  selectedLabel: string;
  value: string;
}

export function normalizeOption(raw: RawOption): NormalizedOption {
  if (typeof raw === 'string') {
    return { label: raw, selectedLabel: raw, value: raw };
  }
  const label = raw.label;
  return {
    label,
    selectedLabel: raw.selectedLabel ?? label,
    value: raw.value ?? label,
  };
}

export function normalizeOptions(raws: RawOption[]): NormalizedOption[] {
  return raws.map(normalizeOption);
}

export interface AskQuestionPayload {
  type: 'ask_question';
  questionId: string;
  title: string;
  question: string;
  options: NormalizedOption[];
}

/**
 * May a container ask a question under this id? Answers are matched to what
 * they're for by id alone, and approvals share that id space (`appr-…`, `oa-…`,
 * a messaging group's id), so an agent's question must keep to the ids its own
 * tool makes (`msg-…`, container/agent-runner/src/mcp-tools/interactive.ts).
 * Otherwise a harmless-looking card could answer a pending approval.
 */
export function isAgentQuestionId(id: unknown): boolean {
  return typeof id === 'string' && /^msg-[A-Za-z0-9_-]+$/.test(id);
}
