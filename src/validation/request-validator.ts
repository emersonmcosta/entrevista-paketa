import { Request } from 'express'
import { z } from 'zod'
import { HttpError } from '../errors'

export function requestValidator<T extends z.ZodType>(schema: T) {
    return (request: Request): z.output<T> => {
        if (request.body === undefined
            && (request.get('transfer-encoding') || Number(request.get('content-length') ?? 0) > 0)) {
            throw new HttpError(415, 'UNSUPPORTED_BODY', 'Envie o corpo em application/json')
        }
        const result = schema.safeParse({
            body: request.body,
            params: request.params,
            query: request.query,
        })
        if (!result.success) {
            const details = result.error.issues.map(issue => ({
                field: issue.path.join('.'),
                message: issue.message,
            }))
            throw new HttpError(400, 'INVALID_REQUEST', 'Requisição inválida', details)
        }
        return result.data
    }
}
