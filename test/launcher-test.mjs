// 直接运行打包的原生程序，验证 GUI 子系统、子进程无控制台及参数传递。
import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { menuCommand } from '../lib/registry.js'

if (process.platform !== 'win32') throw new Error('此集成测试需要 Windows')
const binary = resolve('native/dsh-launch.exe')
const pe = readFileSync(binary)
const header = pe.readUInt32LE(0x3c)
assert.equal(pe.readUInt16LE(header + 24 + 68), 2, '必须使用 Windows GUI 子系统')
const dir = mkdtempSync(join(tmpdir(), 'dsh launcher 中文 空格 '))
const exe = join(dir, 'dsh-launch.exe')
const resultPath = join(dir, 'result.json')

// 用 windowsVerbatimArguments 拼出和注册表命令一样的原始命令行。
function runCommandLine(argsTail, label) {
  rmSync(resultPath, { force: true })
  const child = spawnSync(exe, [argsTail], {
    argv0: `"${exe}"`,
    windowsVerbatimArguments: true,
    timeout: 10000,
  })
  assert.ifError(child.error)
  assert.equal(child.status, 0)
  const deadline = Date.now() + 15000
  while (!existsSync(resultPath) && Date.now() < deadline) {
    // PowerShell 启动有延迟，轮询等待结果文件
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100)
  }
  assert.ok(existsSync(resultPath), `${label}: PowerShell 必须执行到参数记录步骤`)
  return JSON.parse(readFileSync(resultPath, 'utf8'))
}

try {
  copyFileSync(binary, exe)
  // BOM 使 Windows PowerShell 5.1 能正确读取含中文目录的测试脚本。
  writeFileSync(join(dir, 'launch.ps1'), '\ufeff' + `param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Targets)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition 'public static class Probe { [System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern System.IntPtr GetConsoleWindow(); }'
$data = @{ targets = @($Targets); console = [Probe]::GetConsoleWindow().ToInt64() } | ConvertTo-Json -Compress
[IO.File]::WriteAllText((Join-Path $PSScriptRoot 'result.json'), $data, [Text.UTF8Encoding]::new($false))
`)
  // 单目标：覆盖盘符根、含空格/特殊字符、UNC、结尾反斜杠（文件夹空白处命令追加 \\.）。
  for (const target of ['C:\\', 'C:\\中文 目录\\file & $name(1).md', '\\\\server\\share\\', 'C:\\directory\\']) {
    const command = menuCommand(exe).replace('%V', target)
    const argsTail = command.slice(`"${exe}" `.length)
    const result = runCommandLine(argsTail, `单目标 ${target}`)
    assert.deepEqual(result.targets, [target])
    assert.equal(result.console, 0, 'PowerShell 不应分配控制台窗口')
    console.log(`PASS 无控制台且参数完整：${target}`)
  }

  // 多目标：经典多选（MultiSelectModel=Player + %*）会一次传入多个参数。
  {
    const targets = ['C:\\dir\\a.txt', 'C:\\dir\\sub folder', 'C:\\dir\\b c.txt']
    const argsTail = targets.map((item) => `"${item}"`).join(' ')
    const result = runCommandLine(argsTail, '多目标')
    assert.deepEqual(result.targets, targets, '多个选中项必须完整传给 launch.ps1')
    assert.equal(result.console, 0, 'PowerShell 不应分配控制台窗口')
    console.log(`PASS 多目标参数完整：${targets.join(' | ')}`)
  }

  console.log('PASS 原生启动器为 GUI 子系统')
} finally {
  rmSync(dir, { recursive: true, force: true })
}
