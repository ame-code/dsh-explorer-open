// 直接运行 lib/launch.ps1，验证多选/文件夹的解析规则：
// 只有「有且仅有一个文件夹」时以该文件夹为工作区，其余情况用父目录并把选中项作为引用。
import assert from 'node:assert/strict'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

if (process.platform !== 'win32') throw new Error('此集成测试需要 Windows')

const POWERSHELL = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
const script = resolve('lib/launch.ps1')
const home = mkdtempSync(join(tmpdir(), 'dsh-resolve-home-'))
const work = mkdtempSync(join(tmpdir(), 'dsh-resolve-work-'))
const pendingPath = join(home, '.dsh', 'dsh-explorer-open', 'pending.json')
// 用 GUI 子系统的启动器当“假的 dsh 可执行文件”，无参数启动会立即静默退出，
// 以免真的把用户正在用的 dsh 拉起来。
const dummyExe = join(home, 'dummy.exe')

const demo = join(work, 'demo')
const demo2 = join(work, 'demo2')
const demo3 = join(work, 'demo3')
const subfolder = join(demo, 'sub folder')
const fileA = join(demo, 'a.txt')
const fileB = join(demo, 'b c.txt')
const outside = join(work, 'outside-target.txt')

function prepare() {
  copyFileSync(resolve('native/dsh-launch.exe'), dummyExe)
  mkdirSync(subfolder, { recursive: true })
  mkdirSync(demo2, { recursive: true })
  mkdirSync(demo3, { recursive: true })
  writeFileSync(fileA, 'a')
  writeFileSync(fileB, 'b')
  writeFileSync(outside, 'x')
}

function run(targets) {
  rmSync(pendingPath, { force: true })
  const child = spawnSync(
    POWERSHELL,
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...targets],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 20000,
      env: {
        ...process.env,
        USERPROFILE: home,
        // 指向假的 exe，避免真正唤起 dsh。
        DSH_EXPLORER_OPEN_EXE: dummyExe,
      },
    },
  )
  assert.ifError(child.error)
  assert.equal(child.status, 0, child.stderr)
  if (!existsSync(pendingPath)) return undefined
  return JSON.parse(readFileSync(pendingPath, 'utf8'))
}

try {
  prepare()

  const singleFolder = run([demo])
  assert.equal(singleFolder?.folder, demo, '单独一个文件夹应当作为工作区')
  assert.equal(singleFolder?.files, undefined, '单独一个文件夹不应带引用')

  const singleFile = run([fileA])
  assert.equal(singleFile?.folder, demo, '单个文件应当打开所在文件夹')
  assert.deepEqual(singleFile?.files, [fileA], '单个文件应当作为引用')

  const multiFiles = run([fileA, fileB])
  assert.equal(multiFiles?.folder, demo, '多个文件应当打开公共父文件夹')
  assert.deepEqual(multiFiles?.files, [fileA, fileB], '多个文件应当全部作为引用')

  const mixed = run([fileA, subfolder])
  assert.equal(mixed?.folder, demo, '文件+文件夹也按父文件夹打开')
  assert.deepEqual(mixed?.files, [fileA, subfolder], '文件夹在多选里按引用处理')

  const multiFolders = run([demo2, demo3])
  assert.equal(multiFolders?.folder, work, '多个文件夹应当打开它们的公共父文件夹')
  assert.deepEqual(multiFolders?.files, [demo2, demo3], '多个文件夹都按引用处理')

  const withOutside = run([fileA, outside])
  assert.equal(withOutside?.folder, demo)
  assert.deepEqual(withOutside?.files, [fileA], '工作区外的选中项应被丢弃')

  const missing = run([join(demo, 'nope.txt')])
  assert.equal(missing, undefined, '不存在的目标不产生请求')

  console.log('PASS 单选文件夹 → 作为工作区，无引用')
  console.log('PASS 单选文件 / 多选文件 / 多选含文件夹 / 多选文件夹 / 混入工作区外 / 不存在目标')
} finally {
  rmSync(home, { recursive: true, force: true })
  rmSync(work, { recursive: true, force: true })
}
