import SwiftUI

struct ContentView: View {
    @StateObject private var contactService = ContactStoreService()

    var body: some View {
        NavigationStack {
            Group {
                switch contactService.accessState {
                case .authorized:
                    ScanView(contactService: contactService)
                case .denied, .restricted:
                    PermissionDeniedView()
                case .notDetermined:
                    PermissionRequestView(contactService: contactService)
                }
            }
            .navigationTitle("重复联系人清理")
            .onAppear {
                contactService.refreshAuthorizationStatus()
            }
        }
    }
}

struct PermissionRequestView: View {
    @ObservedObject var contactService: ContactStoreService

    var body: some View {
        VStack(spacing: 24) {
            Image(systemName: "person.crop.circle.badge.questionmark")
                .font(.system(size: 64))
                .foregroundStyle(.blue)

            Text("需要访问通讯录")
                .font(.title2.bold())

            Text("本应用仅在本地扫描重复联系人，不会上传任何数据。")
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal)

            Button("授权访问通讯录") {
                Task {
                    await contactService.requestAccess()
                }
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
        }
        .padding()
    }
}

struct PermissionDeniedView: View {
    var body: some View {
        VStack(spacing: 20) {
            Image(systemName: "lock.circle.fill")
                .font(.system(size: 64))
                .foregroundStyle(.orange)

            Text("无法访问通讯录")
                .font(.title2.bold())

            Text("请在「设置 → 隐私与安全性 → 通讯录」中为本应用开启权限。")
                .font(.body)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
                .padding(.horizontal)

            Button("打开系统设置") {
                guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
                UIApplication.shared.open(url)
            }
            .buttonStyle(.borderedProminent)
        }
        .padding()
    }
}

#Preview {
    ContentView()
}
