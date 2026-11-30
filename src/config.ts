import { z } from 'zod'
import { defaultMaxMenuDepth } from './services/menu'

const positiveInteger = z.coerce.number().int().positive()
const environment = z.object({
    HOST: z.string().min(1).default('0.0.0.0'),
    PORT: positiveInteger.max(65_535).default(8000),
    MONGO_URL: z.string().regex(/^mongodb(?:\+srv)?:\/\//).default('mongodb://localhost:27017/menu?replicaSet=rs0'),
    MONGO_MAX_POOL_SIZE: positiveInteger.default(50),
    MAX_MENU_DEPTH: positiveInteger.max(1_024).default(defaultMaxMenuDepth),
    RATE_LIMIT_WINDOW_MS: positiveInteger.max(2_147_483_647).default(60_000),
    RATE_LIMIT_MAX: positiveInteger.default(120),
    TRUST_PROXY: z.string().default('').transform(value => value.split(',').map(part => part.trim()).filter(Boolean)),
    DD_AGENT_HOST: z.string().trim().default(''),
    DD_ENV: z.string().regex(/^[a-z][a-z0-9_.-]{0,79}$/i).default('local'),
})

export function readConfig(env: NodeJS.ProcessEnv) {
    const result = environment.safeParse(env)
    if (!result.success) {
        const fields = result.error.issues.map(issue => issue.path.join('.')).join(', ')
        throw new Error(`Configuração inválida em ${fields}`)
    }
    return result.data
}
