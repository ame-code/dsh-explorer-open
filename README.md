# dsh-explorer-open

在 Windows 资源管理器的右键菜单里加一条 **「通过 dsh 打开」**：点一下就在 [DeepSeek Harness](https://github.com/deepseek-ai) 里打开这个文件夹（没有工作区就新建），并开一个新会话。

Win11 的**新式简洁菜单**和**旧式完整菜单**里都有这一条，都带图标。

- 仓库：<https://github.com/ame-code/dsh-explorer-open>
- npm：`@reed-io/dsh-explorer-open`

![在文件上右键选「通过 dsh 打开」，新会话的输入框里已经带着该文件的 @引用](docs/demo.png)

## 功能

| 在哪儿右键 | 打开的文件夹 | 放进新会话的草稿 |
| --- | --- | --- |
| 文件夹空白处 | 当前文件夹 | 无 |
| 文件夹图标上（只选中一个） | 这个文件夹 | 无 |
| 任意文件上（只选中一个） | 文件所在的文件夹 | `@文件名` 引用（工作区之外的路径不引用） |
| 选中多个文件/文件夹 | 第一个选中项所在的文件夹 | 每个选中项各一条 `@引用`（文件夹也按引用处理） |

- 多选时只有**有且仅有一个文件夹**才以该文件夹作为工作区；多个文件、多个文件夹、文件与文件夹混选，都以父文件夹为工作区，位于其中的选中项全部写进草稿。
- 文件夹作为引用时写成 `@文件夹/`（结尾带 `/`），这样 DSH 才会渲染成蓝色的文件引用。
- 每次都**新建会话**并切过去；工作区按完整路径复用，不会重复创建。
- dsh 没开时会先把它拉起来，请求排队等页面连上再执行。
- 插件停用/卸载时会**自己拆掉菜单**（旧式注册表键 + Win11 新式 MSIX 包），不留垃圾。

## 状态

当前 **0.1.x**：功能可用，但接口（`/api/plugins/...` 路径、`~/.dsh/dsh-explorer-open/` 状态目录、`DSH_EXPLORER_OPEN_*` 环境变量）和安装方式都还可能变，破坏性改动不保证向后兼容。

原生组件（`win11/`）有独立的版本号，见 `native/version.txt`；JS 侧版本见 `package.json`。

## 兼容性

| dsh 版本 | 状态 |
| --- | --- |
| 0.2.2-rc.1 | 实测通过：右键菜单 → 新会话 → 文件 `@引用` 全流程 |
| 0.2.2-rc.2 | 源码契约核对通过（与 rc.1 逐文件一致） |
| 0.2.2-rc.3 | 实测通过：升级到 rc.3 后菜单键、MSIX、唤醒链路均正常 |
| 0.3.0-rc.1 | 源码契约核对通过：`ModuleLoader`、workspace/session 服务、`startSession`、`requestDraftInitialization`、`webServer.register` 均在；真机右键回归待补 |
| 0.4.0-alpha.1 | 源码契约核对通过：`ModuleLoader`、`workspaces.create`、`uiWorkspace.startSession`、`webServer.register` 均保留；真机右键回归待补 |

0.3.0-rc.1 的关键核对点：`window.__ModuleLoader__` 仍有 `queue`/`live` 两种模式与 `pendingQueue`；`uiWorkspace.startSession(workspaceId, { prompt, clearPreviousDraft })` 可用（草稿在导航发布前初始化）；`workspaces.create({ path })`、`sessions.create/binding`、`conversation.input.requestDraftInitialization`、`webServer.register` 的 `exact` 资源路由均保留。

0.4.0-alpha.1 的关键核对点：workspace 环境化改的是 Host 侧 `Workspace` 对象，客户端 `WorkspaceView.path` 仍在（表示工作区默认环境的主目录），`workspaces.create({ path })` 仍返回它；`uiWorkspace.startSession(workspaceId, { prompt, clearPreviousDraft })`、`window.__ModuleLoader__.mode`/`pendingQueue`、`webServer.register` 的 `exact` 资源路由都保留。

从 0.1.10 起声明 `engines.dsh: ">=0.2.2-rc.3 <0.5.0-0"`：DSH 会按它决定是否加载本插件。

## 发布 npm 包

在 GitHub 发布 Release 后，`.github/workflows/publish.yml` 会通过 npm trusted publishing（OIDC）自动发布同版本的 npm 包。

- 触发事件是 `release: published`；工作流会校验 Release 标签（去掉可选的 `v` 前缀）与 `package.json` 的 `version` 一致。
- 在 npmjs.com 该包的 Trusted Publisher 设置中，Workflow filename 填 `publish.yml`，Environment name 留空；工作流只申请 `id-token: write`，不需要 `NPM_TOKEN`。
- 工作流使用 Node 24（npm ≥ 11.5.1，满足 trusted publishing 的版本要求），npm 会自动生成 provenance。

## 安装

### 从 npm 安装（推荐）

在 dsh 的插件设置里安装 `@reed-io/dsh-explorer-open`，或让 agent 执行安装（bundle 安装入口接受 npm 包名）。

首次启用时会自动装 Win11 新式菜单所需的 MSIX 包。原生菜单就绪后，插件会移除经典注册表回退项，避免旧式菜单里同时出现两个「通过 dsh 打开」。Windows 10 或原生菜单安装失败时，仍保留经典入口。

这个包的签名用的是项目自签证书，它不在系统受信根里，所以第一次会被 Windows 拒绝（`0x800B0109`）。

插件会自己处理这件事：检测到证书未受信时，它会拉起 `native/trust-cert.ps1`（脚本自己提权，导入证书到 `LocalMachine\TrustedPeople`），然后轮询重试安装，装好即刷新资源管理器。多数情况下你不用敲任何命令，最多在弹出授权窗口时点一下「是」。

规则细节：

- 只有**装成功**才记冷却；失败或超时会清掉标记，下次启动 dsh 继续重试（不会一失手就锁 12 小时）。
- 12 小时内最多自动尝试一次，避免反复打扰；等待期间旧式菜单一直可用。
- 提权走不通时（例如 UAC 被策略关掉、账户是标准用户、子进程被回收），插件会在 `~/.dsh/dsh-explorer-open/NEED-TRUST.txt` 写一份说明，里面就是一条可以直接粘贴的管理员命令；每一步的日志在 `%LOCALAPPDATA%\dsh-explorer-open-trust.log`。
- 不想让插件自动提权：设 `DSH_EXPLORER_OPEN_NO_ELEVATE=1`，此时只写上面那份说明。
- 只想要旧式菜单、完全不装 MSIX：设 `DSH_EXPLORER_OPEN_NO_MSIX=1`。

### 从源码/本地目录安装

```powershell
# 仓库本身就是插件包（package.json 在根目录）
dsh plugin --profile desktop add E:\work\tools\dsh-explorer-open
```

`dsh plugin` 只是把参数转发给 profile 目录里的 pnpm，它会往 `dependencies` 写一条，但**不会**改 `dsh.profile.bundles`。要把插件挂上启动列表，还得在同一个 `package.json` 的 `dsh.profile.bundles` 数组里加一项 `"@reed-io/dsh-explorer-open"`（用界面安装时会自动写这两处）。

改过代码后要重启 dsh 才会重新加载宿主侧插件；客户端 bundle 需要刷新页面。

## 工作原理

```
资源管理器右键
   ├─ 旧式菜单：HKCU\Software\Classes\{Directory\Background, Directory, *}\shell\OpenWithDsh
   │     └─ dsh-launch.exe → powershell -File launch.ps1 （GUI 启动器，CREATE_NO_WINDOW）
   └─ 新式菜单：MSIX 包身份 + 原生 IExplorerCommand
         └─ 同一个 launch.ps1
                ↓
   %USERPROFILE%\.dsh\dsh-explorer-open\pending.json   {folder, files?[], token, at}
                ↓  宿主侧插件每 300ms 扫描
   GET /api/plugins/dsh-explorer-open/request          （带 x-dsh-explorer-open 头）
                ↓  页面侧插件每 1s 轮询
   workspaces.create → sessions.create → uiWorkspace.openSession
                ↓  文件/多选时
   conversation.input.requestDraftInitialization(binding, { prompt: '@文件A @文件B', clearPreviousDraft: true })
```

- 从 0.1.7 起，经典菜单通过原生 GUI 启动器创建无控制台的 PowerShell 进程，修复点击时命令行窗口闪现（[#2](https://github.com/ame-code/dsh-explorer-open/issues/2)）。Win11 新式菜单原本已使用 `CREATE_NO_WINDOW`。首次信任证书所需的管理员授权仍正常显示。
- 多选依赖：Win11 新式菜单把 `IShellItemArray` 里的全部选中项交给 `launch.ps1`；经典菜单在 `Directory` / `*` 两个键写 `MultiSelectModel=Player` 并用 `%*`，保证只启动一个进程、一次收到全部选中项。工作区与引用项统一由 `launch.ps1` 决定。
- 启动器用 PowerShell 5.1 写 UTF-8（**无 BOM**）、先写临时文件再改名，页面不会读到半个 JSON。
- `/api/...` 路由要求自定义请求头，跨站页面带不上它（会先触发预检），因此别的网页没法领走排队中的请求。
- dsh 可执行文件位置由插件写进 `config.json`，启动器按 config → `DSH_EXPLORER_OPEN_EXE` → 常见安装路径的顺序查找。

## win11/ 原生组件

Win11 新式菜单不接受「注册表 + exe」的旧式扩展，必须是一个**有包身份、已签名、且 DLL 内嵌了 msix 身份清单**的 COM 组件。`win11/` 就是这个组件：

```
win11/
├─ src/dsh_open_with.cpp   IExplorerCommand 实现（GetTitle/GetIcon/GetState/Invoke）
├─ src/stub.cpp           满足清单的占位 exe（Windows.FullTrustApplication 入口，永不被启动）
├─ src/test-host.cpp      不经过资源管理器的自测宿主
├─ src/msix.manifest      DLL 内嵌的 msix 身份（publisher/packageName/applicationId）
├─ src/msix.rc            把上面那份清单编进 PE 资源
├─ assets/dsh.ico         菜单图标
├─ package/AppxManifest.xml  MSIX 清单：comServer + fileExplorerContextMenus
├─ build.sh               构建 → 签名 → 打包 → 同步到 ../native/
├─ install-msix.ps1 / uninstall-msix.ps1
└─ trust-cert.ps1 / trust-cert.bat   把自签证书导入受信存储
```

重新构建（需要 MinGW-w64、`windres`、Windows SDK BuildTools 的 `makeappx`/`signtool`，以及 `Cert:\CurrentUser\My` 里的 `CN=DshOpenWith` 证书）：

```bash
cd win11
bash build.sh
```

`build.sh` 会把签名好的 `DshOpenWith.msix`、`dsh-open-with.cer` 和 `version.txt` 复制到 `../native/`，插件启用时按 `version.txt` 决定要不要重装。

### 踩过的坑（都已在代码里修掉）

1. **清单里的 GUID 不能带花括号**，否则 `Add-AppxPackage` 报 `0x80080204 / 0xC00CE169`。
2. **DLL 必须内嵌 msix 身份清单**，否则资源管理器根本不会加载这个 COM 类（表现为"装好了但菜单里没有"）。
3. DLL 必须 `-static` 链接：包目录里没有 `libwinpthread-1.dll`。
4. `GetState` 不要依赖选中项解析结果：新式菜单取「文件夹空白处」时 `IShellItemArray` 是空的，返回 `ECS_HIDDEN` 会把菜单项藏起来。恒返回 `ECS_ENABLED`，路径解析放到 `Invoke`。
5. AppX 代理进程里 `GetModuleFileNameW(NULL)` 返回的是代理进程的路径，图标要按 `DllMain` 保存的 `hinst` 取自身目录。
6. 自签证书必须进 `LocalMachine\TrustedPeople`；`CurrentUser\Root` / `CurrentUser\TrustedPeople` 都不够。

## 开发

```bash
# 宿主侧：注册表、待办扫描、HTTP 路由、启用/停用清理
# USERPROFILE 指向一个空目录（要用 Windows 路径写法），DSH_EXPLORER_OPEN_TEST_HOME=1 是防误跑的开关
USERPROFILE='E:\tmp\dsh-explorer-open-home' DSH_EXPLORER_OPEN_TEST_HOME=1 \
DSH_EXPLORER_OPEN_REG_BASE='HKCU\Software\Classes\__dsh_explorer_open_test' \
DSH_EXPLORER_OPEN_NO_MSIX=1 node test/host-test.mjs

# 页面侧：调用顺序、参数、@引用拼装、失败回退
node test/client-test.mjs

# 选择解析：单选文件夹/单选文件/多选/含文件夹/工作区外过滤（直接跑 launch.ps1）
node test/launch-resolve-test.mjs
```

客户端测试用假的 ctx / fetch；选择解析测试只操作系统临时目录。它们都不会碰真实的菜单和 MSIX 包。`npm test` 会依次跑菜单、启动器、选择解析、客户端和宿主测试（宿主测试需要上面的隔离环境变量）。

经典菜单的 GUI 启动器可单独构建和验证（Windows x64，构建需要 MinGW-w64 的 `g++.exe`）：

```powershell
npm run build:launcher
node test/launcher-test.mjs
```

集成测试实际运行原生程序，检查 GUI 子系统、PowerShell 没有控制台句柄，以及中文/空格/特殊字符/根目录参数完整传递。打包包含预编译启动器，安装插件不需要编译器。

- `HANDOFF.md`：开发笔记（决策记录、踩坑、待办），中文。
- `win11/build/` 与 `.probe/` 是构建产物和本地临时目录，不纳入版本库。

## 排查

点菜单后如果只把 dsh 窗口调到前面、没有打开工作区，先看两个地方：

1. `~/.dsh/dsh-explorer-open/trace.log` —— 宿主记录页面何时取走请求（`poll served=...`）、页面回报的处理结果（`ack stage=start|ok|fail`）。
   - 只有 `poll served` 没有 `ack`：页面里的客户端没跑起来，刷新页面（Ctrl+R）或重启 dsh。
   - `ack stage=fail`：带的是失败原因，多半是工作区/会话服务报错。
   - 连 `poll served` 都没有：请求没到宿主，检查 `~/.dsh/dsh-explorer-open/pending.json` 是否被写出来
     （经典菜单先启动固定目录里的 `dsh-launch.exe`，再执行 `launch.ps1`；Win11 新式菜单走 MSIX 里的 `DshOpenWith.dll`，两者都执行这个目录里的脚本）。
2. `LOCALAPPDATA%\dsh-explorer-open-command.log` —— 只有设了 `DSH_EXPLORER_OPEN_DEBUG=1` 时，原生组件才写这个日志。

## 已知限制

- 只在 Windows 上工作（注册表 + MSIX + 资源管理器）。
- `*` 键会让这一条出现在**所有**文件类型上，包括没有关联程序的。
- 从搜索结果等跨多个目录多选时，只有与第一个选中项同一父目录下的项会被引用，其余项会被忽略。
- 以管理员权限运行的资源管理器不会显示用户级（HKCU）菜单项。
- 新式菜单需要证书受信；分发第三方时应该用正式代码签名证书，而不是自签。

## License

MIT
