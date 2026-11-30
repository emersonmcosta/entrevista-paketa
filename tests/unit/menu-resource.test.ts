import { expect, it } from 'vitest'
import { readConfig } from '../../src/config'
import { menuTree } from '../../src/resources/menu'

it('serializa vários níveis, irmãos e caracteres especiais', () => {
    expect(menuTree([
        { id: 2, relatedId: 1, name: 'Sub "A"\n' },
        { id: 1, relatedId: null, name: 'A' },
        { id: 3, relatedId: 2, name: 'Neto' },
        { id: 4, relatedId: 1, name: 'Sub B' },
        { id: 5, relatedId: null, name: 'B' },
    ])).toEqual([
        { id: '1', name: 'A', submenus: [
            { id: '2', name: 'Sub "A"\n', submenus: [{ id: '3', name: 'Neto' }] },
            { id: '4', name: 'Sub B' },
        ] },
        { id: '5', name: 'B' },
    ])
})

it('serializa com JSON.stringify uma árvore no maior limite configurável', () => {
    const { MAX_MENU_DEPTH: depth } = readConfig({ MAX_MENU_DEPTH: '1024' })
    const items = Array.from({ length: depth }, (_, index) => ({
        id: index + 1, relatedId: index || null, name: String(index + 1),
    }))
    let [item] = JSON.parse(JSON.stringify(menuTree(items, depth)))
    for (let id = 1; id < depth; id++) {
        expect(item.id).toBe(String(id))
        item = item.submenus[0]
    }
    expect(item).toEqual({ id: String(depth), name: String(depth) })
})

it('rejeita submenus quando o limite é de um nível', () => {
    const items = [
        { id: 1, relatedId: null, name: 'Raiz' },
        { id: 2, relatedId: 1, name: 'Filho' },
    ]
    expect(() => menuTree(items, 1)).toThrow('A árvore de menus excede o limite de 1 nível')
})

it('carrega defaults e valida as variáveis de execução', () => {
    expect(readConfig({})).toMatchObject({ PORT: 8000, MAX_MENU_DEPTH: 256, RATE_LIMIT_MAX: 120, TRUST_PROXY: [] })
    expect(readConfig({ PORT: '9000', TRUST_PROXY: ' 10.1.0.0/24 , loopback, ,' }))
        .toMatchObject({ PORT: 9000, TRUST_PROXY: ['10.1.0.0/24', 'loopback'] })
    expect(() => readConfig({ PORT: '99999', MONGO_URL: 'outro' })).toThrow('PORT, MONGO_URL')
})

it.each(['0', '2.5', '1025', 'inválido'])('rejeita MAX_MENU_DEPTH=%s', value => {
    expect(() => readConfig({ MAX_MENU_DEPTH: value })).toThrow('Configuração inválida em MAX_MENU_DEPTH')
})
