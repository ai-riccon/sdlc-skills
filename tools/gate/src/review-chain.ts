import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { parseDocFromRaw } from './doc-model';
import { verifyApprovalSignature } from './approval-signature';
import { loadActors, isPlaceholderActor } from './rules/role-access';

export const REVIEW_CARD_PAYLOAD_VERSION = 'SDLC-REVIEW-CARD-v1';
export const REVIEW_CARD_SIGNATURE_SCHEMA = 'review-card-signature/v1';

export function safeReviewKey(s: string): string {
  return String(s || 'target').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 120);
}

function sha256File(p: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function normRel(p: string): string {
  return String(p || '').replace(/\\/g, '/');
}

function isInsideDir(dirAbs: string, targetAbs: string): boolean {
  const rel = normRel(path.relative(dirAbs, targetAbs));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel) && rel !== '.';
}

function samePath(a: string, b: string): boolean {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  if (process.platform === 'win32') return ra.toLowerCase() === rb.toLowerCase();
  return ra === rb;
}

function loadJson(abs: string): { ok: true; value: any } | { ok: false; error: string } {
  if (!fs.existsSync(abs)) return { ok: false, error: '不存在' };
  try { return { ok: true, value: JSON.parse(fs.readFileSync(abs, 'utf8')) }; }
  catch (e: any) { return { ok: false, error: `JSON 解析失败：${e.message}` }; }
}

