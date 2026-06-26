# Novel Reader 架构设计文档

## 系统架构

### 整体架构
```
┌─────────────────────────────────────────────────────────────┐
│                         Electron 主进程                       │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐       │
│  │  文件系统操作  │  │   IPC 通信    │  │  窗口管理     │       │
│  └──────────────┘  └──────────────┘  └──────────────┘       │
└─────────────────────────────────────────────────────────────┘
                              ↕ IPC
┌─────────────────────────────────────────────────────────────┐
│                         预加载脚本                            │
│              (preload.ts - 安全的 API 暴露)                   │
└─────────────────────────────────────────────────────────────┘
                              ↕ Context Bridge
┌─────────────────────────────────────────────────────────────┐
│                       Vue 3 渲染进程                          │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐       │
│  │  路由管理     │  │  状态管理     │  │  组件渲染     │       │
│  │  (Router)    │  │  (Pinia)     │  │  (Vue SFC)   │       │
│  └──────────────┘  └──────────────┘  └──────────────┘       │
└─────────────────────────────────────────────────────────────┘
```

## 模块设计

### 1. 主进程模块 (electron/main.ts)

#### 1.1 文件操作模块
```typescript
// TXT 文件操作
- txtOpen(filePath): 打开文件并检测编码
- txtReadChunk(filePath, offset, length): 分块读取内容
- txtClose(filePath): 关闭文件释放资源
- txtScanChapters(filePath): 扫描章节标题
```

**设计要点：**
- 使用 `fs/promises` 异步 API，避免阻塞主线程
- 自动检测 UTF-8/GBK 编码，解决中文乱码
- 使用 Map 缓存已打开文件，提高读取性能

#### 1.2 EPUB 文件操作
```typescript
- readFileBase64(filePath): 读取文件并转为 Base64
- 避免 fetch('file://') 在沙箱模式下挂起
```

**设计要点：**
- 通过 Base64 编码传输文件内容，绕过沙箱限制
- 在渲染进程中使用 JSZip 解析，减轻主进程负担

#### 1.3 窗口管理模块
```typescript
- createMainWindow(): 创建主窗口
- minimizeWindow/maximizeWindow/closeWindow(): 窗口控制
- hideWindow/showWindow(): 隐藏/显示窗口
- setOpacity(level): 设置窗口透明度
```

**设计要点：**
- 无边框窗口设计，自定义标题栏
- 支持窗口拖拽移动
- 透明度调节支持 0.3-1.0 范围

#### 1.4 数据持久化
```typescript
- saveLibrary(data): 保存书架数据
- loadLibrary(): 加载书架数据
- saveSettings(data): 保存设置
- loadSettings(): 加载设置
```

**设计要点：**
- 使用 JSON 格式存储数据
- 数据存储在用户数据目录
- 自动处理数据序列化错误

### 2. 预加载脚本 (electron/preload.ts)

#### 2.1 API 暴露
```typescript
contextBridge.exposeInMainWorld('electronAPI', {
  // 文件操作
  readFile, readFileBase64,
  txtOpen, txtReadChunk, txtClose, txtScanChapters,

  // 窗口操作
  minimizeWindow, maximizeWindow, closeWindow,
  hideWindow, showWindow, setOpacity, openDevTools,

  // 数据操作
  saveLibrary, loadLibrary, saveSettings, loadSettings
})
```

**设计要点：**
- 使用 `contextBridge` 安全暴露 API
- 类型定义确保类型安全
- 避免直接暴露 Node.js API

### 3. 渲染进程模块

#### 3.1 状态管理 (stores/)

##### books.ts - 书籍数据管理
```typescript
state:
  - books: Book[]  // 书籍列表

actions:
  - addBooks(files): 添加新书籍
  - deleteBook(id): 删除书籍
  - updateProgress(id, pct, readingProgress?): 更新阅读进度（含锚点+指纹）
  - searchBooks(keyword): 搜索书籍
  - filterBooks(type): 筛选书籍
```

