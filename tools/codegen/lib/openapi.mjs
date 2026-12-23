// Build canonical OpenAPI 3.1 baseline and envelope JSON Schema from contracts/api/contract.json.
// Zero hand-written version strings, field names, header names or error codes: all pulled from contract.

export function buildEnvelopeSchema(api) {
  const fields = {};
  const required = [];
  for (const f of api.envelope.fields) {
    required.push(f.name);
    if (f.name === 'data') {
      fields[f.name] = {
        description: f.description,
        oneOf: [{ type: 'object' }, { type: 'null' }],
      };
    } else {
      fields[f.name] = { type: f.type, description: f.description, example: f.example };
    }
  }
  return { type: 'object', required, properties: fields };
}

function withCodeValue(baseSchema, codeValue) {
  const s = JSON.parse(JSON.stringify(baseSchema));
  s.properties.code = { type: 'integer', description: '业务结果码（六位正整数 MMNNNN）', enum: [codeValue], example: codeValue };
  return s;
}

function jsonContent(schema) {
  return { 'application/json': { schema } };
}

export function buildOpenApiSkeleton(api, meta) {
  const env = buildEnvelopeSchema(api);
  const std = Object.fromEntries(api.errorCode.standardCodes.map((c) => [c.symbol, c]));

  const stdByHttp = (status) => api.errorCode.standardCodes.find((c) => c.httpStatus === status);

  const errorResponse = (httpCode) => {
    const c = stdByHttp(httpCode);
    const descMap = {
      400: '请求参数校验失败',
      401: '未认证或登录凭证已过期',
      403: '已认证但无当前资源操作权限',
      404: '目标资源不存在',
      409: '资源状态冲突或幂等键对应请求内容不一致',
      500: '服务内部未预期异常',
    };
    return {
      description: descMap[httpCode] || `HTTP ${httpCode} 失败响应`,
      content: jsonContent(c ? withCodeValue(env, c.code) : env),
    };
  };

  const successResponse = (dataExample, desc = '处理完成，返回统一响应包络') => ({
    description: desc,
    headers: {
      [api.idempotency.replayHeader]: {
        description: `幂等重放标记：命中首次成功请求重放时返回字符串 ${api.idempotency.replayHeaderValue}`,
        schema: { type: 'string' },
      },
    },
    content: jsonContent({
      ...env,
      properties: { ...env.properties, data: { description: '业务数据载荷', type: ['object', 'null'], example: dataExample } },
    }),
  });

  return {
    openapi: api.openApiVersion,
    info: {
      title: 'SDLC 统一接口契约骨架',
      version: meta.packVersion,
      description: `由 contracts/api/contract.json 自动生成（契约版本 ${meta.packVersion}）。命名规范 ${api.namingConvention}，业务错误码规范：${api.errorCode.scheme}`,
      'x-envelope-fields': api.envelope.fields.map((f) => f.name),
      'x-forbidden-aliases': api.envelope.forbiddenAliases,
    },
    paths: {
      '/v1/cards/freeze': {
        post: {
          operationId: 'freezeCard',
          summary: '冻结指定卡片',
          tags: ['card'],
          'x-error-codes': [std.COMMON_INVALID_PARAM.code, std.COMMON_FORBIDDEN.code, std.COMMON_CONFLICT.code],
          parameters: [
            {
              name: api.idempotency.headerName,
              in: api.idempotency.headerParamIn,
              required: true,
              description: '幂等键（UUID 或业务唯一请求号），仅在请求头传递',
              schema: { type: 'string', minLength: 8, maxLength: 64 },
            },
          ],
          requestBody: {
            required: true,
            content: jsonContent({
              type: 'object',
              required: ['cardNo'],
              properties: {
                cardNo: { type: 'string', description: '卡片编号（驼峰字段）', example: '6222000000000001' },
                reason: { type: 'string', description: '冻结原因说明', example: '持卡人挂失申请' },
              },
            }),
          },
          responses: {
            '200': successResponse({ cardNo: '6222000000000001', status: 'FROZEN' }),
            '400': errorResponse(400),
            '401': errorResponse(401),
            '403': errorResponse(403),
            '409': errorResponse(409),
            '500': errorResponse(500),
          },
        },
      },
      '/v1/cards/{cardNo}': {
        get: {
          operationId: 'getCardByNo',
          summary: '查询卡片当前状态',
          tags: ['card'],
          parameters: [
            { name: 'cardNo', in: 'path', required: true, description: '路径中的卡片编号', schema: { type: 'string' } },
          ],
          responses: {
            '200': successResponse({ cardNo: '6222000000000001', status: 'ACTIVE' }),
            '401': errorResponse(401),
            '404': errorResponse(404),
          },
        },
      },
      '/v1/auth/captcha': {
        post: {
          operationId: 'sendCaptcha',
          summary: '发送登录图形/短信验证码（非资金变更，豁免幂等键）',
          tags: ['auth'],
          'x-idempotent': false,
          'x-error-codes': [std.COMMON_INVALID_PARAM.code],
          requestBody: {
            required: true,
            content: jsonContent({
              type: 'object',
              required: ['mobile'],
              properties: {
                mobile: { type: 'string', description: '接收验证码的手机号', example: '13800000000' },
              },
            }),
          },
          responses: {
            '200': successResponse({ sent: true, cooldownSeconds: 60 }),
            '400': errorResponse(400),
          },
        },
      },
    },
  };
}

export function buildEnvelopeJsonSchema(api) {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title: 'SDLC API Response Envelope',
    $comment: 'Generated from contracts/api/contract.json by tools/codegen/generate.mjs; do not edit by hand.',
    ...buildEnvelopeSchema(api),
  };
}
