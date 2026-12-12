// 客户端逻辑自测：用假的 dsh 服务 + 假的 fetch，验证调用顺序与参数
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

let mod
const fakeWindow = {
  __ModuleLoader__: {
    load({ id, factory }) {
      mod = factory(() => {})
      mod.id = id
    },
  },
}

let failures = 0
const ok = (cond, label) => {
  if (!cond) failures++
  console.log(cond ? `PASS ${label}` : `FAIL ${label}`)
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function run(label, { payload, failStart }) {
  const calls = []
  const ctx = {
    workspaces: {
      async create(input) {
        calls.push(['workspaces.create', input])
        return { workspaceId: 'ws-1', path: input.path, title: 't' }
      },
    },
    uiWorkspace: {
      // DSH 0.3 起草稿初始化走 startSession(workspaceId, options)
      startSession(workspaceId, options) {
        calls.push(['uiWorkspace.startSession', workspaceId, options])
        if (failStart) throw new Error('startSession failed')
      },
      async openWorkspace(id) {
        calls.push(['uiWorkspace.openWorkspace', id])
      },
    },
    effect(fn) {
      return fn()
    },
  }

  const origFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    calls.push(['fetch', url, init?.headers])
    return { ok: true, json: async () => payload }
  }
  globalThis.window = fakeWindow
  try {
    const loaded = (await import(`data:text/javascript,${encodeURIComponent(source)}`)).default
    void loaded
  } catch {}
  // 上面的动态 import 只为了拿到模块；真正执行发生在 factory 里
  globalThis.window = fakeWindow
  mod = undefined
  // 页面每次刷新都是新的 window，插件的一次性注册标记也要跟着重置
  delete fakeWindow.__dshExplorerOpenClientRegistered
  // 重新加载一次（module 缓存按 url，所以加个 hash）
  await import(`data:text/javascript,${encodeURIComponent(source)}#${Math.random()}`)
  const controller = mod.apply(ctx)
  await sleep(1500)
  globalThis.fetch = origFetch
  return { calls, controller }
}

console.log('--- 正常路径 ---')
const a = await run('ok', { payload: { status: 'open', requests: [{ folder: 'E:\\demo', token: 't', at: 1 }] } })
console.log(a.calls.map((c) => JSON.stringify(c)).join('\n'))
ok(mod.id === '@reed-io/dsh-explorer-open', '注册 id 与包名一致')
ok(a.calls.some((c) => c[0] === 'workspaces.create' && c[1].path === 'E:\\demo'), '调用 workspaces.create({path})')
ok(a.calls.some((c) => c[0] === 'uiWorkspace.startSession' && c[1] === 'ws-1'), '调用 uiWorkspace.startSession(workspaceId)')
ok(a.calls.some((c) => c[0] === 'fetch' && c[2] && c[2]['x-dsh-explorer-open'] === '1'), '轮询带上自定义请求头')

console.log('--- 空闲时不该有动作 ---')
const b = await run('idle', { payload: { status: 'idle', requests: [] } })
ok(b.calls.filter((c) => c[0] !== 'fetch').length === 0, '空闲时只轮询不动作')

console.log('--- startSession 失败 → 退回 openWorkspace ---')
const c = await run('fail-start', { payload: { status: 'open', requests: [{ folder: 'E:\\demo2', token: 't', at: 1 }] }, failStart: true })
ok(c.calls.some((x) => x[0] === 'uiWorkspace.openWorkspace' && x[1] === 'ws-1'), 'startSession 失败时打开工作区')

console.log('--- 文件右键 → 草稿里预置 @ 引用 ---')
const e = await run('file', {
  payload: { status: 'open', requests: [{ folder: 'E:\\demo4', token: 't', at: 1, file: 'E:\\demo4\\sub\\a b.txt' }] },
})
const fileStart = e.calls.find((x) => x[0] === 'uiWorkspace.startSession')
ok(fileStart !== undefined && fileStart[1] === 'ws-1', `startSession 绑定到工作区 (${fileStart?.[1]})`)
ok(fileStart?.[2]?.prompt === '@"sub\\a b.txt" ', `含空格的相对路径用引号形式 (${JSON.stringify(fileStart?.[2]?.prompt)})`)
ok(fileStart?.[2]?.clearPreviousDraft === true, '覆盖旧草稿')

console.log('--- 文件在工作区之外 → 不写引用 ---')
const f = await run('outside', {
  payload: { status: 'open', requests: [{ folder: 'E:\\demo5', token: 't', at: 1, file: 'D:\\other\\x.txt' }] },
})
const outsideStart = f.calls.find((x) => x[0] === 'uiWorkspace.startSession')
ok(outsideStart !== undefined && outsideStart[2]?.prompt === undefined, '工作区外的文件不写引用')
ok(f.calls.some((x) => x[0] === 'uiWorkspace.startSession'), '工作区外的文件仍然打开会话')

console.log('--- 多选文件 → 草稿里预置多个 @ 引用 ---')
const g = await run('multi', {
  payload: {
    status: 'open',
    requests: [
      { folder: 'E:\\demo6', token: 't', at: 1, files: ['E:\\demo6\\a.txt', 'E:\\demo6\\sub\\b c.txt', 'E:\\demo6\\sub'], folders: ['E:\\demo6\\sub'] },
    ],
  },
})
const multi = g.calls.find((x) => x[0] === 'uiWorkspace.startSession')
ok(multi !== undefined, '多选时调用 startSession')
ok(multi?.[1] === 'ws-1', `多选绑定到工作区 (${multi?.[1]})`)
ok(
  multi?.[2]?.prompt === '@a.txt @"sub\\b c.txt" @sub/ ',
  `多选引用（文件夹带结尾斜杠）拼接 (${JSON.stringify(multi?.[2]?.prompt)})`,
)