**设计要点：**
- 使用 `JSON.parse(JSON.stringify())` 避免 IPC 克隆错误
- 自动提取 TXT 章节和 EPUB 封面
- 支持搜索和筛选功能
- ReadingProgress 数据结构包含：章节标题/偏移、段落哈希/偏移、上下文指纹、总进度、字符偏移

##### reading.ts - 阅读状态管理
```typescript
state:
  - content: string           // 当前阅读内容
  - currentChapterIndex: number // 当前章节索引
  - totalLength: number       // 文件总长度
  - savedCharOffset: number   // 已保存的字符偏移
  - scrollPosition: number    // 滚动位置
  - isLoading: boolean        // 加载状态
  - isLoadingMore: boolean    // 加载更多状态
  - restoreMessage: string    // 进度恢复提示消息

actions:
  - loadBook(bookId): 加载书籍
  - loadNextChunk(): 加载下一块内容
  - loadUpToPosition(targetOffset): 加载到目标位置
  - restoreProgress(): 恢复阅读进度（智能容错）
  - updateProgress(scrollTop, scrollHeight, clientHeight): 更新进度
  - buildReadingProgress(): 构建锚点+指纹进度数据
  - restoreFromReadingProgress(rp): 从进度数据恢复（四级容错）
  - jumpToChapter(index): 跳转到章节
```

**设计要点：**
- TXT 文件分块加载，每块 10 万字符，初始加载 3 块
- EPUB 文件一次性加载
- 基于字符偏移计算进度，与已加载内容长度对齐
- 采用"锚点+相对偏移+上下文指纹"复合记录法
- 四级容错恢复：章节标题匹配 → 上下文指纹校验 → 全文指纹搜索 → 章节开头降级
- 段落哈希作为辅助定位锚点

##### settings.ts - 设置管理
```typescript
state:
  - reading: ReadingSettings    // 阅读设置
  - stealth: StealthSettings    // 隐蔽设置

actions:
  - updateReadingSettings(settings): 更新阅读设置
  - updateStealthSettings(settings): 更新隐蔽设置
```

**设计要点：**
- 阅读设置：字体大小、行间距、主题
- 隐蔽设置：透明度、快捷键、伪装模式、失去焦点隐藏

#### 3.2 路由管理 (router/index.ts)
```typescript
routes:
  - /: 书架页面 (Shelf.vue)
  - /reader/:id: 阅读页面 (Reader.vue)
```

**设计要点：**
- 使用 Vue Router 管理页面导航
- 动态路由参数传递书籍 ID

#### 3.3 页面组件 (views/)

##### Shelf.vue - 书架页面
```typescript
功能:
  - 上传书籍 (TXT/EPUB)
  - 搜索书籍
  - 筛选书籍 (全部/TXT/EPUB)
  - 删除书籍
  - 进入阅读
```

**设计要点：**
- 网格布局显示书籍封面
- 支持拖拽上传
- 实时搜索和筛选

##### Reader.vue - 阅读页面
```typescript
功能:
  - 显示阅读内容
  - 目录导航
  - 章节跳转
  - 进度保存
  - 阅读设置
  - 隐蔽功能
```

**设计要点：**
- 使用 `v-html` 渲染内容
- 章节锚点实现精准跳转
- 防抖 2 秒自动保存进度
- 侧边栏目录自动滚动到当前章节
- 顶部显示当前章节标题（基于字符偏移计算，非 DOM 锚点）
- 书架进度可视化：显示"读至 第X章 标题"和进度条
- 进度恢复 Toast 提示：检测到文件变化时给出友好提示

## 数据流设计

### 1. 书籍上传流程
```
用户选择文件
  ↓
handleUpload (Shelf.vue)
  ↓
extractTxtChapters / extractEpubCover
  ↓
addBooks (books.ts)
  ↓
saveBooks (books.ts)
  ↓
saveLibrary (IPC)
  ↓
主进程保存到 library.json
```

