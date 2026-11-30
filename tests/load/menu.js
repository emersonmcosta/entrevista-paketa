import { check, fail, sleep } from 'k6'
import http from 'k6/http'

const endpoint = `${__ENV.BASE_URL || 'http://127.0.0.1:8000'}/api/v1/menu`
const vus = Number(__ENV.VUS || 500)
const ramp = __ENV.RAMP_DURATION || '45s'
const hold = __ENV.HOLD_DURATION || '45s'
const readScenario = '{scenario:menu_read}'

export const options = {
    scenarios: {
        menu_read: {
            executor: 'ramping-vus',
            startVUs: 1,
            stages: [
                { duration: ramp, target: vus },
                { duration: hold, target: vus },
                { duration: '10s', target: 0 },
            ],
        },
    },
    thresholds: {
        [`http_req_failed${readScenario}`]: ['rate<0.01'],
        [`http_req_duration${readScenario}`]: ['p(95)<500', 'p(99)<1000'],
        [`checks${readScenario}`]: ['rate>0.99'],
    },
}

function addItem(body) {
    const response = http.post(endpoint, JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
    })
    if (response.status !== 201) fail(`Não foi possível preparar o menu (${response.status})`)
    return response.json('id')
}

export function setup() {
    const roots = []
    const prefix = `k6 ${Date.now()}`
    try {
        for (let index = 0; index < 25; index++) {
            const root = addItem({ name: `${prefix} raiz ${index}` })
            roots.push(root)
            const child = addItem({ name: `${prefix} submenu ${index}`, relatedId: root })
            addItem({ name: `${prefix} folha ${index}`, relatedId: child })
        }
        const after = Number(roots[0]) - 1
        return { roots, query: `?limit=10${after > 0 ? `&cursor=${after}` : ''}` }
    } catch (error) {
        teardown({ roots })
        throw error
    }
}

export default function ({ query }) {
    const result = http.get(`${endpoint}${query}`, { tags: { name: 'GET menu paginado' }, timeout: '5s' })
    check(result, { 'HTTP 200 e lista de menus': response => response.status === 200 && Array.isArray(response.json()) })
    sleep(1)
}

export function teardown({ roots }) {
    for (const id of roots) {
        const result = http.del(`${endpoint}/${id}`)
        if (result.status !== 200 && result.status !== 404) fail(`Falha ao excluir menu de teste (${result.status})`)
    }
}
