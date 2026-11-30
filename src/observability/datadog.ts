import { StatsD } from 'hot-shots'

interface HttpRequestMetric {
    method: string
    route: string
    statusCode: number
    durationMs: number
}

export type RecordHttpRequest = (metric: HttpRequestMetric) => void

export function createDatadogHttpMetrics(host: string, environment: string) {
    const client = new StatsD({
        host,
        port: 8125,
        protocol: 'udp',
        globalTags: { service: 'menu-api', env: environment },
        includeDataDogTags: false,
        includeDatadogTelemetry: false,
        errorHandler: () => {},
    })

    return {
        record({ method, route, statusCode, durationMs }: HttpRequestMetric) {
            const tags = { method, route, status_code: String(statusCode) }
            client.increment('menu_api.http.requests', tags)
            client.distribution('menu_api.http.duration_ms', durationMs, tags)
        },
        close: () => new Promise<void>(resolve => client.close(() => resolve())),
    }
}
