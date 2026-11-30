import { createServer } from 'node:http'
import { promisify } from 'node:util'
import mongoose from 'mongoose'
import { createApp } from './app'
import { readConfig } from './config'
import { createRateLimiter } from './middleware/rate-limit'
import { createDatadogHttpMetrics } from './observability/datadog'
import { createMongoMenuRepository } from './repositories/mongo-menu'

async function main() {
    const config = readConfig(process.env)
    const connection = mongoose.createConnection(config.MONGO_URL, {
        bufferCommands: false,
        maxPoolSize: config.MONGO_MAX_POOL_SIZE,
        serverSelectionTimeoutMS: 2_000,
        waitQueueTimeoutMS: 2_000,
        socketTimeoutMS: 10_000,
    })
    let metrics: ReturnType<typeof createDatadogHttpMetrics> | undefined
    async function closeDependencies() {
        await Promise.all([connection.close(), metrics?.close()])
    }

    try {
        await connection.asPromise()
        const repository = await createMongoMenuRepository(connection, config.MAX_MENU_DEPTH)
        if (config.DD_AGENT_HOST) metrics = createDatadogHttpMetrics(config.DD_AGENT_HOST, config.DD_ENV)
        const app = createApp({
            repository,
            maxMenuDepth: config.MAX_MENU_DEPTH,
            rateLimiter: createRateLimiter(config.RATE_LIMIT_WINDOW_MS, config.RATE_LIMIT_MAX),
            trustProxy: config.TRUST_PROXY,
            recordHttpRequest: metrics?.record,
            checkDatabase: async () => {
                if (!connection.db) throw new Error('Banco desconectado')
                await connection.db.command({ ping: 1 }, { timeoutMS: 1_000 })
            },
        })
        const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, app)
        await new Promise<void>((resolve, reject) => {
            server.once('error', reject)
            server.listen(config.PORT, config.HOST, () => {
                server.off('error', reject)
                resolve()
            })
        })
        let shuttingDown = false
        async function shutdown() {
            if (shuttingDown) return
            shuttingDown = true
            const deadline = setTimeout(() => {
                console.error('Prazo excedido ao encerrar a API')
                process.exit(1)
            }, 9_000)
            try {
                await promisify(server.close.bind(server))().finally(closeDependencies)
                clearTimeout(deadline)
            } catch (error) {
                console.error('Falha ao encerrar a API', error instanceof Error ? error.name : typeof error)
                process.exitCode = 1
                deadline.unref()
            }
        }
        process.on('SIGTERM', shutdown)
        process.on('SIGINT', shutdown)
        console.info(`API de menu ouvindo em ${config.HOST}:${config.PORT}`)
    } catch (error) {
        await closeDependencies()
        throw error
    }
}

main().catch(error => {
    console.error('Falha ao iniciar a API', error instanceof Error ? error.name : typeof error)
    process.exitCode = 1
})
