// 这个 chunk 可能在同一个页面里被执行多次：启动时被重复注入，或者热重载（HMR）把旧工厂
// 删掉后重新执行。这两种情况的处理正好相反，所以不能用一个页面级标记一概挡住——
// 挡住热重载那一次执行，client-modules 就会报 "loaded without registering"。
;(function () {
  // 这个 id 必须与 npm 包名完全一致：client-modules 加载完 chunk 后会按包名查找注册记录，
  // 对不上同样报 "loaded without registering ... via __ModuleLoader__.load"。
  var ID = '@reed-io/dsh-explorer-open'

  var registration = {
    id: ID,
    factory(require) {
      const REQUEST_URL = '/api/plugins/dsh-explorer-open/request'
      const ACK_URL = '/api/plugins/dsh-explorer-open/ack'
      // 自定义请求头：跨站页面无法在不触发预检的情况下带上它，
      // 可以挡住别的网页偷偷 GET 掉排队中的请求。
      const REQUEST_HEADER = 'x-dsh-explorer-open'
      const POLL_MS = 1000

      return {
        inject: ['uiWorkspace', 'sessions', 'workspaces'],
        apply(ctx) {
          const log = (message, error) => {
            if (error === undefined) console.info(`[dsh-explorer-open] ${message}`)
            else console.warn(`[dsh-explorer-open] ${message}`, error)
          }

          /** 把处理进度回报给宿主（写 trace.log），失败不影响主流程。 */
          function ack(stage, detail) {
            try {
              const url = `${ACK_URL}?stage=${encodeURIComponent(stage)}&detail=${encodeURIComponent(detail ?? '')}`
              void fetch(url, { cache: 'no-store', headers: { [REQUEST_HEADER]: '1' } })
            } catch {
              // 忽略
            }
          }

          /** 打开工作区（已存在则复用），在其中新建一个会话，再切过去。 */
          async function handle(folder, files, folderSet) {
            // create 对同一路径是幂等的：有就返回已有的，没有才新建
            const workspace = await ctx.workspaces.create({ path: folder })
            const workspaceId = workspace.workspaceId

            let sessionId
            try {
              // 不关心有没有旧会话：每次都新建一个
              sessionId = await ctx.sessions.create({ workspaceId, cwd: workspace.path })
            } catch (error) {
              log(`新建会话失败，改为打开工作区: ${folder}`, error)
              await ctx.uiWorkspace.openWorkspace(workspaceId)
              return
            }

            try {
              ctx.uiWorkspace.openSession(sessionId)
            } catch (error) {
              log(`切换到新会话失败，改为打开工作区: ${folder}`, error)
              await ctx.uiWorkspace.openWorkspace(workspaceId)
              return
            }
            log(`已打开: ${folder} → 会话 ${sessionId}`)

            if (files.length > 0) await seedFileReferences(workspace.path, sessionId, files, folderSet)
          }

          /**
           * 把被点中的文件写成草稿里的 @引用。
           * 引用按会话 cwd 解析，所以只接受位于工作区之内的文件；含空格的路径用 @"..." 形式。
           * 文件夹引用要带结尾 `/`，否则 DSH 不会渲染成蓝色文件引用。
           */
          function relativeMention(cwd, file, isDir) {
            const trim = (path) => path.replace(/[\\/]+$/u, '')
            const base = trim(cwd)
            const target = trim(file)
            const lower = (path) => path.toLowerCase()
            if (lower(target) === lower(base)) return undefined
            const prefix = lower(target).startsWith(`${lower(base)}\\`) || lower(target).startsWith(`${lower(base)}/`)
            if (!prefix) return undefined
            const relative = target.slice(base.length + 1)
            const reference = isDir ? `${relative}/` : relative
            return `${/\s/u.test(relative) ? `@"${reference}"` : `@${reference}`} `
          }

          /**
           * 把所有被点中的文件/文件夹写成草稿里的 @引用。
           * 多个引用拼成一段 prompt；不在工作区内的项会被跳过。
           */
          async function seedFileReferences(cwd, sessionId, files, folderSet) {
            const mentions = []
            for (const file of files) {
              const isDir = folderSet !== undefined && folderSet.has(file.toLowerCase())
              const mention = relativeMention(cwd, file, isDir)
              if (mention === undefined) {
                log(`不在工作区内，跳过引用: ${file}`)
                continue
              }
              mentions.push(mention)
            }
            if (mentions.length === 0) return
            const prompt = mentions.join('')
            const label = mentions.map((mention) => mention.trim()).join(' ')

            let input
            try {
              input = ctx.get('conversation')?.input
            } catch {
              input = undefined
            }
            if (input?.requestDraftInitialization === undefined) {
              log(`当前界面不支持预置草稿，跳过引用: ${label}`)
              return
            }

            // 新会话刚建好时 binding 可能还没就绪，短暂重试几次再写草稿。
            for (let attempt = 0; attempt < 20; attempt += 1) {
              const binding = ctx.sessions.binding?.(sessionId)
              if (binding !== undefined) {
                try {
                  const result = input.requestDraftInitialization(binding, {
                    prompt,
                    clearPreviousDraft: true,
                  })
                  if (result !== 'blocked') {
                    log(`已在草稿中引用: ${label}`)
                    return
                  }
                } catch (error) {
                  log(`写入草稿失败: ${label}`, error)
                  return
                }
              }
              await new Promise((resolve) => setTimeout(resolve, 100))
            }
            log(`草稿未就绪，跳过引用: ${label}`)
          }

          async function poll() {
            let data
            try {
              const res = await fetch(REQUEST_URL, { cache: 'no-store', headers: { [REQUEST_HEADER]: '1' } })
              if (!res.ok) return
              data = await res.json()
            } catch {
              return
            }
            if (data?.status !== 'open' || !Array.isArray(data.requests)) return
            for (const request of data.requests) {
              if (request === null || typeof request.folder !== 'string') continue
              const files = Array.isArray(request.files)
                ? request.files.filter((item) => typeof item === 'string')
                : typeof request.file === 'string'
                  ? [request.file]
                  : []
              // 宿主额外标注的文件夹集合：这些引用要写成 `@文件夹/`
              const folders = Array.isArray(request.folders)
                ? request.folders.filter((item) => typeof item === 'string')
                : []
              const folderSet = new Set(folders.map((item) => item.toLowerCase()))
              const label = files.length > 0 ? files.join(', ') : request.folder
              ack('start', label)
              try {
                await handle(request.folder, files, folderSet)
                ack('ok', label)
              } catch (error) {
                ack('fail', `${file ?? request.folder} :: ${error?.message ?? error}`)
                log(`打开失败: ${request.folder}`, error)
              }
            }
          }

          let busy = false
          async function tick() {
            if (busy) return
            busy = true
            try {
              await poll()
            } finally {
              busy = false
            }
          }

          ctx.effect(() => {
            void tick()
            const timer = setInterval(() => void tick(), POLL_MS)
            return () => clearInterval(timer)
          })
        },
      }
    },
  }

  var loader = window.__ModuleLoader__

  // 队列模式：页面刚启动、模块系统还没 create。重复注入时只入队一次，否则 boot 时
  // client-modules 会抛 duplicate factory registration，整个 web 起不来。
  if (loader.mode === 'queue' && Array.isArray(loader.pendingQueue)) {
    if (loader.pendingQueue.some(function (item) { return item.id === ID })) return
    loader.load(registration)
    return
  }

  // 已经 boot 过：热重载会先删掉旧工厂再重新执行本 chunk，这时必须重新注册。真正重复注入
  // 时 load 会抛 duplicate factory registration，只有这一种错误可以忽略。
  try {
    loader.load(registration)
  } catch (error) {
    if (!String((error && error.message) || error).includes('duplicate factory registration')) throw error
  }
})()

