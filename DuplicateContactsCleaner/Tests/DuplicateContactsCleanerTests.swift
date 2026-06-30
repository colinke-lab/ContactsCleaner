import Contacts
import XCTest
@testable import DuplicateContactsCleaner

final class PhoneNormalizerTests: XCTestCase {
    func testNormalizeChineseMobile() {
        XCTAssertEqual(PhoneNormalizer.normalize("138-0013-8000"), "13800138000")
        XCTAssertEqual(PhoneNormalizer.normalize("+86 138 0013 8000"), "13800138000")
    }

    func testNormalizeShortNumberReturnsNil() {
        XCTAssertNil(PhoneNormalizer.normalize("12345"))
    }
}

final class DuplicateDetectorTests: XCTestCase {
    private let detector = DuplicateDetector()

    func testFindDuplicatesByPhone() {
        let contacts = [
            makeContact(id: "1", phones: ["13800138000"]),
            makeContact(id: "2", phones: ["138-0013-8000"]),
            makeContact(id: "3", phones: ["13900139000"])
        ]

        let groups = detector.findDuplicates(in: contacts, strategies: [.phone])
        XCTAssertEqual(groups.count, 1)
        XCTAssertEqual(groups.first?.contacts.count, 2)
        XCTAssertEqual(groups.first?.matchReason, .phone)
    }

    func testFindDuplicatesByEmail() {
        let contacts = [
            makeContact(id: "1", emails: ["Alice@Example.com"]),
            makeContact(id: "2", emails: ["alice@example.com"])
        ]

        let groups = detector.findDuplicates(in: contacts, strategies: [.email])
        XCTAssertEqual(groups.count, 1)
        XCTAssertEqual(groups.first?.matchReason, .email)
    }

    func testFindDuplicatesByName() {
        let contacts = [
            makeContact(id: "1", given: "张", family: "三"),
            makeContact(id: "2", given: "张", family: "三")
        ]

        let groups = detector.findDuplicates(in: contacts, strategies: [.name])
        XCTAssertEqual(groups.count, 1)
        XCTAssertEqual(groups.first?.matchReason, .name)
    }

    private func makeContact(
        id: String,
        given: String = "",
        family: String = "",
        phones: [String] = [],
        emails: [String] = []
    ) -> ContactItem {
        ContactItem(
            id: id,
            givenName: given,
            familyName: family,
            organizationName: "",
            phoneNumbers: phones,
            emailAddresses: emails,
            rawContact: CNContact()
        )
    }
}
