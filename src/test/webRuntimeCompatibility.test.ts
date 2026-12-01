import * as assert from 'assert'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import {
    migrateWebRuntimeStartTask,
    copyCanonicalStartTaskOverAcceptedLegacy,
    legacyGeneratedStartTaskSha256,
    sha256File
} from '../streams/web/commands/build/webRuntimeCompatibility'

const repositoryRoot = path.join(__dirname, '..', '..')
const canonicalStartTaskPath = path.join(repositoryRoot, 'assets', 'Sources', 'web', 'wasi', 'startTask.js')
const startNewProjectWizardPath = path.join(repositoryRoot, 'src', 'wizards', 'startNewProjectWizard.ts')
const buildWebSourcesPath = path.join(repositoryRoot, 'src', 'streams', 'web', 'commands', 'build', 'buildWebSources.ts')

// Exact ordered no-BridgeJS bjs fallback property names from
// swiftwasm/JavaScriptKit @ 0628da70ac182ec34adfa8731195c9c5a82ef83a,
// Plugins/PackageToJS/Templates/instantiate.js (blob 7ceafe715a8bb2bc29da682b76a5d3d65b1cabaa).
const upstreamBjsFallbackProperties = [
    'swift_js_return_string',
    'swift_js_init_memory',
    'swift_js_make_js_string',
    'swift_js_init_memory_with_result',
    'swift_js_throw',
    'swift_js_retain',
    'swift_js_release',
    'swift_js_push_i32',
    'swift_js_push_f32',
    'swift_js_push_f64',
    'swift_js_push_string',
    'swift_js_pop_i32',
    'swift_js_pop_f32',
    'swift_js_pop_f64',
    'swift_js_return_optional_bool',
    'swift_js_return_optional_int',
    'swift_js_return_optional_string',
    'swift_js_return_optional_double',
    'swift_js_return_optional_float',
    'swift_js_return_optional_heap_object',
    'swift_js_return_optional_object',
    'swift_js_get_optional_int_presence',
    'swift_js_get_optional_int_value',
    'swift_js_get_optional_string',
    'swift_js_get_optional_float_presence',
    'swift_js_get_optional_float_value',
    'swift_js_get_optional_double_presence',
    'swift_js_get_optional_double_value',
    'swift_js_get_optional_heap_object_pointer',
    'swift_js_push_pointer',
    'swift_js_pop_pointer',
    'swift_js_push_i64',
    'swift_js_pop_i64',
    'swift_js_closure_unregister',
    'swift_js_push_typed_array',
    'swift_js_make_promise',
    'bjs_core_register_type_handles'
]

function createTemporaryProjectDirectory(): string {
    return fs.mkdtempSync(path.join(os.tmpdir(), 'sside-web-runtime-'))
}

function freezeModificationTime(filePath: string): void {
    fs.utimesSync(filePath, new Date(0), new Date(0))
}

function assertModificationTimeUnchanged(filePath: string): void {
    assert.strictEqual(fs.statSync(filePath).mtimeMs, 0)
}