### 2. 阅读流程
```
用户点击书籍
  ↓
loadBook (reading.ts)
  ↓
loadTxtChunked / loadEpubChunked
  ↓
渲染内容 (Reader.vue)
  ↓
用户滚动
  ↓
handleScroll → updateProgress
  ↓
scheduleSave (防抖 2s)
  ↓
saveProgress (Reader.vue)
  ↓
updateProgress (books.ts)
  ↓
saveBooks → saveLibrary
```

### 3. 进度恢复流程
```
用户打开书籍
  ↓
loadBook
  ↓
restoreProgress (reading.ts)
  ↓
检查是否有 ReadingProgress 数据
  ├─ 有 → restoreFromReadingProgress (四级容错)
  │     ├─ 1. 章节标题匹配 + 偏移量定位
  │     ├─ 2. 上下文指纹校验（验证位置正确性）
  │     ├─ 3. 指纹不匹配 → 全文模糊搜索指纹
  │     └─ 4. 都失败 → 降级到章节开头，显示提示
  └─ 无 → 用 progress 百分比恢复
  ↓
loadUpToPosition (加载到目标位置)
  ↓
找到对应章节
  ↓
scrollToSavedPosition (滚动到目标位置)
  ↓
updateChapterFromDom (基于字符偏移更新当前章节)
```

## 性能优化

### 1. 大文件处理
- **分块读取**：TXT 文件每次只加载 10 万字符
- **按需加载**：滚动到底部时自动加载下一块
- **批量加载**：跳转到远位置时批量加载 20 块（200万字符）
- **内存管理**：使用 `txtClose` 释放资源
- **字符偏移对齐**：进度计算基于已加载内容长度，避免滚动位置错位

### 2. 渲染优化
- **虚拟滚动**：长列表使用虚拟滚动
- **图片懒加载**：EPUB 图片按需加载
- **防抖处理**：滚动事件防抖 2 秒保存

### 3. IPC 优化
- **减少数据传输**：只传输必要的数据
- **批量操作**：章节扫描一次性完成
- **缓存机制**：已打开文件缓存到 Map

## 安全设计

### 1. 沙箱模式
- 使用 `dangerouslyDisableSandbox: true` 绕过限制
- 通过 IPC 安全暴露 API
- 避免直接暴露 Node.js API

### 2. 数据验证
- 文件类型验证 (TXT/EPUB)
- 数据格式验证
- 错误处理和降级

### 3. 权限控制
- 只读取用户选择的文件
- 数据存储在用户数据目录
- 不访问系统敏感资源

## 扩展性设计

### 1. 插件系统
- 预留插件接口
- 支持自定义阅读器
- 支持自定义主题

### 2. 多格式支持
- 模块化文件解析器
- 易于添加新格式支持
- 统一的书籍数据结构

### 3. 云同步
- 预留云同步接口
- 支持多设备同步
- 支持在线书库

## 测试策略

### 1. 单元测试
- Store 方法测试
- 工具函数测试
- IPC 处理测试

### 2. 集成测试
- 书籍上传流程
- 阅读进度保存
- 章节跳转功能

### 3. E2E 测试
- 完整用户流程
- 跨平台兼容性
- 性能基准测试

## 部署方案

### 1. 打包配置
- 使用 electron-builder
- 支持 Windows/Mac/Linux
- 自动更新机制

### 2. 发布流程
- CI/CD 自动构建
- 多平台打包
- 签名和公证

### 3. 分发渠道
- GitHub Releases
- 官方网站下载
- 应用商店上架

## 维护计划

### 1. 版本管理
- 语义化版本控制
- 变更日志维护
- 向后兼容性保证

### 2. 问题跟踪
- GitHub Issues
- Bug 修复优先级
- 功能请求管理

### 3. 文档维护
- API 文档更新
- 用户手册完善
- 开发者指南

## 总结

Novel Reader 采用现代化的技术栈和架构设计，具有良好的性能、安全性和扩展性。通过模块化设计和清晰的职责划分，便于维护和扩展。未来将继续优化用户体验，增加更多功能。