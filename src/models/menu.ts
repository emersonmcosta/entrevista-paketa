import { Connection, Schema } from 'mongoose'

export interface MenuDocument {
    _id: number
    name: string
    relatedId: number | null
    ancestors: number[]
    revision: number
}

export const ModelRelations = {
    parent: { type: Number, ref: 'Menu', default: null },
    submenus: { ref: 'Menu', localField: '_id', foreignField: 'relatedId' },
} as const

const menuSchema = new Schema<MenuDocument>({
    _id: { type: Number, required: true },
    name: { type: String, required: true, unique: true },
    relatedId: ModelRelations.parent,
    ancestors: { type: [Number], default: [], index: true },
    revision: { type: Number, default: 0 },
}, { versionKey: false })

menuSchema.index({ relatedId: 1, _id: 1 })
menuSchema.virtual('submenus', ModelRelations.submenus)

const counterSchema = new Schema<{ _id: string; value: number }>({
    _id: { type: String, required: true },
    value: { type: Number, required: true },
}, { versionKey: false, collection: 'menu_counters' })

export function createMenuModels(connection: Connection) {
    return {
        menu: connection.model('Menu', menuSchema),
        counter: connection.model('MenuCounter', counterSchema),
    }
}
