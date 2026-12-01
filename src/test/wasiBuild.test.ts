import * as assert from 'assert'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
    getWasiBuildConfiguration,
    swift6WasmToolsetSchemaVersion,
    swift6WasmToolsetExtraCLIOptions,
    swift6WasmReactorToolset,
    serializeSwift6WasmReactorToolset,
    swift6WasmReactorToolsetPath,
    materializeSwift6WasmReactorToolset,
    swift6WasmDestinationToolsetArguments,
    legacyWasiDestinationForwardingArguments,
    hasWasiReleaseCompatibilityArgumentConflict,
    parseWasiOOMKillCount,
    promoteValidatedWasmArtifact,
    swift6WasmReleaseCanonicalArtifactPath,
    swift6WasmReleaseCompatibilityArguments,
    swift6WasmReleaseCompatibilityBuildArguments,
    swift6WasmReleaseFallbackArtifactPath,
    swift6WasmReleaseFallbackBuildPath,
    wasiOOMKillCountIncreased
} from '../wasiBuild'

suite('Ordinary WASI SDK and output selection', () => {
    test('selects the exact official Swift 6.4.3 full SDK and wasip1 target', () => {
        assert.deepStrictEqual(getWasiBuildConfiguration(false, 'https://download.swift.org/swift-6.4.3-release/wasm-sdk/swift-6.4.3-RELEASE/swift-6.4.3-RELEASE_wasm.artifactbundle.tar.gz'), {
            swiftSDK: 'swift-6.4.3-RELEASE_wasm',
            targetTriple: 'wasm32-unknown-wasip1'
        })
    })

    test('selects the exact official Swift 6.3.3 full SDK and wasip1 target', () => {
        assert.deepStrictEqual(getWasiBuildConfiguration(false, 'https://download.swift.org/swift-6.3.3-release/wasm-sdk/swift-6.3.3-RELEASE_wasm.artifactbundle.tar.gz'), {
            swiftSDK: 'swift-6.3.3-RELEASE_wasm',
            targetTriple: 'wasm32-unknown-wasip1'
        })
    })

    test('preserves the official Swift 6.2 SDK version spelling', () => {
        assert.deepStrictEqual(getWasiBuildConfiguration(false, 'https://mirror.example/swift-6.2-RELEASE_wasm.artifactbundle.zip'), {
            swiftSDK: 'swift-6.2-RELEASE_wasm',
            targetTriple: 'wasm32-unknown-wasip1'
        })
    })

    test('keeps older community SDK artifacts on the legacy selector and target', () => {
        assert.deepStrictEqual(getWasiBuildConfiguration(false, 'https://github.com/swiftwasm/swift/releases/download/swift-6.1.3-RELEASE/swift-6.1.3-RELEASE_wasmwasip1-threads.artifactbundle.tar.gz'), {
            swiftSDK: 'wasm32-unknown-wasi',
            targetTriple: 'wasm32-unknown-wasi'
        })
    })

    test('preserves Swift 5 even when an official modern artifact is configured', () => {
        assert.deepStrictEqual(getWasiBuildConfiguration(true, 'https://download.swift.org/swift-6.3.3-release/wasm-sdk/swift-6.3.3-RELEASE_wasm.artifactbundle.tar.gz'), {
            swiftSDK: 'wasm32-unknown-wasi',
            targetTriple: 'wasm32-unknown-wasi'
        })
    })

    test('preserves legacy selection for missing or unrecognized artifact URLs', () => {
        assert.deepStrictEqual(getWasiBuildConfiguration(false, undefined), {
            swiftSDK: 'wasm32-unknown-wasi',
            targetTriple: 'wasm32-unknown-wasi'
        })
        assert.deepStrictEqual(getWasiBuildConfiguration(false, 'https://example.com/swift-6.3.3-RELEASE_wasm-embedded.artifactbundle.tar.gz'), {
            swiftSDK: 'wasm32-unknown-wasi',
            targetTriple: 'wasm32-unknown-wasi'
        })
        assert.deepStrictEqual(getWasiBuildConfiguration(false, 'not a URL'), {
            swiftSDK: 'wasm32-unknown-wasi',
            targetTriple: 'wasm32-unknown-wasi'
        })
    })

    test('ignores URL query strings when deriving the SDK ID', () => {
        assert.deepStrictEqual(getWasiBuildConfiguration(false, 'https://download.swift.org/swift-6.3.3-RELEASE_wasm.artifactbundle.tar.gz?download=1&token=ignored'), {
            swiftSDK: 'swift-6.3.3-RELEASE_wasm',
            targetTriple: 'wasm32-unknown-wasip1'
        })
    })

    test('does not mistake the embedded artifact for the full-featured SDK', () => {
        assert.notStrictEqual(
            getWasiBuildConfiguration(false, 'https://example.com/swift-6.3.3-RELEASE_wasm.artifactbundle.tar.gz').swiftSDK,
            'swift-6.3.3-RELEASE_wasm-embedded'
        )
    })
})

