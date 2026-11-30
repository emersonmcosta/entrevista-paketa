import express, { RequestHandler } from 'express'
import helmet from 'helmet'
import { unavailable } from './errors'
import { errorHandler, notFound } from './middleware/error-handler'
import type { RecordHttpRequest } from './observability/datadog'
import { healthResource } from './resources/http'
import { createMenuRouter } from './routes/menu'
import { createMenuService, defaultMaxMenuDepth, MenuRepository } from './services/menu'
import { validateEmptyRequest } from './validation/menu'

interface AppDependencies {
    repository: MenuRepository
    maxMenuDepth?: number
    rateLimiter: RequestHandler
    checkDatabase: () => Promise<void>
    trustProxy?: string[]
    recordHttpRequest?: RecordHttpRequest
}

export function createApp({ repository, maxMenuDepth = defaultMaxMenuDepth, rateLimiter, checkDatabase, trustProxy, recordHttpRequest }: AppDependencies) {
    const app = express()
    app.disable('x-powered-by')
    app.disable('etag')
    if (trustProxy?.length) app.set('trust proxy', trustProxy)
    app.use(helmet())
    app.use((_request, response, next) => {
        response.set('Cache-Control', 'no-store')
        next()
    })
    const parseJson = express.json({ limit: '16kb', inflate: false })

    app.get('/health/live', parseJson, (request, response) => {
        validateEmptyRequest(request)
        return healthResource(response)
    })
    app.get('/health/ready', parseJson, async (request, response) => {
        validateEmptyRequest(request)
        try {
            await checkDatabase()
        } catch {
            throw unavailable()
        }
        return healthResource(response)
    })
    const menuPath = '/api/v1/menu'
    if (recordHttpRequest) {
        app.use(menuPath, (request, response, next) => {
            const startedAt = performance.now()
            response.once('finish', () => {
                const matchedPath: unknown = request.route?.path
                const route = typeof matchedPath === 'string' && matchedPath !== '/' ? menuPath + matchedPath : menuPath
                recordHttpRequest({
                    method: request.method,
                    route,
                    statusCode: response.statusCode,
                    durationMs: performance.now() - startedAt,
                })
            })
            next()
        })
    }
    app.use(menuPath, rateLimiter, parseJson, createMenuRouter(createMenuService(repository), maxMenuDepth))
    app.use(notFound)
    app.use(errorHandler)
    return app
}
