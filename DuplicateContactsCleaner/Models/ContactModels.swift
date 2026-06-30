import Contacts
import Foundation

struct ContactItem: Identifiable, Hashable {
    let id: String
    let givenName: String
    let familyName: String
    let organizationName: String
    let phoneNumbers: [String]
    let emailAddresses: [String]
    let rawContact: CNContact

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }

    static func == (lhs: ContactItem, rhs: ContactItem) -> Bool {
        lhs.id == rhs.id
    }

    var displayName: String {
        let composed = [givenName, familyName]
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
            .joined(separator: " ")

        if !composed.isEmpty { return composed }
        if !organizationName.isEmpty { return organizationName }
        if let firstPhone = phoneNumbers.first { return firstPhone }
        if let firstEmail = emailAddresses.first { return firstEmail }
        return "未命名联系人"
    }

    var subtitle: String {
        if let phone = phoneNumbers.first {
            return phone
        }
        if let email = emailAddresses.first {
            return email
        }
        return "无电话或邮箱"
    }

    var completenessScore: Int {
        var score = 0
        if !givenName.isEmpty { score += 1 }
        if !familyName.isEmpty { score += 1 }
        if !organizationName.isEmpty { score += 1 }
        score += phoneNumbers.count * 2
        score += emailAddresses.count * 2
        return score
    }

    init(
        id: String,
        givenName: String,
        familyName: String,
        organizationName: String,
        phoneNumbers: [String],
        emailAddresses: [String],
        rawContact: CNContact
    ) {
        self.id = id
        self.givenName = givenName
        self.familyName = familyName
        self.organizationName = organizationName
        self.phoneNumbers = phoneNumbers
        self.emailAddresses = emailAddresses
        self.rawContact = rawContact
    }
}

struct DuplicateGroup: Identifiable {
    let id: String
    let matchReason: MatchReason
    let matchKey: String
    var contacts: [ContactItem]

    var suggestedKeeperID: String? {
        contacts.max(by: { $0.completenessScore < $1.completenessScore })?.id
    }
}

enum MatchReason: String, CaseIterable, Identifiable {
    case phone = "相同电话"
    case email = "相同邮箱"
    case name = "相同姓名"

    var id: String { rawValue }

    var icon: String {
        switch self {
        case .phone: return "phone.fill"
        case .email: return "envelope.fill"
        case .name: return "person.fill"
        }
    }
}

enum MatchStrategy: String, CaseIterable, Identifiable {
    case phone = "电话"
    case email = "邮箱"
    case name = "姓名"

    var id: String { rawValue }

    var matchReason: MatchReason {
        switch self {
        case .phone: return .phone
        case .email: return .email
        case .name: return .name
        }
    }
}

enum ContactAccessState {
    case notDetermined
    case authorized
    case denied
    case restricted
}

enum ScanState: Equatable {
    case idle
    case scanning
    case finished(groupCount: Int, duplicateCount: Int)
    case failed(message: String)
}
