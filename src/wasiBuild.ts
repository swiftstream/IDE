import * as fs from 'fs'
import * as path from 'path'
import { randomBytes } from 'crypto'

export interface WasiBuildConfiguration {
    swiftSDK: string
    targetTriple: string
}

const legacyWasiBuildConfiguration: WasiBuildConfiguration = {
    swiftSDK: 'wasm32-unknown-wasi',
    targetTriple: 'wasm32-unknown-wasi'
}

export function getWasiBuildConfiguration(v5Mode: boolean, artifactURL: string | undefined): WasiBuildConfiguration {
    if (v5Mode || !artifactURL) return legacyWasiBuildConfiguration

    let artifactName: string
    try {
        artifactName = pathBasename(new URL(artifactURL).pathname)
    } catch {
        return legacyWasiBuildConfiguration
    }

    const match = /^(swift-.+_wasm)\.artifactbundle\.(?:tar\.gz|zip)$/.exec(artifactName)
    if (!match) return legacyWasiBuildConfiguration

    return {
        swiftSDK: match[1],
        targetTriple: 'wasm32-unknown-wasip1'
    }
}

function pathBasename(pathname: string): string {
    return pathname.slice(pathname.lastIndexOf('/') + 1)
}

// MARK: Swift 6 WASM destination toolset contract

// Canonical Swift 6 WebAssembly destination compiler options. They are delivered to
// SwiftPM through a generated toolset file instead of top-level -Xswiftc/-Xlinker
// forwarding, so they never leak into native host macro/plugin compilation.
// This list is the single source of truth; swift.ts and the tests consume it.
export const swift6WasmToolsetSchemaVersion = '1.0'

export const swift6WasmToolsetExtraCLIOptions: readonly string[] = [
    '-DJAVASCRIPTKIT_WITHOUT_WEAKREFS',
    '-Xclang-linker',
    '-mexec-model=reactor',
    '-Xlinker',
    '--export-if-defined=__main_argc_argv'
]

export interface Swift6WasmToolset {
    schemaVersion: string
    swiftCompiler: {
        extraCLIOptions: string[]
    }
}

export function swift6WasmReactorToolset(): Swift6WasmToolset {
    return {
        schemaVersion: swift6WasmToolsetSchemaVersion,
        swiftCompiler: {
            extraCLIOptions: [...swift6WasmToolsetExtraCLIOptions]
        }
    }
}

export function serializeSwift6WasmReactorToolset(): string {
    return JSON.stringify(swift6WasmReactorToolset(), null, 4) + '\n'
}

// IDE-owned namespace under the project build tree: hidden from SwiftPM target
// outputs, outside the WASI build path (`./.build/.wasi`), never source/config.
export const swiftStreamToolsetRelativeDirectory = path.join('.build', '.swiftstream')
export const swift6WasmReactorToolsetFileName = 'swift6-wasm-reactor-toolset.json'

export function swift6WasmReactorToolsetPath(projectDirectory: string): string {
    return path.join(projectDirectory, swiftStreamToolsetRelativeDirectory, swift6WasmReactorToolsetFileName)
}

export function materializeSwift6WasmReactorToolset(toolsetPath: string): string {
    const contents = serializeSwift6WasmReactorToolset()
    fs.mkdirSync(path.dirname(toolsetPath), { recursive: true })
    if (fs.existsSync(toolsetPath) && fs.readFileSync(toolsetPath, 'utf8') === contents) return toolsetPath
    fs.writeFileSync(toolsetPath, contents, 'utf8')
    return toolsetPath
}

// Top-level SwiftPM forwarding for the Swift 6 WASM destination: the toolset path
// only, so no destination-only compiler/linker token reaches host targets.
export function swift6WasmDestinationToolsetArguments(toolsetPath: string): string[] {
    return ['--toolset', toolsetPath]
}

// Legacy Swift 5 WASI destination forwarding preserved verbatim as top-level
// -Xswiftc/-Xlinker arguments. Swift 5 is not migrated to the toolset.
export function legacyWasiDestinationForwardingArguments(): string[] {
    return [
        '-Xswiftc', '-DJAVASCRIPTKIT_WITHOUT_WEAKREFS',
        '-Xswiftc', '-Xclang-linker',
        '-Xswiftc', '-mexec-model=reactor',
        '-Xlinker', '-lCoreFoundation',
        '-Xlinker', '-licuuc',
        '-Xlinker', '-licui18n',
        '-Xlinker', '--stack-first',
        '-Xlinker', '--export=main'
    ]
}

const cgroupMemoryEventsPath = '/sys/fs/cgroup/memory.events'

export function parseWasiOOMKillCount(contents: string): number | undefined {
    let count: number | undefined
    let found = false
    for (const line of contents.split(/\r?\n/)) {
        const fields = line.trim().split(/\s+/)
        if (fields[0] !== 'oom_kill') continue
        if (found || fields.length !== 2 || !/^\d+$/.test(fields[1])) return undefined
        const parsed = Number(fields[1])
        if (!Number.isSafeInteger(parsed) || parsed < 0) return undefined
        found = true
        count = parsed
    }
    return count
}

