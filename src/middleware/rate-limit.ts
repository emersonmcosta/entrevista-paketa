import { rateLimit } from 'express-rate-limit'
import { HttpError } from '../errors'
import { errorResource } from '../resources/http'

export function createRateLimiter(windowMs: number, limit: number) {
    return rateLimit({
        windowMs,
        limit,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        handler: (_request, response) => errorResource(
            response,
            new HttpError(429, 'RATE_LIMIT_EXCEEDED', 'Limite de requisições excedido'),
        ),
    })
}
