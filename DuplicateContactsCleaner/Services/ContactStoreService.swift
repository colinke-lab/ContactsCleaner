import Contacts
import Foundation

@MainActor
final class ContactStoreService: ObservableObject {
    @Published private(set) var accessState: ContactAccessState = .notDetermined
    @Published private(set) var scanState: ScanState = .idle
    @Published private(set) var duplicateGroups: [DuplicateGroup] = []
    @Published var enabledStrategies: Set<MatchStrategy> = Set(MatchStrategy.allCases)
    @Published var selectedKeeperIDs: [String: String] = [:]

    private let store = CNContactStore()
    private let detector = DuplicateDetector()

    func refreshAuthorizationStatus() {
        switch CNContactStore.authorizationStatus(for: .contacts) {
        case .authorized:
            accessState = .authorized
        case .denied:
            accessState = .denied
        case .restricted:
            accessState = .restricted
        case .notDetermined:
            accessState = .notDetermined
        @unknown default:
            accessState = .notDetermined
        }
    }

    func requestAccess() async {
        refreshAuthorizationStatus()
        guard accessState == .notDetermined else { return }

        do {
            let granted = try await store.requestAccess(for: .contacts)
            accessState = granted ? .authorized : .denied
        } catch {
            accessState = .denied
        }
    }

    func scanForDuplicates() async {
        guard accessState == .authorized else {
            scanState = .failed(message: "请先授予通讯录访问权限。")
            return
        }

        scanState = .scanning
        duplicateGroups = []
        selectedKeeperIDs = [:]

        do {
            let contacts = try await fetchContacts()
            let groups = detector.findDuplicates(in: contacts, strategies: enabledStrategies)

            duplicateGroups = groups
            selectedKeeperIDs = Dictionary(
                uniqueKeysWithValues: groups.compactMap { group in
                    guard let keeperID = group.suggestedKeeperID else { return nil }
                    return (group.id, keeperID)
                }
            )

            let duplicateCount = groups.reduce(0) { $0 + $1.contacts.count - 1 }
            scanState = .finished(groupCount: groups.count, duplicateCount: duplicateCount)
        } catch {
            scanState = .failed(message: error.localizedDescription)
        }
    }

    func keeperID(for group: DuplicateGroup) -> String? {
        selectedKeeperIDs[group.id] ?? group.suggestedKeeperID
    }

    func setKeeper(_ contactID: String, for groupID: String) {
        selectedKeeperIDs[groupID] = contactID
    }

    func contactsToDelete(in group: DuplicateGroup) -> [ContactItem] {
        guard let keeperID = keeperID(for: group) else { return [] }
        return group.contacts.filter { $0.id != keeperID }
    }

    func deleteDuplicates(in group: DuplicateGroup) async throws -> Int {
        let targets = contactsToDelete(in: group)
        guard !targets.isEmpty else { return 0 }

        let saveRequest = CNSaveRequest()
        for contact in targets {
            let mutable = contact.rawContact.mutableCopy() as! CNMutableContact
            saveRequest.delete(mutable)
        }

        try store.execute(saveRequest)

        duplicateGroups.removeAll { $0.id == group.id }
        selectedKeeperIDs.removeValue(forKey: group.id)

        let remainingDuplicates = duplicateGroups.reduce(0) { $0 + $1.contacts.count - 1 }
        scanState = .finished(
            groupCount: duplicateGroups.count,
            duplicateCount: remainingDuplicates
        )

        return targets.count
    }

    func deleteAllDuplicates() async throws -> Int {
        var deletedCount = 0
        let groups = duplicateGroups

        for group in groups {
            deletedCount += try await deleteDuplicates(in: group)
        }

        return deletedCount
    }

    private func fetchContacts() async throws -> [ContactItem] {
        try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                do {
                    let keys: [CNKeyDescriptor] = [
                        CNContactIdentifierKey as CNKeyDescriptor,
                        CNContactGivenNameKey as CNKeyDescriptor,
                        CNContactFamilyNameKey as CNKeyDescriptor,
                        CNContactOrganizationNameKey as CNKeyDescriptor,
                        CNContactPhoneNumbersKey as CNKeyDescriptor,
                        CNContactEmailAddressesKey as CNKeyDescriptor
                    ]

                    let request = CNContactFetchRequest(keysToFetch: keys)
                    request.unifyResults = true

                    var items: [ContactItem] = []
                    try self.store.enumerateContacts(with: request) { contact, _ in
                        items.append(ContactItem(contact: contact))
                    }

                    continuation.resume(returning: items)
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
    }
}

private extension ContactItem {
    init(contact: CNContact) {
        id = contact.identifier
        givenName = contact.givenName
        familyName = contact.familyName
        organizationName = contact.organizationName
        phoneNumbers = contact.phoneNumbers.map(\.value.stringValue)
        emailAddresses = contact.emailAddresses.map { $0.value as String }
        rawContact = contact
    }
}
