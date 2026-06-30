import SwiftUI

struct DuplicateGroupDetailView: View {
    @ObservedObject var contactService: ContactStoreService
    let group: DuplicateGroup

    @State private var showDeleteConfirmation = false
    @State private var alertMessage: String?
    @State private var isDeleting = false
    @Environment(\.dismiss) private var dismiss

    private var keeperID: String? {
        contactService.keeperID(for: group)
    }

    private var deleteCount: Int {
        contactService.contactsToDelete(in: group).count
    }

    var body: some View {
        List {
            Section {
                Label(group.matchReason.rawValue, systemImage: group.matchReason.icon)
                Text(group.matchKey)
                    .font(.headline)
            } header: {
                Text("匹配信息")
            }

            Section {
                ForEach(group.contacts) { contact in
                    ContactRow(
                        contact: contact,
                        isKeeper: contact.id == keeperID
                    )
                    .contentShape(Rectangle())
                    .onTapGesture {
                        contactService.setKeeper(contact.id, for: group.id)
                    }
                }
            } header: {
                Text("选择要保留的联系人")
            } footer: {
                Text("点击联系人可切换保留项，其余联系人将被删除。")
            }

            Section {
                Button(role: .destructive) {
                    showDeleteConfirmation = true
                } label: {
                    if isDeleting {
                        HStack {
                            ProgressView()
                            Text("正在删除…")
                        }
                    } else {
                        Label("删除 \(deleteCount) 个重复联系人", systemImage: "trash")
                    }
                }
                .disabled(deleteCount == 0 || isDeleting)
            }
        }
        .navigationTitle("重复组详情")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(
            "确认删除这组重复联系人？",
            isPresented: $showDeleteConfirmation,
            titleVisibility: .visible
        ) {
            Button("删除 \(deleteCount) 个联系人", role: .destructive) {
                Task { await deleteDuplicates() }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("此操作不可撤销。")
        }
        .alert("提示", isPresented: Binding(
            get: { alertMessage != nil },
            set: { if !$0 { alertMessage = nil } }
        )) {
            Button("好的", role: .cancel) {
                if contactService.duplicateGroups.contains(where: { $0.id == group.id }) == false {
                    dismiss()
                }
            }
        } message: {
            Text(alertMessage ?? "")
        }
    }

    private func deleteDuplicates() async {
        isDeleting = true
        defer { isDeleting = false }

        do {
            let count = try await contactService.deleteDuplicates(in: group)
            alertMessage = "已删除 \(count) 个重复联系人。"
        } catch {
            alertMessage = error.localizedDescription
        }
    }
}

struct ContactRow: View {
    let contact: ContactItem
    let isKeeper: Bool

    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: isKeeper ? "checkmark.circle.fill" : "circle")
                .foregroundStyle(isKeeper ? .green : .secondary)
                .font(.title3)
                .padding(.top, 2)

            VStack(alignment: .leading, spacing: 4) {
                Text(contact.displayName)
                    .font(.headline)

                if !contact.phoneNumbers.isEmpty {
                    Label(contact.phoneNumbers.joined(separator: " · "), systemImage: "phone")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                if !contact.emailAddresses.isEmpty {
                    Label(contact.emailAddresses.joined(separator: " · "), systemImage: "envelope")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }

                if !contact.organizationName.isEmpty {
                    Label(contact.organizationName, systemImage: "building.2")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
        }
        .padding(.vertical, 4)
    }
}

#Preview {
    NavigationStack {
        DuplicateGroupDetailView(
            contactService: ContactStoreService(),
            group: DuplicateGroup(
                id: "demo",
                matchReason: .phone,
                matchKey: "13800138000",
                contacts: []
            )
        )
    }
}
