/**
 * API 边界 Schema 模板（由 Codegen 从 contracts/api/contract.json 生成，版本 2.0.0）
 *
 * 设计铁律：
 *  1. 类型从 OpenAPI 用 `npx openapi-typescript <api.openapi.yaml> -o src/api/__types__/<域>.ts` 生成（纯类型零运行时）。
 *  2. 运行时边界校验使用 zod（npm install zod）：本文件提供统一包络 Schema 生成器与业务异常封装。
 *  3. 字段名遵循契约命名 camelCase，**禁止**做全局 snake_case↔camelCase Map 转换。
 *  4. 生成的具体 Schema 必须通过 `api-boundary-schema.template.ts` 同款规则与 `sdlc-gate lint` 对齐：
 *     - `code`：z.number().int()，值域正则 ^(0|[1-9]\d{5})$（0 为成功，其余为六位正整数）；
 *     - `message`：z.string()；
 *     - `data`：payloadSchema 可空（`z.union([payloadSchema, z.null()])`），禁止 string 充当 data；
 *     - `traceId`：z.string().min(1)（禁止命名为 trace_id/requestId/x-request-id）。
 *
 * 具体接口使用示例（复制到业务请求模块后改两处 Schema 与类型即可）：
 *
 *   import type { operations } from '../__types__/auth';
 *   type FreezeRespData = NonNullable<operations['freezeCard']['responses']['200']['content']['application/json']['data']>;
 *   const freezeDataSchema: z.ZodType<FreezeRespData> = z.object({
 *     cardNo: z.string(),
 *     status: z.enum(['NORMAL', 'FROZEN']),
 *   });
 *   export const freezeCardEnvelope = createEnvelopeSchema(freezeDataSchema);
 *   export type FreezeCardEnvelope = z.infer<typeof freezeCardEnvelope>;
 */
import { z } from 'zod';

/** 契约标准错误码表（与 contracts/api/contract.json errorCode.standardCodes 一致） */
export const SDLC_STANDARD_CODES = {
  [0]: { symbol: 'OK', httpStatus: 200, message: "success" },
  [100001]: { symbol: 'COMMON_INVALID_PARAM', httpStatus: 400, message: "请求参数不合法" },
  [100002]: { symbol: 'COMMON_UNAUTHORIZED', httpStatus: 401, message: "未认证或凭证已过期" },
  [100003]: { symbol: 'COMMON_FORBIDDEN', httpStatus: 403, message: "无操作权限" },
  [100004]: { symbol: 'COMMON_NOT_FOUND', httpStatus: 404, message: "资源不存在" },
  [100005]: { symbol: 'COMMON_CONFLICT', httpStatus: 409, message: "资源状态冲突" },
  [100006]: { symbol: 'COMMON_IDEMPOTENCY_KEY_MISMATCH', httpStatus: 409, message: "幂等键对应的请求参数不一致" },
  [100500]: { symbol: 'COMMON_INTERNAL_ERROR', httpStatus: 500, message: "系统内部错误" },
} as const;

export class SdlcApiError<TCode extends number = number> extends Error {
  readonly code: TCode;
  readonly httpStatus: number;
  readonly traceId: string;
  readonly causePayload?: unknown;

  constructor(params: { code: TCode; message: string; httpStatus: number; traceId: string; causePayload?: unknown }) {
    super(params.message);
    this.name = 'SdlcApiError';
    this.code = params.code;
    this.httpStatus = params.httpStatus;
    this.traceId = params.traceId;
    this.causePayload = params.causePayload;
  }
}

/** 外层包络字段名常量（与契约一一对应） */
export const ENVELOPE_FIELDS = {
  code: "code",
  message: "message",
  data: "data",
  trace: "traceId",
} as const;

/**
 * 为某个接口的 data 载荷创建外层包络 Zod Schema。
 * @param payloadSchema 业务 data Schema（非空对象结构；无数据接口可传 z.record(z.string(), z.unknown()) 或 z.object({})）
 */
export function createEnvelopeSchema<T extends z.ZodTypeAny>(payloadSchema: T) {
  return z.object({
    code: z.number().int().refine(n => n === 0 || /^[1-9]\d{5}$/.test(String(n)), {
      message: 'code 必须为 0 或六位正整数（无前导零、非字符串）',
    }),
    message: z.string(),
    data: z.union([payloadSchema, z.null()]),
    traceId: z.string().min(1),
  });
}

/**
 * 请求模块响应解包唯一入口：校验包络 → 若 code !== 0 抛 SdlcApiError → 返回严格类型 data。
 * 采用 schema.parse 返回类型结构推断（R['data']），与 Zod 版本解耦且类型与运行时完全一致。
 * 不做任何字段重命名或大小写转换。
 */
export function unwrapEnvelope<R extends { code: number; message: string; data: unknown; traceId: string }>(
  schema: { parse(input: unknown): R },
  raw: unknown,
  httpStatus?: number,
): R['data'] {
  const parsed = schema.parse(raw);
  if (parsed.code !== 0) {
    const stdEntry = SDLC_STANDARD_CODES[parsed.code as keyof typeof SDLC_STANDARD_CODES];
    throw new SdlcApiError({
      code: parsed.code,
      message: parsed.message || '业务请求失败',
      httpStatus: httpStatus ?? (stdEntry ? stdEntry.httpStatus : 500),
      traceId: parsed.traceId,
      causePayload: parsed.data,
    });
  }
  return parsed.data;
}
