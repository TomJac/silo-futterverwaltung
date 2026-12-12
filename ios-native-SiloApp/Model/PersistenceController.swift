import CoreData
import CloudKit

/// Core Data + CloudKit mit zwei Stores:
///  - privat: Daten des Betriebsleiters (Eigentümer)
///  - geteilt: Daten, die ein anderer per iCloud-Freigabe mit diesem Benutzer teilt
/// So arbeiten alle Mitarbeiter mit eigener Apple-ID auf demselben Datenbestand.
final class PersistenceController {
    static let shared = PersistenceController()
    static let containerID = "iCloud.de.betrieb.siloapp"

    let container: NSPersistentCloudKitContainer
    private(set) var privateStore: NSPersistentStore?
    private(set) var sharedStore: NSPersistentStore?

    init(inMemory: Bool = false) {
        container = NSPersistentCloudKitContainer(name: "SiloModel")
        let baseURL = NSPersistentContainer.defaultDirectoryURL()

        let privateDesc = NSPersistentStoreDescription(url: baseURL.appendingPathComponent("private.sqlite"))
        let privateOptions = NSPersistentCloudKitContainerOptions(containerIdentifier: Self.containerID)
        privateOptions.databaseScope = .private
        privateDesc.cloudKitContainerOptions = privateOptions

        let sharedDesc = NSPersistentStoreDescription(url: baseURL.appendingPathComponent("shared.sqlite"))
        let sharedOptions = NSPersistentCloudKitContainerOptions(containerIdentifier: Self.containerID)
        sharedOptions.databaseScope = .shared
        sharedDesc.cloudKitContainerOptions = sharedOptions

        for desc in [privateDesc, sharedDesc] {
            desc.setOption(true as NSNumber, forKey: NSPersistentHistoryTrackingKey)
            desc.setOption(true as NSNumber, forKey: NSPersistentStoreRemoteChangeNotificationPostOptionKey)
            if inMemory { desc.url = URL(fileURLWithPath: "/dev/null") }
        }
        container.persistentStoreDescriptions = [privateDesc, sharedDesc]

        container.loadPersistentStores { desc, error in
            if let error { fatalError("Store konnte nicht geladen werden: \(error)") }
            guard let scope = desc.cloudKitContainerOptions?.databaseScope else { return }
            let store = self.container.persistentStoreCoordinator.persistentStore(for: desc.url!)
            if scope == .private { self.privateStore = store } else { self.sharedStore = store }
        }
        container.viewContext.automaticallyMergesChangesFromParent = true
        container.viewContext.mergePolicy = NSMergeByPropertyObjectTrumpMergePolicy
    }

    // MARK: - Freigabe

    /// Ist dieser Benutzer Mitarbeiter (Daten kommen aus fremder Freigabe)?
    var isParticipant: Bool {
        guard let sharedStore else { return false }
        let req = Silo.fetchRequest()
        req.affectedStores = [sharedStore]
        return ((try? container.viewContext.count(for: req)) ?? 0) > 0
    }

    /// Store, in den neue Objekte geschrieben werden: bei Mitarbeitern der geteilte Store.
    var writeStore: NSPersistentStore? { isParticipant ? sharedStore : privateStore }

    /// Neues Objekt anlegen und dem richtigen Store zuweisen (geteilt oder privat).
    func insert<T: NSManagedObject>(_ type: T.Type, in context: NSManagedObjectContext) -> T {
        let obj = T(context: context)
        if let store = writeStore { context.assign(obj, to: store) }
        return obj
    }

    /// Bestehende Freigabe (Betriebs-Zone) holen oder neu anlegen. Alle Silos teilen eine Zone,
    /// daher sind auch alle verknüpften Lieferungen/Mischungen automatisch mitgeteilt.
    func shareForFarm() async throws -> (CKShare, CKContainer) {
        let ckContainer = CKContainer(identifier: Self.containerID)
        let silos = try container.viewContext.fetch(Silo.fetchRequest())
        if let first = silos.first, let existing = try container.fetchShares(matching: [first.objectID])[first.objectID] {
            return (existing, ckContainer)
        }
        let (_, share, _) = try await container.share(silos, to: nil)
        share[CKShare.SystemFieldKey.title] = "Silo-Verwaltung" as CKRecordValue
        share.publicPermission = .none
        return (share, ckContainer)
    }

    func acceptShare(_ metadata: CKShare.Metadata) {
        guard let sharedStore else { return }
        container.acceptShareInvitations(from: [metadata], into: sharedStore) { _, error in
            if let error { print("Freigabe konnte nicht angenommen werden: \(error)") }
        }
    }

    // MARK: - Startdaten

    func ensureDefaultSilos() {
        let ctx = container.viewContext
        // Nur vom Betriebsleiter auf Knopfdruck aufgerufen. Mitarbeiter öffnen stattdessen den Einladungslink.
        guard ((try? ctx.count(for: Silo.fetchRequest())) ?? 0) == 0 else { return }
        // Angaben des Betriebs. Meldebestand vorläufig 25 % der Kapazität (in den Einstellungen änderbar).
        let defaults: [(name: String, capacityKg: Double)] = [("Außensilo", 30_000), ("Innensilo", 3_500)]
        for (i, d) in defaults.enumerated() {
            let silo = insert(Silo.self, in: ctx)
            silo.id = UUID()
            silo.name = d.name
            silo.sortIndex = Int16(i + 1)
            silo.capacityKg = d.capacityKg
            silo.reorderThresholdKg = d.capacityKg * 0.25
            silo.leadTimeDays = 2
            silo.createdAt = .now
        }
        try? ctx.save()
    }
}