suite('Canonical Web runtime carrier bjs fallback', () => {
    test('T1: canonical startTask.js asset exists at assets/Sources/web/wasi/startTask.js', () => {
        assert.strictEqual(fs.existsSync(canonicalStartTaskPath), true)
    })

    test('T2: canonical carrier defines a bjs fallback import namespace', () => {
        const source = fs.readFileSync(canonicalStartTaskPath, 'utf8')
        assert.ok(source.includes('wasmImports.bjs = {'), 'canonical carrier is missing the bjs fallback namespace')
    })

    test('T3: bjs fallback exposes exactly the 37 upstream property names in upstream order', () => {
        const source = fs.readFileSync(canonicalStartTaskPath, 'utf8')
        const objectStart = source.indexOf('wasmImports.bjs = {')
        assert.ok(objectStart >= 0, 'canonical carrier is missing the bjs fallback namespace')
        const objectEnd = source.indexOf('\n    }', objectStart)
        assert.ok(objectEnd > objectStart, 'bjs fallback namespace is not closed by its own object literal')
        const bjsObjectBody = source.slice(objectStart, objectEnd)
        const propertyLines = bjsObjectBody.split('\n').filter((line) => line.includes(':'))
        const propertyRegex = /^\s+([A-Za-z0-9_]+): unexpectedBjsCall,?$/
        const names: string[] = []
        for (const line of propertyLines) {
            const match = propertyRegex.exec(line)
            assert.ok(match, `unexpected line inside the bjs fallback object: ${JSON.stringify(line)}`)
            names.push(match![1])
        }
        assert.deepStrictEqual(names, upstreamBjsFallbackProperties)
    })

    test('T4: every bjs fallback property is fail-closed with the exact upstream error', () => {
        const source = fs.readFileSync(canonicalStartTaskPath, 'utf8')
        assert.ok(source.includes('const unexpectedBjsCall = () => {'), 'canonical carrier is missing the shared fail-closed function')
        assert.ok(source.includes('throw new Error("Unexpected call to BridgeJS function")'), 'canonical carrier is missing the exact upstream fail-closed error string')
        assert.strictEqual(
            source.split('throw new Error("Unexpected call to BridgeJS function")').length - 1,
            1,
            'fail-closed error string must be defined exactly once'
        )
    })

    test('T5: canonical carrier still wires javascript_kit to the Swift runtime imports', () => {
        const source = fs.readFileSync(canonicalStartTaskPath, 'utf8')
        assert.ok(source.includes('wasmImports.javascript_kit = swift.wasmImports'), 'canonical carrier lost the javascript_kit wiring')
    })

    test('T6: canonical carrier still preserves __stack_sanitizer wiring', () => {
        const source = fs.readFileSync(canonicalStartTaskPath, 'utf8')
        assert.ok(source.includes('wasmImports.__stack_sanitizer'), 'canonical carrier lost the __stack_sanitizer wiring')
    })
})