suite('Swift 6 WASM destination toolset contract', () => {
    test('defines the exact ordered Swift 6 toolset compiler options', () => {
        assert.deepStrictEqual([...swift6WasmToolsetExtraCLIOptions], [
            '-DJAVASCRIPTKIT_WITHOUT_WEAKREFS',
            '-Xclang-linker',
            '-mexec-model=reactor',
            '-Xlinker',
            '--export-if-defined=__main_argc_argv'
        ])
    })

    test('exposes the exact toolset semantic object with schemaVersion 1.0', () => {
        assert.strictEqual(swift6WasmToolsetSchemaVersion, '1.0')
        assert.deepStrictEqual(swift6WasmReactorToolset(), {
            schemaVersion: '1.0',
            swiftCompiler: {
                extraCLIOptions: [
                    '-DJAVASCRIPTKIT_WITHOUT_WEAKREFS',
                    '-Xclang-linker',
                    '-mexec-model=reactor',
                    '-Xlinker',
                    '--export-if-defined=__main_argc_argv'
                ]
            }
        })
    })

    test('serializes the toolset deterministically and parses back to the exact object', () => {
        const first = serializeSwift6WasmReactorToolset()
        const second = serializeSwift6WasmReactorToolset()
        assert.strictEqual(first, second)
        const parsed = JSON.parse(first)
        assert.strictEqual(parsed.schemaVersion, '1.0')
        assert.deepStrictEqual(parsed, swift6WasmReactorToolset())
    })

    test('forwards Swift 6 destination options only through --toolset with an absolute path', () => {
        const toolsetPath = swift6WasmReactorToolsetPath('/Users/example/MySwiftProject')
        assert.strictEqual(toolsetPath, path.join('/Users/example/MySwiftProject', '.build', '.swiftstream', 'swift6-wasm-reactor-toolset.json'))
        const args = swift6WasmDestinationToolsetArguments(toolsetPath)
        assert.deepStrictEqual(args, ['--toolset', toolsetPath])
        const forbiddenTopLevelTokens = [
            '-Xswiftc',
            '-Xlinker',
            '-Xclang-linker',
            'JAVASCRIPTKIT_WITHOUT_WEAKREFS',
            '-mexec-model=reactor',
            '--export-if-defined=__main_argc_argv'
        ]
        for (const token of args) {
            assert.ok(!forbiddenTopLevelTokens.some((forbidden) => token.includes(forbidden)), `unexpected destination token at top level: ${token}`)
        }
    })

    test('preserves the exact Swift 5 destination forwarding pairs', () => {
        assert.deepStrictEqual(legacyWasiDestinationForwardingArguments(), [
            '-Xswiftc', '-DJAVASCRIPTKIT_WITHOUT_WEAKREFS',
            '-Xswiftc', '-Xclang-linker',
            '-Xswiftc', '-mexec-model=reactor',
            '-Xlinker', '-lCoreFoundation',
            '-Xlinker', '-licuuc',
            '-Xlinker', '-licui18n',
            '-Xlinker', '--stack-first',
            '-Xlinker', '--export=main'
        ])
    })
})

