# Duplicate Contacts Cleaner

一款在 iPhone 本地扫描并删除重复联系人的 SwiftUI 应用。所有数据处理均在设备本地完成，不会上传任何通讯录信息。

## 功能

- 按电话、邮箱、姓名三种规则检测重复联系人
- 自动推荐信息最完整的联系人作为保留项
- 支持逐组查看、手动切换保留项
- 支持单组删除或一键删除全部重复项
- 删除前二次确认，防止误操作

## 系统要求

- iOS 17.0+
- Xcode 15.0+
- 真机测试（模拟器通讯录数据有限，建议在真机上验证）

## 快速开始

1. 在 Mac 上打开 `DuplicateContactsCleaner.xcodeproj`
2. 选择你的 iPhone 作为运行目标
3. 在 Signing & Capabilities 中配置你的开发团队
4. 运行应用，首次启动时授权通讯录访问权限
5. 选择匹配规则后点击「开始扫描」
6. 查看重复组，确认保留项后删除

## 项目结构

```
DuplicateContactsCleaner/
├── DuplicateContactsCleanerApp.swift   # 应用入口
├── Models/ContactModels.swift          # 数据模型
├── Services/
│   ├── ContactStoreService.swift       # 通讯录读写
│   ├── DuplicateDetector.swift         # 重复检测逻辑
│   └── PhoneNormalizer.swift           # 电话号码归一化
├── Views/
│   ├── ContentView.swift               # 权限与主导航
│   ├── ScanView.swift                  # 扫描与结果列表
│   └── DuplicateGroupDetailView.swift  # 单组详情与删除
├── Tests/                              # 单元测试
└── Info.plist                          # 权限说明
```

## 匹配规则说明

| 规则 | 说明 |
|------|------|
| 电话 | 去除空格和符号后比较号码，支持 +86 前缀归一化 |
| 邮箱 | 忽略大小写比较 |
| 姓名 | 忽略大小写比较全名，至少 2 个字符 |

建议优先使用电话匹配；姓名匹配可能将同名不同人误判为重复，删除前请仔细确认。

## 隐私

应用仅使用 iOS `Contacts` 框架在本地读取和删除联系人，不联网、不收集、不上传任何数据。

## 免责声明

删除操作不可撤销。建议在删除前通过 iCloud 或 iTunes 备份通讯录，并逐组确认保留项后再执行删除。