console.log('--- 含空格的文件夹引用 ---')
const g2 = await run('folder-space', {
  payload: {
    status: 'open',
    requests: [
      { folder: 'E:\\demo6', token: 't', at: 1, files: ['E:\\demo6\\sub folder'], folders: ['E:\\demo6\\sub folder'] },
    ],
  },
})
const spaceFolder = g2.calls.find((x) => x[0] === 'uiWorkspace.startSession')
ok(spaceFolder?.[2]?.prompt === '@"sub folder/" ', `含空格文件夹引用 (${JSON.stringify(spaceFolder?.[2]?.prompt)})`)

console.log('--- 多选里混入工作区外的项 → 只引用工作区内的 ---')
const h = await run('multi-outside', {
  payload: {
    status: 'open',
    requests: [{ folder: 'E:\\demo7', token: 't', at: 1, files: ['E:\\demo7\\a.txt', 'D:\\other\\x.txt'] }],
  },
})
const mixed = h.calls.find((x) => x[0] === 'uiWorkspace.startSession')
ok(mixed?.[2]?.prompt === '@a.txt ', `工作区外的项被跳过 (${JSON.stringify(mixed?.[2]?.prompt)})`)

console.log('--- 全部选中项都在工作区外 → 不写引用但仍开会话 ---')
const i = await run('all-outside', {
  payload: { status: 'open', requests: [{ folder: 'E:\\demo8', token: 't', at: 1, files: ['D:\\x.txt', 'D:\\y.txt'] }] },
})
const allOutside = i.calls.find((x) => x[0] === 'uiWorkspace.startSession')
ok(allOutside !== undefined && allOutside[2]?.prompt === undefined, '全在工作区外时不写引用')
ok(i.calls.some((x) => x[0] === 'uiWorkspace.startSession'), '全在工作区外时仍然打开会话')

console.log('--- 启动阶段重复注入（queue 模式）---')
{
  // 页面刚启动时 __ModuleLoader__ 处于 queue 模式：chunk 被注入两次只能入队一次，
  // 否则 boot 时 client-modules 会抛 duplicate factory registration，整个 web 起不来。
  const pendingQueue = []
  globalThis.window = {
    __ModuleLoader__: {
      mode: 'queue',
      pendingQueue,
      load(registration) {
        pendingQueue.push(registration)
      },
    },
  }
  await import(`data:text/javascript,${encodeURIComponent(source)}#queue-a-${Math.random()}`)
  await import(`data:text/javascript,${encodeURIComponent(source)}#queue-b-${Math.random()}`)
  ok(pendingQueue.length === 1, `重复注入只入队一次 (入队 ${pendingQueue.length} 条)`)
  ok(pendingQueue[0]?.id === '@reed-io/dsh-explorer-open', '入队 id 与包名一致')
}

console.log('--- 热重载后重新执行（live 模式）---')
{
  // 回归用例：HMR 会先删掉旧工厂再把 chunk 重新执行一遍。这次执行必须真的重新注册，
  // 否则 client-modules 报 "loaded without registering"，页面插件加载失败。
  const factories = new Map()
  globalThis.window = {
    __ModuleLoader__: {
      mode: 'live',
      load({ id, factory }) {
        if (factories.has(id)) {
          throw new Error(`client-modules: duplicate factory registration for "${id}" (bundle executed twice without invalidate?)`)
        }
        factories.set(id, factory)
      },
    },
  }
  await import(`data:text/javascript,${encodeURIComponent(source)}#live-a-${Math.random()}`)
  ok(factories.has('@reed-io/dsh-explorer-open'), '首次执行注册工厂')

  // 模拟 HMR invalidate：删掉旧工厂
  factories.delete('@reed-io/dsh-explorer-open')
  await import(`data:text/javascript,${encodeURIComponent(source)}#live-b-${Math.random()}`)
  ok(factories.has('@reed-io/dsh-explorer-open'), '热重载后重新注册工厂，不再被页面级标记挡住')

  // 真正重复注入（工厂还在）：只能吞掉这一种错误，别的错误要照常抛出
  let threw = false
  try {
    await import(`data:text/javascript,${encodeURIComponent(source)}#live-c-${Math.random()}`)
  } catch {
    threw = true
  }
  ok(!threw, '工厂仍在时重复注入不抛错')
}

console.log('--- 其它错误必须继续抛出 ---')
{
  globalThis.window = {
    __ModuleLoader__: {
      mode: 'live',
      load() {
        throw new Error('client-modules: something else broke')
      },
    },
  }
  let message = ''
  try {
    await import(`data:text/javascript,${encodeURIComponent(source)}#err-${Math.random()}`)
  } catch (error) {
    message = error?.cause?.message ?? error?.message ?? ''
  }
  ok(message.includes('something else broke'), `非重复注册的错误照常抛出 (${message})`)
}

console.log('DONE')
process.exit(failures ? 1 : 0)
