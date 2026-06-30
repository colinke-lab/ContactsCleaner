import Foundation

enum PhoneNormalizer {
    static func normalize(_ phone: String) -> String? {
        let digits = phone.filter(\.isNumber)
        guard digits.count >= 7 else { return nil }

        if digits.count == 11, digits.hasPrefix("1") {
            return digits
        }

        if digits.count > 11 {
            return String(digits.suffix(11))
        }

        return digits
    }
}
