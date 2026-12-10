import { fakeTransaction, mockEntityManager } from "@starci/jest-preset"
import type { EntityManager } from "typeorm"
import { DatabaseProbeService } from "./database-probe.service"

describe("DatabaseProbeService", () => {
    it("opens and commits a transaction against the database it holds", async () => {
        const core = fakeTransaction(mockEntityManager())
        const service = new DatabaseProbeService([{ name: "core", entityManager: core.em as unknown as EntityManager }])

        await expect(service.probe()).resolves.toBeUndefined()

        expect(core.commits).toBe(1)
    })

    it("propagates a failed database transaction", async () => {
        const entityManager = mockEntityManager()
        entityManager.transaction.mockRejectedValue(new Error("connection unavailable"))
        const service = new DatabaseProbeService([{ name: "core", entityManager: entityManager as unknown as EntityManager }])

        await expect(service.probe()).rejects.toThrow("connection unavailable")
    })

    it("reports each database by name, up and down", async () => {
        const up = fakeTransaction(mockEntityManager())
        const down = mockEntityManager()
        down.transaction.mockRejectedValue(new Error("connection unavailable"))

        await expect(new DatabaseProbeService([{ name: "core", entityManager: up.em as unknown as EntityManager }]).health()).resolves.toEqual([{ name: "core", ok: true }])
        await expect(new DatabaseProbeService([{ name: "core", entityManager: down as unknown as EntityManager }]).health()).resolves.toEqual([{ name: "core", ok: false }])
    })
})