suite('Web runtime startTask migration contract', () => {
    test('T7: frozen legacy generated startTask.js identity is exact', () => {
        assert.strictEqual(legacyGeneratedStartTaskSha256, 'a36db92fde9076950a587921f3ae914e35216bf1b7c54810a7f9d5270bd0dcc3')
    })

    test('T8: project helper matching the accepted legacy hash migrates to the canonical bytes', () => {
        const projectDirectory = createTemporaryProjectDirectory()
        try {
            const canonicalPath = path.join(projectDirectory, 'canonical-startTask.js')
            const projectPath = path.join(projectDirectory, 'startTask.js')
            fs.copyFileSync(canonicalStartTaskPath, canonicalPath)
            const legacyBytes = Buffer.from('legacy generated startTask.js bytes for classification')
            fs.writeFileSync(projectPath, legacyBytes)
            const legacyPath = path.join(projectDirectory, 'legacy-reference.js')
            fs.writeFileSync(legacyPath, legacyBytes)
            const result = migrateWebRuntimeStartTask({
                projectStartTaskPath: projectPath,
                canonicalStartTaskPath: canonicalPath,
                legacySha256: sha256File(legacyPath)
            })
            assert.strictEqual(result, 'migratedLegacy')
            assert.ok(fs.readFileSync(projectPath).equals(fs.readFileSync(canonicalPath)), 'migrated project helper does not hold exact canonical bytes')
            assert.strictEqual(sha256File(projectPath), sha256File(canonicalPath))
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('T9: project helper already matching the canonical hash classifies as current', () => {
        const projectDirectory = createTemporaryProjectDirectory()
        try {
            const canonicalPath = path.join(projectDirectory, 'canonical-startTask.js')
            const projectPath = path.join(projectDirectory, 'startTask.js')
            fs.copyFileSync(canonicalStartTaskPath, canonicalPath)
            fs.copyFileSync(canonicalPath, projectPath)
            const result = migrateWebRuntimeStartTask({
                projectStartTaskPath: projectPath,
                canonicalStartTaskPath: canonicalPath
            })
            assert.strictEqual(result, 'current')
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('T10: project helper with any other hash classifies as preservedCustom', () => {
        const projectDirectory = createTemporaryProjectDirectory()
        try {
            const canonicalPath = path.join(projectDirectory, 'canonical-startTask.js')
            const projectPath = path.join(projectDirectory, 'startTask.js')
            fs.copyFileSync(canonicalStartTaskPath, canonicalPath)
            fs.writeFileSync(projectPath, 'customized startTask.js bytes that are neither canonical nor legacy')
            const result = migrateWebRuntimeStartTask({
                projectStartTaskPath: projectPath,
                canonicalStartTaskPath: canonicalPath
            })
            assert.strictEqual(result, 'preservedCustom')
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('T11: absent project helper classifies as missing and does not create a file', () => {
        const projectDirectory = createTemporaryProjectDirectory()
        try {
            const projectPath = path.join(projectDirectory, 'wasi', 'startTask.js')
            const result = migrateWebRuntimeStartTask({
                projectStartTaskPath: projectPath,
                canonicalStartTaskPath: canonicalStartTaskPath
            })
            assert.strictEqual(result, 'missing')
            assert.strictEqual(fs.existsSync(projectPath), false, 'migration must not create an absent project helper')
            assert.strictEqual(fs.existsSync(path.join(projectDirectory, 'wasi')), false, 'migration must not create an absent wasi directory')
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('T12: current temp-file case is not rewritten', () => {
        const projectDirectory = createTemporaryProjectDirectory()
        try {
            const canonicalPath = path.join(projectDirectory, 'canonical-startTask.js')
            const projectPath = path.join(projectDirectory, 'startTask.js')
            fs.copyFileSync(canonicalStartTaskPath, canonicalPath)
            fs.copyFileSync(canonicalPath, projectPath)
            freezeModificationTime(projectPath)
            const result = migrateWebRuntimeStartTask({
                projectStartTaskPath: projectPath,
                canonicalStartTaskPath: canonicalPath
            })
            assert.strictEqual(result, 'current')
            assertModificationTimeUnchanged(projectPath)
            assert.ok(fs.readFileSync(projectPath).equals(fs.readFileSync(canonicalPath)), 'current helper bytes changed during migration')
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('T13: custom temp-file case preserves bytes exactly', () => {
        const projectDirectory = createTemporaryProjectDirectory()
        try {
            const canonicalPath = path.join(projectDirectory, 'canonical-startTask.js')
            const projectPath = path.join(projectDirectory, 'startTask.js')
            fs.copyFileSync(canonicalStartTaskPath, canonicalPath)
            const customBytes = Buffer.from('user customized carrier bytes that must never be overwritten')
            fs.writeFileSync(projectPath, customBytes)
            freezeModificationTime(projectPath)
            const result = migrateWebRuntimeStartTask({
                projectStartTaskPath: projectPath,
                canonicalStartTaskPath: canonicalPath
            })
            assert.strictEqual(result, 'preservedCustom')
            assertModificationTimeUnchanged(projectPath)
            assert.ok(fs.readFileSync(projectPath).equals(customBytes), 'customized helper bytes were overwritten')
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('T14: low-level copy path migrates only the explicitly accepted legacy hash and verifies exact canonical postimage', () => {
        const projectDirectory = createTemporaryProjectDirectory()
        try {
            const canonicalPath = path.join(projectDirectory, 'canonical-startTask.js')
            const projectPath = path.join(projectDirectory, 'startTask.js')
            fs.copyFileSync(canonicalStartTaskPath, canonicalPath)
            const legacyBytes = Buffer.from('legacy generated startTask.js bytes accepted for low-level copy')
            fs.writeFileSync(projectPath, legacyBytes)
            const legacyPath = path.join(projectDirectory, 'legacy-reference.js')
            fs.writeFileSync(legacyPath, legacyBytes)
            copyCanonicalStartTaskOverAcceptedLegacy({
                projectStartTaskPath: projectPath,
                canonicalStartTaskPath: canonicalPath,
                acceptedLegacySha256: sha256File(legacyPath)
            })
            assert.ok(fs.readFileSync(projectPath).equals(fs.readFileSync(canonicalPath)), 'post-copy project helper is not byte-identical to the canonical carrier')
            assert.strictEqual(sha256File(projectPath), sha256File(canonicalPath))
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('T14: low-level copy path refuses non-accepted project bytes without writing', () => {
        const projectDirectory = createTemporaryProjectDirectory()
        try {
            const canonicalPath = path.join(projectDirectory, 'canonical-startTask.js')
            const projectPath = path.join(projectDirectory, 'startTask.js')
            fs.copyFileSync(canonicalStartTaskPath, canonicalPath)
            const customBytes = Buffer.from('customized bytes that the low-level copy gate must refuse')
            fs.writeFileSync(projectPath, customBytes)
            const legacyPath = path.join(projectDirectory, 'legacy-reference.js')
            fs.writeFileSync(legacyPath, Buffer.from('some other legacy bytes'))
            assert.throws(() => {
                copyCanonicalStartTaskOverAcceptedLegacy({
                    projectStartTaskPath: projectPath,
                    canonicalStartTaskPath: canonicalPath,
                    acceptedLegacySha256: sha256File(legacyPath)
                })
            }, /not the accepted legacy hash/)
            assert.ok(fs.readFileSync(projectPath).equals(customBytes), 'refused project helper bytes were modified')
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })

    test('T14: low-level copy path refuses absent project and canonical files deterministically', () => {
        const projectDirectory = createTemporaryProjectDirectory()
        try {
            const canonicalPath = path.join(projectDirectory, 'canonical-startTask.js')
            const projectPath = path.join(projectDirectory, 'startTask.js')
            assert.throws(() => {
                copyCanonicalStartTaskOverAcceptedLegacy({
                    projectStartTaskPath: projectPath,
                    canonicalStartTaskPath: canonicalPath,
                    acceptedLegacySha256: legacyGeneratedStartTaskSha256
                })
            }, /project startTask\.js is absent/)
            fs.writeFileSync(projectPath, 'legacy bytes awaiting an absent canonical file')
            assert.throws(() => {
                copyCanonicalStartTaskOverAcceptedLegacy({
                    projectStartTaskPath: projectPath,
                    canonicalStartTaskPath: canonicalPath,
                    acceptedLegacySha256: legacyGeneratedStartTaskSha256
                })
            }, /canonical startTask\.js is absent/)
        } finally {
            fs.rmSync(projectDirectory, { recursive: true, force: true })
        }
    })
})

suite('Web runtime migration routing', () => {
    test('T15: new-project wizard still copies startTask.js from the canonical wasi assets', () => {
        const wizardSource = fs.readFileSync(startNewProjectWizardPath, 'utf8')
        assert.ok(
            wizardSource.includes("['devSocket.js', 'errorHandler.js', 'overrideFS.js', 'startTask.js']"),
            'wizard no longer lists startTask.js in the generated wasi copy set'
        )
        assert.ok(
            wizardSource.includes("osPath.join('assets', 'Sources', streamType, from)"),
            'wizard no longer routes wasi helper copies from the canonical assets/Sources tree'
        )
        assert.ok(
            wizardSource.includes("osPath.join('WebSources', 'wasi', file)"),
            'wizard no longer copies wasi helpers into WebSources/wasi'
        )
    })

    test('T16: buildWebSourcesForAllTargets invokes runtime helper migration exactly once before per-target webpack work', () => {
        const buildSource = fs.readFileSync(buildWebSourcesPath, 'utf8')
        const functionStart = buildSource.indexOf('export async function buildWebSourcesForAllTargets')
        const cancelGuard = buildSource.indexOf('if (options.abortHandler.isCancelled) return')
        const migrationCall = buildSource.indexOf('migrateWebRuntimeStartTaskForBuild()')
        const parallelBranch = buildSource.indexOf('if (!options.parallel)')
        const firstWebpackCall = buildSource.indexOf('webStream.webpack.build')
        assert.ok(functionStart >= 0, 'buildWebSourcesForAllTargets is missing')
        assert.ok(cancelGuard > functionStart && cancelGuard < migrationCall, 'migration must be skipped when the build is already cancelled')
        assert.ok(migrationCall > cancelGuard && migrationCall < parallelBranch, 'migration must run before the per-target webpack loop')
        assert.ok(firstWebpackCall > migrationCall, 'per-target webpack work must follow the migration')
        assert.strictEqual(buildSource.split('migrateWebRuntimeStartTaskForBuild()').length - 1, 2, 'migration must be invoked exactly once per buildWebSourcesForAllTargets call')
    })
})