export function readWasiOOMKillCount(): number | undefined {
    try {
        return parseWasiOOMKillCount(fs.readFileSync(cgroupMemoryEventsPath, 'utf8'))
    } catch {
        return undefined
    }
}

export function wasiOOMKillCountIncreased(before: number | undefined, after: number | undefined): boolean {
    return before !== undefined && after !== undefined && after > before
}

export function swift6WasmReleaseFallbackBuildPath(projectDirectory: string): string {
    return path.join(projectDirectory, swiftStreamToolsetRelativeDirectory, 'wasi-release-oom-recovery')
}

export function swift6WasmReleaseFallbackArtifactPath(
    projectDirectory: string,
    targetTriple: string,
    targetName: string
): string {
    return path.join(swift6WasmReleaseFallbackBuildPath(projectDirectory), targetTriple, 'release', `${targetName}.wasm`)
}

export function swift6WasmReleaseCanonicalArtifactPath(projectDirectory: string, targetName: string): string {
    return path.join(projectDirectory, '.build', '.wasi', 'release', `${targetName}.wasm`)
}

export const swift6WasmReleaseCompatibilityArguments: readonly string[] = [
    '--build-system', 'native',
    '--jobs', '1',
    '-Xswiftc', '-num-threads',
    '-Xswiftc', '1'
]

export function swift6WasmReleaseCompatibilityBuildArguments(
    baseArguments: readonly string[],
    fallbackBuildPath: string
): string[] {
    const argumentsWithFallbackPath = [...baseArguments]
    let foundBuildPath = false
    for (let index = 0; index < argumentsWithFallbackPath.length; index++) {
        const argument = argumentsWithFallbackPath[index]
        if (argument === '--build-path') {
            if (index + 1 >= argumentsWithFallbackPath.length) {
                throw new Error('Cannot create WASI compatibility arguments without a --build-path value')
            }
            argumentsWithFallbackPath[index + 1] = fallbackBuildPath
            foundBuildPath = true
            index++
        } else if (argument.startsWith('--build-path=')) {
            argumentsWithFallbackPath[index] = `--build-path=${fallbackBuildPath}`
            foundBuildPath = true
        }
    }
    if (!foundBuildPath) throw new Error('Cannot create WASI compatibility arguments without --build-path')
    return [...argumentsWithFallbackPath, ...swift6WasmReleaseCompatibilityArguments]
}

export function hasWasiReleaseCompatibilityArgumentConflict(swiftArguments: readonly string[]): boolean {
    return swiftArguments.some((argument) =>
        argument === '--build-system' || argument.startsWith('--build-system=') ||
        argument === '--jobs' || argument.startsWith('--jobs=') ||
        argument === '-j' || /^-j=?\d+$/.test(argument) ||
        argument === '-num-threads' || argument.startsWith('-num-threads=') ||
        argument === '-Xswiftc=-num-threads' || argument.startsWith('-Xswiftc=-num-threads=')
    )
}

export function promoteValidatedWasmArtifact(sourcePath: string, canonicalPath: string): void {
    let sourceStat: fs.Stats
    try {
        sourceStat = fs.lstatSync(sourcePath)
    } catch {
        throw new Error(`Fallback WASM artifact is missing or inaccessible: ${sourcePath}`)
    }
    if (!sourceStat.isFile()) throw new Error(`Fallback WASM artifact is not a regular file: ${sourcePath}`)
    if (sourceStat.size < 8) throw new Error(`Fallback WASM artifact is shorter than 8 bytes: ${sourcePath}`)

    const sourceContents = fs.readFileSync(sourcePath)
    if (sourceContents.length < 8) throw new Error(`Fallback WASM artifact is shorter than 8 bytes: ${sourcePath}`)
    if (!sourceContents.subarray(0, 4).equals(Buffer.from([0x00, 0x61, 0x73, 0x6d]))) {
        throw new Error(`Fallback artifact does not have the WebAssembly magic header: ${sourcePath}`)
    }

    fs.mkdirSync(path.dirname(canonicalPath), { recursive: true })
    const temporaryPath = path.join(
        path.dirname(canonicalPath),
        `.${path.basename(canonicalPath)}.${process.pid}.${randomBytes(8).toString('hex')}.tmp`
    )
    let ownedDescriptor: number | undefined
    let ownsTemporaryPath = false
    try {
        ownedDescriptor = fs.openSync(temporaryPath, 'wx')
        ownsTemporaryPath = true
        fs.writeFileSync(ownedDescriptor, sourceContents)
        fs.closeSync(ownedDescriptor)
        ownedDescriptor = undefined
        fs.renameSync(temporaryPath, canonicalPath)
        ownsTemporaryPath = false
        const promotedContents = fs.readFileSync(canonicalPath)
        if (promotedContents.length !== sourceContents.length || !promotedContents.equals(sourceContents)) {
            throw new Error(`Promoted WASM artifact did not match its validated source: ${canonicalPath}`)
        }
    } finally {
        try {
            if (ownedDescriptor !== undefined) fs.closeSync(ownedDescriptor)
        } finally {
            if (ownsTemporaryPath && fs.existsSync(temporaryPath)) fs.unlinkSync(temporaryPath)
        }
    }
}