function isRealCalendarDate(s: string): boolean {
  const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function isSignerSameAsAuthor(author: string, signerId: string, signerName: string): boolean {
  const a = String(author || '').trim();
  if (!a) return false;
  const base = a.replace(/\s*\(.*\)\s*/g, '').trim();
  const id = String(signerId || '').trim();
  const name = String(signerName || '').trim();
  return Boolean(
    (name && (name === a || name === base || a.endsWith(`(${name})`))) ||
    (id && (id === a || id === base || a.endsWith(`(${id})`)))
  );
}

export interface ReviewCardPayloadFields {
  file: string;
  target_hash: string;
  card_sha256: string;
  request_id: string;
  round: number;
  prompt_sha256: string;
  result_sha256: string;
  signer_id: string;
  signer_name: string;
  role: string;
  date: string;
}

/** 人类终审卡离线签名规范载荷（SDLC-REVIEW-CARD-v1），逐字段绑定目标/卡/独立评审链/签字人/角色/日期。 */
export function buildReviewCardPayload(opts: ReviewCardPayloadFields): string {
  const file = normRel(String(opts.file || '').trim()).replace(/^\.\//, '');
  return [
    REVIEW_CARD_PAYLOAD_VERSION,
    `file:${file}`,
    `target_hash:${String(opts.target_hash || '').trim()}`,
    `card_sha256:${String(opts.card_sha256 || '').trim().toLowerCase()}`,
    `request_id:${String(opts.request_id || '').trim()}`,
    `round:${Number(opts.round)}`,
    `prompt_sha256:${String(opts.prompt_sha256 || '').trim().toLowerCase()}`,
    `result_sha256:${String(opts.result_sha256 || '').trim().toLowerCase()}`,
    `signer:${String(opts.signer_id || '').trim()}`,
    `signer_name:${String(opts.signer_name || '').trim()}`,
    `role:${String(opts.role || '').trim().toUpperCase()}`,
    `date:${String(opts.date || '').trim()}`,
    '',
  ].join('\n');
}

export function reviewCardPayloadSha256(payload: string): string {
  return crypto.createHash('sha256').update(String(payload || ''), 'utf8').digest('hex');
}

export interface OrchestratedStateCheck {
  ok: boolean;
  rule_id?: string;
  message?: string;
  state?: any;
  cardPath?: string;
  result_sha256?: string;
  payload?: string;
  human_signature?: any;
}

/**
 * 独立评审链完整性校验（review-submit accept → prompt/request/result 哈希绑定 → review-card → 人类签名卡）：
 * 共享给 approve 前的 checkOrchestratedApproval、G5 DELIVERY 门禁、G3/docpack 的 TC 锁定校验与 review-card-payload/sign。
 * 校验项：
 * - state.json 必须位于 .sdlc/reviews/<safeKey>/ 且 target 匹配当前文档；状态属于允许态；
 * - state.accepted.outcome=accept 且 target_hash === 当前内容哈希；
 * - result-rN.json / request-rN.json / prompt-rN.md 均位于该评审目录内，request_id/round/prompt_sha256 互相一致，
 *   prompt 文件实际 sha256 与请求/结果声明一致；
 * - requireCard 时：card_path 必须精确为该评审目录下 review-card.md、card_sha256 与文件匹配、
 *   card_target_hash === 当前内容哈希；
 * - requireHumanCardSignature 时（同时强制 requireCard）：state.human_signature 完整，重建 SDLC-REVIEW-CARD-v1 载荷
 *   （绑定 file/target_hash/card_sha256/request_id/round/prompt_sha256/result_sha256/signer/signer_name/role/date），
 *   签字人必须仍为 actors.yaml 中 active、kind: human、带非占位公钥、角色匹配、非文档作者的真人，且 Ed25519/SSH/GPG 验签通过。
 */
export function validateOrchestratedState(opts: {
  repoRoot: string;
  targetRel: string;
  currentHash: string;
  docCode?: string | null;
  targetType?: string | null;
  allowedStatuses?: string[];
  requireCard?: boolean;
  requireHumanCardSignature?: boolean;
  docAuthor?: string;
}): OrchestratedStateCheck {
  const repoRoot = path.resolve(opts.repoRoot);
  const targetRel = normRel(opts.targetRel);
  const key = safeReviewKey(opts.docCode || path.basename(targetRel, '.md'));
  const keyDir = path.join(repoRoot, '.sdlc', 'reviews', key);
  const stateAbs = path.join(keyDir, 'state.json');
  const stateRes = loadJson(stateAbs);
  if (!stateRes.ok) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `缺少 .sdlc/reviews/${key}/state.json（${stateRes.error}）：严格模式评审链要求 review-self → review-prepare → 独立评审 → review-submit → review-card` };
  }
  const state = stateRes.value;
  if (!state || typeof state !== 'object' || Array.isArray(state)) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `.sdlc/reviews/${key}/state.json 不是 JSON 对象` };
  }
  if (normRel(String(state.target || '')) !== targetRel) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审状态 target=${state.target || '(空)'} 与当前目标 ${targetRel} 不一致` };
  }
  if (opts.targetType && state.target_type && String(state.target_type) !== String(opts.targetType)) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审状态 target_type=${state.target_type} 与当前目标类型 ${opts.targetType} 不一致` };
  }
  const allowedStatuses = (opts.allowedStatuses && opts.allowedStatuses.length) ? opts.allowedStatuses : ['awaiting_human_review'];
  const status = String(state.status || '');
  if (!allowedStatuses.includes(status)) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `当前评审状态=${status || '(空)'}，需要状态 ${allowedStatuses.join('/')}；请完成独立评审与人类终审卡流程` };
  }
  if (state.escalated === true) {
    return { ok: false, rule_id: 'REVIEW-ROUND-LIMIT', message: state.escalation_reason || '评审轮次超限已升级 R2/R10' };
  }
  const accepted = state.accepted;
  if (!accepted || typeof accepted !== 'object' || String(accepted.outcome || '') !== 'accept') {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: '尚无独立评审 accept 结果（state.accepted.outcome 必须为 accept）' };
  }
  if (String(accepted.target_hash || '') !== String(opts.currentHash)) {
    return { ok: false, rule_id: 'REVIEW-RESULT-STALE', message: `REVIEW-RESULT-STALE：独立评审通过哈希=${accepted.target_hash || '(空)'}，当前对象哈希=${opts.currentHash}；目标变更后旧评审失效` };
  }
  const round = Number(accepted.round);
  if (!Number.isInteger(round) || round < 1) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `state.accepted.round 非法：${accepted.round}` };
  }
  const requestId = String(accepted.request_id || '');
  const acceptedPromptSha = String(accepted.prompt_sha256 || '');
  if (!requestId || !acceptedPromptSha) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: 'state.accepted 缺少 request_id / prompt_sha256 绑定' };
  }
  // result-rN.json：必须位于当前评审 key 目录内，computed_outcome=accept 且哈希/请求字段一致
  const resultRel = String(accepted.result_path || '');
  if (!resultRel) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: 'state.accepted 缺少 result_path（需指向 .sdlc/reviews/<key>/result-rN.json）' };
  }
  const resultAbs = path.resolve(repoRoot, resultRel);
  if (!isInsideDir(keyDir, resultAbs)) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `result_path 必须位于 .sdlc/reviews/${key}/ 内：${resultRel}` };
  }
  const resultRes = loadJson(resultAbs);
  if (!resultRes.ok) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审结果文件 ${resultRel} ${resultRes.error}` };
  }
  const result = resultRes.value;
  if (!result || typeof result !== 'object' || String(result.computed_outcome || '') !== 'accept') {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审结果 ${resultRel} 的 computed_outcome=${result?.computed_outcome ?? '(空)'}，非 accept` };
  }
  if (String(result.verdict || '') !== 'accept') {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审结果 ${resultRel} 的 verdict=${result.verdict ?? '(空)'}，非 accept` };
  }
  if (String(result.target_hash || '') !== String(opts.currentHash)) {
    return { ok: false, rule_id: 'REVIEW-RESULT-STALE', message: `REVIEW-RESULT-STALE：评审结果 ${resultRel} 的 target_hash=${result.target_hash || '(空)'} 与当前哈希=${opts.currentHash} 不一致` };
  }
  if (String(result.request_id || '') !== requestId || String(result.prompt_sha256 || '') !== acceptedPromptSha) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审结果 ${resultRel} 的 request_id/prompt_sha256 与 state.accepted 不一致` };
  }
  const resultSha = sha256File(resultAbs);
  // request-rN.json 与 prompt-rN.md：位于同一评审目录，prompt 文件实际哈希必须等于请求/结果声明值
  const reqRelRaw = String(state.request_path || '').trim() || `.sdlc/reviews/${key}/request-r${round}.json`;
  const reqAbs = path.resolve(repoRoot, reqRelRaw);
  if (!isInsideDir(keyDir, reqAbs)) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `request_path 必须位于 .sdlc/reviews/${key}/ 内：${reqRelRaw}` };
  }
  const reqRes = loadJson(reqAbs);
  if (!reqRes.ok) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审请求文件 ${reqRelRaw} ${reqRes.error}` };
  }
  const req = reqRes.value;
  if (String(req.request_id || '') !== requestId || Number(req.round) !== round) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审请求 ${reqRelRaw} 的 request_id/round 与 state.accepted 不一致` };
  }
  if (String(req.target_hash || '') !== String(opts.currentHash)) {
    return { ok: false, rule_id: 'REVIEW-RESULT-STALE', message: `REVIEW-RESULT-STALE：评审请求 ${reqRelRaw} 的 target_hash=${req.target_hash || '(空)'} 与当前哈希=${opts.currentHash} 不一致` };
  }
  if (String(req.prompt_sha256 || '') !== acceptedPromptSha) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审请求 ${reqRelRaw} 的 prompt_sha256 与 state.accepted 不一致` };
  }
  const promptRel = String(req.prompt_path || '');
  if (!promptRel) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审请求 ${reqRelRaw} 缺少 prompt_path` };
  }
  const promptAbs = path.resolve(repoRoot, promptRel);
  if (!isInsideDir(keyDir, promptAbs)) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `prompt_path 必须位于 .sdlc/reviews/${key}/ 内：${promptRel}` };
  }
  if (!fs.existsSync(promptAbs) || !fs.statSync(promptAbs).isFile()) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审 prompt 文件不存在：${promptRel}` };
  }
  const promptSha = sha256File(promptAbs);
  if (promptSha !== acceptedPromptSha) {
    return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `评审 prompt 文件哈希=${promptSha} 与请求/结果声明 prompt_sha256=${acceptedPromptSha} 不一致（prompt 被篡改）` };
  }

  let cardPath: string | undefined;
  if (opts.requireCard || opts.requireHumanCardSignature) {
    const expectedCardAbs = path.join(keyDir, 'review-card.md');
    const cardRel = String(state.card_path || '');
    const cardAbs = cardRel ? path.resolve(repoRoot, cardRel) : '';
    if (!cardRel || !samePath(cardAbs, expectedCardAbs)) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `人类终审卡必须位于 .sdlc/reviews/${key}/review-card.md（当前 card_path=${cardRel || '(空)'}）` };
    }
    if (!fs.existsSync(cardAbs) || !fs.statSync(cardAbs).isFile()) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `人类终审卡不存在：${cardRel}` };
    }
    const declaredCardSha = String(state.card_sha256 || '').trim().toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(declaredCardSha)) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: 'state.card_sha256 缺失或不是合法 SHA-256' };
    }
    const actualCardSha = sha256File(cardAbs);
    if (actualCardSha !== declaredCardSha) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `人类终审卡内容被修改（实际 sha256=${actualCardSha} ≠ state.card_sha256=${declaredCardSha}）` };
    }
    if (String(state.card_target_hash || '') !== String(opts.currentHash)) {
      return { ok: false, rule_id: 'REVIEW-RESULT-STALE', message: `人类终审卡绑定哈希=${state.card_target_hash || '(空)'} 与当前对象哈希=${opts.currentHash} 不一致（目标变更需重新生成终审卡）` };
    }
    cardPath = normRel(path.relative(repoRoot, cardAbs));
  }

  let humanSignature: any = undefined;
  let payloadText: string | undefined;
  if (opts.requireHumanCardSignature) {
    const hs = state.human_signature;
    if (!hs || typeof hs !== 'object' || Array.isArray(hs)) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: '缺少人类签名的终审卡：state.human_signature 不存在（须由非作者人类执行 review-card-payload → 离线签名 → review-card-sign）' };
    }
    if (String(hs.schema_version || '') !== REVIEW_CARD_SIGNATURE_SCHEMA) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `state.human_signature.schema_version 非法：${hs.schema_version || '(空)'}（需 ${REVIEW_CARD_SIGNATURE_SCHEMA}）` };
    }
    const signerId = String(hs.signer_id || '').trim();
    const signerName = String(hs.signer_name || '').trim();
    const role = String(hs.role || '').trim().toUpperCase();
    const date = String(hs.date || '').trim();
    const payloadSha = String(hs.payload_sha256 || '').trim().toLowerCase();
    const signature = String(hs.signature || '').trim();
    if (!signerId || !signerName || !/^R\d{1,2}$/.test(role) || !isRealCalendarDate(date)) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: 'state.human_signature 缺少合法的 signer_id/signer_name/role(R#)/date(YYYY-MM-DD)' };
    }
    if (String(hs.role || '').trim() !== role) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `state.human_signature.role 必须为大写角色代码（实际=${hs.role}）` };
    }
    if (!/^[0-9a-f]{64}$/.test(payloadSha) || !signature) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: 'state.human_signature 缺少 payload_sha256 或 signature' };
    }
    let author = opts.docAuthor !== undefined ? String(opts.docAuthor || '') : '';
    if (opts.docAuthor === undefined) {
      const targetAbs = path.resolve(repoRoot, targetRel);
      try {
        if (fs.existsSync(targetAbs)) {
          author = parseDocFromRaw(targetAbs, fs.readFileSync(targetAbs, 'utf8'), repoRoot, false).author || '';
        }
      } catch { author = ''; }
    }
    if (isSignerSameAsAuthor(author, signerId, signerName)) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `终审卡签字人 ${signerName}（${signerId}）与文档作者 author=${author} 相同：禁止自签` };
    }
    const actors = loadActors(repoRoot);
    const actor = actors.find(a => a.id === signerId);
    if (!actor) {
      return { ok: false, rule_id: 'APPROVAL-SIGNATURE-INVALID', message: `终审卡签字人 ${signerId} 未在 actors.yaml 注册，无法验证签名` };
    }
    if (actor.name !== signerName) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: `终审卡签字人姓名 ${signerName} 与 actors.yaml 登记姓名 ${actor.name} 不一致` };
    }
    if (!actor.active) {
      return { ok: false, rule_id: 'APPROVAL-SIGNATURE-INVALID', message: `终审卡签字人 ${actor.name} 已停用（active=false），签名不可采信` };
    }
    if (actor.kind !== 'human') {
      return { ok: false, rule_id: 'APPROVAL-AGENT-FORBIDDEN', message: `终审卡签字人 ${actor.name} 的 kind=${actor.kind}；必须为 kind: human 自然人` };
    }
    if (!actor.public_key || isPlaceholderActor(actor)) {
      return { ok: false, rule_id: 'APPROVAL-SIGNATURE-INVALID', message: `终审卡签字人 ${actor.name} 未登记非占位 public_key，无法验签` };
    }
    if (!actor.roles.includes(role)) {
      return { ok: false, rule_id: 'APPROVAL-SIGNATURE-INVALID', message: `终审卡签字人 ${actor.name} 未登记角色 ${role}（已登记：${actor.roles.join(', ') || '无'}）` };
    }
    const cardSha = String(state.card_sha256 || '').trim().toLowerCase();
    const rebuilt = buildReviewCardPayload({
      file: targetRel,
      target_hash: String(opts.currentHash),
      card_sha256: cardSha,
      request_id: requestId,
      round,
      prompt_sha256: acceptedPromptSha,
      result_sha256: resultSha,
      signer_id: signerId,
      signer_name: signerName,
      role,
      date,
    });
    if (payloadSha !== reviewCardPayloadSha256(rebuilt)) {
      return { ok: false, rule_id: 'REVIEW-SELF-NOT-INDEPENDENT', message: 'state.human_signature.payload_sha256 与重建的人类终审卡载荷不一致（卡/结果/prompt/目标/签字人/角色/日期被替换或重放）' };
    }
    const v = verifyApprovalSignature({ actorId: actor.id, publicKey: String(actor.public_key), payload: rebuilt, signature });
    if (!v.ok) {
      return { ok: false, rule_id: 'APPROVAL-SIGNATURE-INVALID', message: `人类终审卡签名校验失败：${v.message}` };
    }
    humanSignature = hs;
    payloadText = rebuilt;
  }

  return {
    ok: true,
    state,
    cardPath,
    result_sha256: resultSha,
    ...(humanSignature ? { human_signature: humanSignature, payload: payloadText } : {}),
  };
}
