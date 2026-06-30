import Foundation

struct DuplicateDetector {
    func findDuplicates(in contacts: [ContactItem], strategies: Set<MatchStrategy>) -> [DuplicateGroup] {
        var groups: [DuplicateGroup] = []
        var seenContactIDs = Set<String>()

        if strategies.contains(.phone) {
            groups.append(contentsOf: groupsByPhone(in: contacts))
        }
        if strategies.contains(.email) {
            groups.append(contentsOf: groupsByEmail(in: contacts))
        }
        if strategies.contains(.name) {
            groups.append(contentsOf: groupsByName(in: contacts))
        }

        return groups
            .map { group in
                DuplicateGroup(
                    id: group.id,
                    matchReason: group.matchReason,
                    matchKey: group.matchKey,
                    contacts: group.contacts.filter { !seenContactIDs.contains($0.id) }
                )
            }
            .filter { $0.contacts.count >= 2 }
            .map { group in
                var mutable = group
                for contact in mutable.contacts {
                    seenContactIDs.insert(contact.id)
                }
                return mutable
            }
            .sorted { $0.contacts.count > $1.contacts.count }
    }

    private func groupsByPhone(in contacts: [ContactItem]) -> [DuplicateGroup] {
        var buckets: [String: [ContactItem]] = [:]

        for contact in contacts {
            let normalizedPhones = Set(
                contact.phoneNumbers.compactMap(PhoneNormalizer.normalize)
            )
            for phone in normalizedPhones {
                buckets[phone, default: []].append(contact)
            }
        }

        return buckets
            .filter { $0.value.count >= 2 }
            .map { phone, items in
                DuplicateGroup(
                    id: "phone-\(phone)",
                    matchReason: .phone,
                    matchKey: phone,
                    contacts: uniqueContacts(items)
                )
            }
    }

    private func groupsByEmail(in contacts: [ContactItem]) -> [DuplicateGroup] {
        var buckets: [String: [ContactItem]] = [:]

        for contact in contacts {
            let normalizedEmails = Set(
                contact.emailAddresses
                    .map { $0.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() }
                    .filter { !$0.isEmpty }
            )
            for email in normalizedEmails {
                buckets[email, default: []].append(contact)
            }
        }

        return buckets
            .filter { $0.value.count >= 2 }
            .map { email, items in
                DuplicateGroup(
                    id: "email-\(email)",
                    matchReason: .email,
                    matchKey: email,
                    contacts: uniqueContacts(items)
                )
            }
    }

    private func groupsByName(in contacts: [ContactItem]) -> [DuplicateGroup] {
        var buckets: [String: [ContactItem]] = [:]

        for contact in contacts {
            let normalizedName = contact.displayName
                .trimmingCharacters(in: .whitespacesAndNewlines)
                .lowercased()

            guard normalizedName.count >= 2, normalizedName != "未命名联系人" else { continue }
            buckets[normalizedName, default: []].append(contact)
        }

        return buckets
            .filter { $0.value.count >= 2 }
            .map { name, items in
                DuplicateGroup(
                    id: "name-\(name)",
                    matchReason: .name,
                    matchKey: name,
                    contacts: uniqueContacts(items)
                )
            }
    }

    private func uniqueContacts(_ contacts: [ContactItem]) -> [ContactItem] {
        var seen = Set<String>()
        return contacts.filter { seen.insert($0.id).inserted }
    }
}
