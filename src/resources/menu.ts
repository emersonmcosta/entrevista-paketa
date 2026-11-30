import { Response } from 'express'
import { defaultMaxMenuDepth, menuDepthExceeded, MenuItem, MenuListing } from '../services/menu'

export function menuIdResource(response: Response, status: 200 | 201, id: number) {
    return response.status(status).json({ id: String(id) })
}

interface MenuNode {
    id: string
    name: string
    submenus?: MenuNode[]
}

export function menuTree(items: MenuItem[], maxMenuDepth = defaultMaxMenuDepth) {
    const childrenByParent = new Map<number | null, MenuItem[]>()
    for (const item of items) {
        const siblings = childrenByParent.get(item.relatedId)
        if (siblings) {
            siblings.push(item)
        } else {
            childrenByParent.set(item.relatedId, [item])
        }
    }

    function build(siblings: MenuItem[], depth: number): MenuNode[] {
        if (depth > maxMenuDepth) {
            throw menuDepthExceeded(maxMenuDepth)
        }
        return siblings.map(item => {
            const node: MenuNode = { id: String(item.id), name: item.name }
            const children = childrenByParent.get(item.id)
            if (children) node.submenus = build(children, depth + 1)
            return node
        })
    }

    return build(childrenByParent.get(null) ?? [], 1)
}

export function menuTreeResource(response: Response, listing: MenuListing, pageLimit: number | undefined, maxMenuDepth: number) {
    const tree = menuTree(listing.items, maxMenuDepth)
    if (listing.nextCursor !== undefined) {
        response.links({ next: `?limit=${pageLimit}&cursor=${listing.nextCursor}` })
    }
    return response.json(tree)
}
