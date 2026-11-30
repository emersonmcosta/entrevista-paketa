import { Connection, mongo } from 'mongoose'
import { HttpError } from '../errors'
import { createMenuModels, MenuDocument } from '../models/menu'
import { CreateMenu, defaultMaxMenuDepth, maxMenuResponseItems, menuDepthExceeded, MenuRepository, Page } from '../services/menu'

const menuFields = { _id: 1, name: 1, relatedId: 1 }

function assertMenuResultFits(itemCount: number) {
    if (itemCount > maxMenuResponseItems) {
        throw new HttpError(409, 'MENU_RESULT_TOO_LARGE', 'O resultado excede 10.000 itens. Use a paginação ou reduza o limite de raízes.')
    }
}

function toMenuItem({ _id, name, relatedId }: Pick<MenuDocument, '_id' | 'name' | 'relatedId'>) {
    return { id: _id, name, relatedId }
}

export async function createMongoMenuRepository(connection: Connection, maxMenuDepth = defaultMaxMenuDepth): Promise<MenuRepository> {
    const { menu, counter } = createMenuModels(connection)
    await Promise.all([menu.init(), counter.init()])
    await counter.updateOne({ _id: 'menu' }, { $setOnInsert: { value: 0 } }, { upsert: true })

    return {
        async create({ name, relatedId }: CreateMenu) {
            const sequence = await counter.findOneAndUpdate(
                { _id: 'menu', value: { $lt: Number.MAX_SAFE_INTEGER } },
                { $inc: { value: 1 } },
                { new: true },
            ).lean()
            if (!sequence) {
                throw new Error('Sequência de IDs esgotada ou ausente')
            }
            const id = sequence.value

            try {
                if (relatedId === undefined) {
                    await menu.create({ _id: id, name })
                    return id
                }

                await connection.transaction(async session => {
                    const parent = await menu.findOneAndUpdate(
                        { _id: relatedId },
                        { $inc: { revision: 1 } },
                        { session },
                    ).lean()
                    if (!parent) {
                        throw new HttpError(404, 'PARENT_NOT_FOUND', 'Item pai não encontrado')
                    }
                    if (parent.ancestors.length + 2 > maxMenuDepth) {
                        throw menuDepthExceeded(maxMenuDepth)
                    }
                    await menu.create([{
                        _id: id,
                        name,
                        relatedId,
                        ancestors: [...parent.ancestors, relatedId],
                    }], { session })
                })
                return id
            } catch (error) {
                if (error instanceof mongo.MongoServerError && error.code === 11000) {
                    throw new HttpError(409, 'NAME_ALREADY_EXISTS', 'Já existe um item com esse nome')
                }
                throw error
            }
        },

        async remove(id: number) {
            return connection.transaction(async session => {
                const result = await menu.deleteMany({ $or: [{ _id: id }, { ancestors: id }] }, { session })
                return result.deletedCount > 0
            })
        },

        async list(page?: Page) {
            if (!page) {
                const items = await menu.find({}, menuFields).sort({ _id: 1 })
                    .limit(maxMenuResponseItems + 1).lean()
                assertMenuResultFits(items.length)
                return { items: items.map(toMenuItem) }
            }

            const rootLimit = Math.min(page.limit, maxMenuResponseItems)
            const roots = await menu.find({ relatedId: null, _id: { $gt: page.after ?? 0 } }, menuFields)
                .sort({ _id: 1 }).limit(rootLimit + 1).lean()
            const hasNext = roots.length > rootLimit
            const selectedRoots = roots.slice(0, rootLimit)
            if (selectedRoots.length === 0) {
                return { items: [] }
            }

            const rootIds = selectedRoots.map(root => root._id)
            const descendantLimit = maxMenuResponseItems - selectedRoots.length
            const descendants = await menu.find({ ancestors: { $in: rootIds } }, menuFields)
                .sort({ _id: 1 }).limit(descendantLimit + 1).lean()
            assertMenuResultFits(selectedRoots.length + descendants.length)
            return {
                items: [...selectedRoots, ...descendants].map(toMenuItem),
                nextCursor: hasNext ? rootIds.at(-1) : undefined,
            }
        },
    }
}
