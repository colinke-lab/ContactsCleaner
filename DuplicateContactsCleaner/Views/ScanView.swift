import SwiftUI

struct ScanView: View {
    @ObservedObject var contactService: ContactStoreService
    @State private var showDeleteAllConfirmation = false
    @State private var alertMessage: String?
    @State private var isDeletingAll = false

    var body: some View {
        List {
            strategySection
            scanSection

            if !contactService.duplicateGroups.isEmpty {
                summarySection
                duplicateGroupsSection
            }
        }
        .overlay {
            if case .scanning = contactService.scanState {
                ProgressView("正在扫描通讯录…")
                    .padding(24)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 16))
            }
        }
        .alert("提示", isPresented: Binding(
            get: { alertMessage != nil },
            set: { if !$0 { alertMessage = nil } }
        )) {
            Button("好的", role: .cancel) {}
        } message: {
            Text(alertMessage ?? "")
        }
        .confirmationDialog(
            "确认删除全部重复联系人？",
            isPresented: $showDeleteAllConfirmation,
            titleVisibility: .visible
        ) {
            Button("删除全部", role: .destructive) {
                Task { await deleteAll() }
            }
            Button("取消", role: .cancel) {}
        } message: {
            Text("将保留每组中你选定的联系人，删除其余重复项。此操作不可撤销。")
        }
    }

    private var strategySection: some View {
        Section {
            ForEach(MatchStrategy.allCases) { strategy in
                Toggle(strategy.rawValue, isOn: Binding(
                    get: { contactService.enabledStrategies.contains(strategy) },
                    set: { isOn in
                        if isOn {
                            contactService.enabledStrategies.insert(strategy)
                        } else {
                            contactService.enabledStrategies.remove(strategy)
                        }
                    }
                ))
            }
        } header: {
            Text("匹配规则")
        } footer: {
            Text("至少选择一种规则。电话匹配最准确，姓名匹配可能产生误判。")
        }
    }

    private var scanSection: some View {
        Section {
            Button {
                Task { await contactService.scanForDuplicates() }
            } label: {
                Label("开始扫描", systemImage: "magnifyingglass")
            }
            .disabled(
                contactService.enabledStrategies.isEmpty ||
                contactService.scanState == .scanning
            )
        }
    }

    @ViewBuilder
    private var summarySection: some View {
        Section("扫描结果") {
            if case let .finished(groupCount, duplicateCount) = contactService.scanState {
                LabeledContent("重复组数", value: "\(groupCount)")
                LabeledContent("可删除联系人", value: "\(duplicateCount)")
            }

            Button(role: .destructive) {
                showDeleteAllConfirmation = true
            } label: {
                if isDeletingAll {
                    HStack {
                        ProgressView()
                        Text("正在删除…")
                    }
                } else {
                    Label("一键删除全部重复项", systemImage: "trash")
                }
            }
            .disabled(isDeletingAll)
        }
    }

    private var duplicateGroupsSection: some View {
        Section("重复联系人") {
            ForEach(contactService.duplicateGroups) { group in
                NavigationLink {
                    DuplicateGroupDetailView(contactService: contactService, group: group)
                } label: {
                    DuplicateGroupRow(
                        group: group,
                        keeperID: contactService.keeperID(for: group)
                    )
                }
            }
        }
    }

    private func deleteAll() async {
        isDeletingAll = true
        defer { isDeletingAll = false }

        do {
            let count = try await contactService.deleteAllDuplicates()
            alertMessage = "已删除 \(count) 个重复联系人。"
        } catch {
            alertMessage = error.localizedDescription
        }
    }
}

struct DuplicateGroupRow: View {
    let group: DuplicateGroup
    let keeperID: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Label(group.matchReason.rawValue, systemImage: group.matchReason.icon)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Spacer()
                Text("\(group.contacts.count) 个")
                    .font(.subheadline.bold())
            }

            Text(group.matchKey)
                .font(.headline)

            if let keeperID,
               let keeper = group.contacts.first(where: { $0.id == keeperID }) {
                Text("保留：\(keeper.displayName)")
                    .font(.caption)
                    .foregroundStyle(.green)
            }
        }
        .padding(.vertical, 4)
    }
}

#Preview {
    NavigationStack {
        ScanView(contactService: ContactStoreService())
    }
}