suite('Swift 6 WASM toolset materialization', () => {
    test('materializes deterministic toolset bytes under the project .build tree', () => {
        const projectDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'sside-wasi-toolset-'))
        try {
            const toolsetPath = swift6WasmReactorToolsetPath(projectDirectory)
            assert.ok(path.isAbsolute(toolsetPath))
            assert.strictEqual(toolsetPath, path.join(projectDirectory, '.build', '.swiftstream', 'swift6-wasm-reactor-toolset.json'))
            assert.strictEqual(fs.existsSync(toolsetPath), false)
            const first = materializeSwift6WasmReactorToolset(toolsetPath)
            assert.strictEqual(first, toolsetPath)
            const contents = fs.readFileSync(toolsetPath, 'utf8')
            assert.strictEqual(contents, serializeSwift6WasmReactorToolset())
            assert.deepStrictEqual(JSON.parse(contents), swift6WasmReactorToolset())
            const second = materializeSwift6WasmReactorToolset(toolsetPath)
            assert.strictEqual(second, toolsetPath)
            assert.strictEqual(fs.readFileSync(toolsetPath, 'utf8'), contents)
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })
})

suite('Swift 6 WASI Release OOM recovery helpers', () => {
    test('parses only one exact oom_kill key with a non-negative integer value', () => {
        assert.strictEqual(parseWasiOOMKillCount('oom 7\noom_kill 3\noom_group_kill 1\n'), 3)
    })

    test('does not match similarly named memory.events keys', () => {
        assert.strictEqual(parseWasiOOMKillCount('oom 1\noom_group_kill 2\noom_kill_extra 3\n'), undefined)
    })

    test('rejects malformed, missing, negative, unsafe, or duplicate oom_kill records', () => {
        const malformed = [
            '',
            'oom 1',
            'oom_kill',
            'oom_kill nope',
            'oom_kill -1',
            'oom_kill 1.0',
            'oom_kill 1 extra',
            'oom_kill 999999999999999999999999',
            'oom_kill 1\noom_kill 2'
        ]
        for (const contents of malformed) assert.strictEqual(parseWasiOOMKillCount(contents), undefined, contents)
    })

    test('requires two available counts and a strict increase', () => {
        assert.strictEqual(wasiOOMKillCountIncreased(2, 3), true)
        assert.strictEqual(wasiOOMKillCountIncreased(2, 2), false)
        assert.strictEqual(wasiOOMKillCountIncreased(3, 2), false)
        assert.strictEqual(wasiOOMKillCountIncreased(undefined, 3), false)
        assert.strictEqual(wasiOOMKillCountIncreased(2, undefined), false)
    })

    test('uses deterministic persistent fallback and canonical artifact paths', () => {
        const projectDirectory = path.join('/workspace', 'Example')
        const fallbackBuildPath = swift6WasmReleaseFallbackBuildPath(projectDirectory)
        assert.strictEqual(fallbackBuildPath, path.join(projectDirectory, '.build', '.swiftstream', 'wasi-release-oom-recovery'))
        assert.strictEqual(swift6WasmReleaseFallbackBuildPath(projectDirectory), fallbackBuildPath)
        assert.strictEqual(
            swift6WasmReleaseFallbackArtifactPath(projectDirectory, 'wasm32-unknown-wasip1', 'App'),
            path.join(fallbackBuildPath, 'wasm32-unknown-wasip1', 'release', 'App.wasm')
        )
        assert.strictEqual(
            swift6WasmReleaseCanonicalArtifactPath(projectDirectory, 'App'),
            path.join(projectDirectory, '.build', '.wasi', 'release', 'App.wasm')
        )
    })

    test('changes only the build path and appends the exact compatibility options without mutating input', () => {
        const baseArguments = [
            'build', '-c', 'release', '--product', 'App', '--build-path', './.build/.wasi',
            '--swift-sdk', 'swift-6.4.3-RELEASE_wasm', '--static-swift-stdlib', '--toolset', '/tmp/reactor-toolset.json'
        ]
        const originalArguments = [...baseArguments]
        const fallbackBuildPath = path.join('/workspace', 'Example', '.build', '.swiftstream', 'wasi-release-oom-recovery')
        const compatibilityArguments = swift6WasmReleaseCompatibilityBuildArguments(baseArguments, fallbackBuildPath)
        const expectedBaseArguments = [...baseArguments]
        expectedBaseArguments[expectedBaseArguments.indexOf('--build-path') + 1] = fallbackBuildPath
        assert.deepStrictEqual(compatibilityArguments, [...expectedBaseArguments, ...swift6WasmReleaseCompatibilityArguments])
        assert.deepStrictEqual(baseArguments, originalArguments)
        assert.deepStrictEqual(
            compatibilityArguments.slice(0, -swift6WasmReleaseCompatibilityArguments.length),
            expectedBaseArguments
        )
    })

    test('replaces equals-form build path while preserving every other token and its order', () => {
        const baseArguments = [
            'build', '-c', 'release', '--product', 'Service', '--build-path=./.build/.wasi',
            '--swift-sdk=swift-6.4.3-RELEASE_wasm', '--static-swift-stdlib', '--toolset', '/tmp/reactor-toolset.json'
        ]
        const originalArguments = [...baseArguments]
        const fallbackBuildPath = '/workspace/Example/.build/.swiftstream/wasi-release-oom-recovery'
        const compatibilityArguments = swift6WasmReleaseCompatibilityBuildArguments(baseArguments, fallbackBuildPath)

        assert.deepStrictEqual(compatibilityArguments, [
            'build', '-c', 'release', '--product', 'Service', `--build-path=${fallbackBuildPath}`,
            '--swift-sdk=swift-6.4.3-RELEASE_wasm', '--static-swift-stdlib', '--toolset', '/tmp/reactor-toolset.json',
            ...swift6WasmReleaseCompatibilityArguments
        ])
        assert.deepStrictEqual(baseArguments, originalArguments)
    })

    test('rejects explicit build-system, job-count, and Swift compiler thread conflicts', () => {
        const conflicts = [
            ['--build-system', 'swiftbuild'],
            ['--build-system=native'],
            ['--jobs', '8'],
            ['--jobs=8'],
            ['-j', '8'],
            ['-j8'],
            ['-j=8'],
            ['-Xswiftc', '-num-threads', '10'],
            ['-num-threads'],
            ['-Xswiftc=-num-threads', '10']
        ]
        for (const swiftArguments of conflicts) {
            assert.strictEqual(hasWasiReleaseCompatibilityArgumentConflict(swiftArguments), true, swiftArguments.join(' '))
        }
    })

    test('classifies direct compiler thread equals-form as a recovery conflict', () => {
        assert.strictEqual(hasWasiReleaseCompatibilityArgumentConflict(['-num-threads=10']), true)
    })

    test('classifies Xswiftc compiler thread equals-form as a recovery conflict', () => {
        assert.strictEqual(hasWasiReleaseCompatibilityArgumentConflict(['-Xswiftc=-num-threads=10']), true)
    })

    test('allows unrelated caller Swift arguments', () => {
        assert.strictEqual(hasWasiReleaseCompatibilityArgumentConflict(['-DAPP_FEATURE', '-Xswiftc', '-O', '--verbose']), false)
    })

    test('promotes valid minimal Wasm bytes exactly', () => {
        const projectDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'sside-wasi-promotion-'))
        try {
            const sourcePath = swift6WasmReleaseFallbackArtifactPath(projectDirectory, 'wasm32-unknown-wasip1', 'App')
            const canonicalPath = swift6WasmReleaseCanonicalArtifactPath(projectDirectory, 'App')
            const wasmBytes = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
            fs.mkdirSync(path.dirname(sourcePath), { recursive: true })
            fs.writeFileSync(sourcePath, wasmBytes)

            promoteValidatedWasmArtifact(sourcePath, canonicalPath)

            assert.deepStrictEqual(fs.readFileSync(canonicalPath), wasmBytes)
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('rejects missing, short, bad-magic, and non-file sources without changing canonical bytes', () => {
        const projectDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'sside-wasi-invalid-promotion-'))
        try {
            const sourceDirectory = path.join(projectDirectory, 'fallback')
            const sourcePath = path.join(sourceDirectory, 'App.wasm')
            const canonicalPath = swift6WasmReleaseCanonicalArtifactPath(projectDirectory, 'App')
            const existingCanonical = Buffer.from('existing-canonical-wasm')
            fs.mkdirSync(path.dirname(canonicalPath), { recursive: true })
            fs.writeFileSync(canonicalPath, existingCanonical)

            assert.throws(() => promoteValidatedWasmArtifact(sourcePath, canonicalPath), /missing or inaccessible/)
            assert.deepStrictEqual(fs.readFileSync(canonicalPath), existingCanonical)

            fs.mkdirSync(sourceDirectory, { recursive: true })
            fs.writeFileSync(sourcePath, Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00]))
            assert.throws(() => promoteValidatedWasmArtifact(sourcePath, canonicalPath), /shorter than 8 bytes/)
            assert.deepStrictEqual(fs.readFileSync(canonicalPath), existingCanonical)

            fs.writeFileSync(sourcePath, Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08]))
            assert.throws(() => promoteValidatedWasmArtifact(sourcePath, canonicalPath), /WebAssembly magic header/)
            assert.deepStrictEqual(fs.readFileSync(canonicalPath), existingCanonical)

            assert.throws(() => promoteValidatedWasmArtifact(sourceDirectory, canonicalPath), /not a regular file/)
            assert.deepStrictEqual(fs.readFileSync(canonicalPath), existingCanonical)
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('replaces an existing canonical Wasm only after validating the repeat source', () => {
        const projectDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'sside-wasi-repeat-promotion-'))
        try {
            const sourcePath = swift6WasmReleaseFallbackArtifactPath(projectDirectory, 'wasm32-unknown-wasip1', 'Service')
            const canonicalPath = swift6WasmReleaseCanonicalArtifactPath(projectDirectory, 'Service')
            const existingCanonical = Buffer.from('previous-canonical-wasm')
            const replacementWasm = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x41])
            fs.mkdirSync(path.dirname(canonicalPath), { recursive: true })
            fs.writeFileSync(canonicalPath, existingCanonical)
            fs.mkdirSync(path.dirname(sourcePath), { recursive: true })
            fs.writeFileSync(sourcePath, Buffer.from('invalid!'))

            assert.throws(() => promoteValidatedWasmArtifact(sourcePath, canonicalPath), /WebAssembly magic header/)
            assert.deepStrictEqual(fs.readFileSync(canonicalPath), existingCanonical)

            fs.writeFileSync(sourcePath, replacementWasm)
            promoteValidatedWasmArtifact(sourcePath, canonicalPath)
            assert.deepStrictEqual(fs.readFileSync(canonicalPath), replacementWasm)
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('cleans an owned sibling temp after a post-create rename failure', () => {
        const projectDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'sside-wasi-promotion-cleanup-'))
        try {
            const sourcePath = swift6WasmReleaseFallbackArtifactPath(projectDirectory, 'wasm32-unknown-wasip1', 'App')
            const canonicalPath = swift6WasmReleaseCanonicalArtifactPath(projectDirectory, 'App')
            const sourceBytes = Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00])
            fs.mkdirSync(path.dirname(sourcePath), { recursive: true })
            fs.writeFileSync(sourcePath, sourceBytes)
            fs.mkdirSync(path.dirname(canonicalPath), { recursive: true })
            fs.mkdirSync(canonicalPath)
            fs.writeFileSync(path.join(canonicalPath, 'sentinel'), 'preserved')

            assert.throws(() => promoteValidatedWasmArtifact(sourcePath, canonicalPath))

            const promotionTemps = fs.readdirSync(path.dirname(canonicalPath))
                .filter(name => name.startsWith('.App.wasm.') && name.endsWith('.tmp'))
            assert.deepStrictEqual(promotionTemps, [])
            assert.strictEqual(fs.readFileSync(path.join(canonicalPath, 'sentinel'), 'utf8'), 'preserved')
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })
})
