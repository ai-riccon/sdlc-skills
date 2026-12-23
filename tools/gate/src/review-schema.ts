export const REVIEW_RESULT_SCHEMA = {
  $id: 'https://sdlc-skills.local/schemas/review-result.schema.json',
  type: 'object',
  required: ['review_id', 'target_code', 'target_content_sha256', 'review_mode', 'reviewer_agent_model', 'items'],
  additionalProperties: false,
  properties: {
    review_id: { type: 'string', minLength: 1 },
    target_code: { type: 'string', minLength: 1 },
    target_content_sha256: { type: 'string', pattern: '^(sha256:)?[0-9a-f]{64}$' },
    review_mode: { enum: ['independent', 'self-review'] },
    reviewer_agent_model: { type: 'string', minLength: 1 },
    reviewed_rubrics: {
      type: 'array',
      items: { type: 'string', minLength: 1 },
      uniqueItems: true,
    },
    exception_ids: {
      type: 'array',
      items: { type: 'string', pattern: '^EX-\\d{4}-\\d{3}$' },
      uniqueItems: true,
    },
    verdict_summary: { enum: ['pass', 'fail'] },
    items: {
      type: 'array',
      items: {
        type: 'object',
        required: ['rule_id', 'subject_id', 'verdict', 'evidence', 'reason', 'severity'],
        additionalProperties: false,
        properties: {
          rule_id: { type: 'string', minLength: 1 },
          subject_id: { type: 'string', minLength: 1 },
          verdict: { enum: ['pass', 'fail', 'unknown'] },
          evidence: {
            type: 'array',
            items: {
              type: 'object',
              required: ['file', 'anchor'],
              additionalProperties: false,
              properties: {
                file: { type: 'string', minLength: 1 },
                anchor: { type: 'string' },
              },
            },
          },
          reason: { type: 'string', minLength: 1 },
          severity: { enum: ['P0', 'P1', 'P2'] },
          exception_id: { type: 'string', pattern: '^EX-\\d{4}-\\d{3}$' },
        },
      },
    },
  },
} as const;
