import * as assert from 'assert'
import { pureAttachDebuggerConfig, pureDebugConfig } from '../helpers/createDebugConfigIfNeeded'
import { SwiftBuildMode, swiftPMShowBinPathArguments, webNativeHelperBinaryOptions } from '../swift'
import { wasmOptArguments } from '../wasm'

suite('SwiftPM runnable binary path selection', () => {
    test('queries the debug bin path from SwiftPM instead of hardcoding the target triple layout', () => {
        assert.deepStrictEqual(swiftPMShowBinPathArguments(false), [
            'build',
            '--show-bin-path',
            '-c', 'debug',
            '--build-path', './.build'
        ])
    })

    test('queries the release bin path from SwiftPM instead of hardcoding the target triple layout', () => {
        assert.deepStrictEqual(swiftPMShowBinPathArguments(true), [
            'build',
            '--show-bin-path',
            '-c', 'release',
            '--build-path', './.build'
        ])
    })

    test('queries the arm64 Static Linux bin path with the exact SDK identity', () => {
        assert.deepStrictEqual(swiftPMShowBinPathArguments(false, SwiftBuildMode.StaticLinuxArm), [
            'build',
            '--show-bin-path',
            '-c', 'debug',
            '--build-path', './.build',
            '--swift-sdk', 'aarch64-swift-linux-musl',
            '--static-swift-stdlib'
        ])
    })

    test('queries the x86_64 Static Linux bin path with the exact SDK identity', () => {
        assert.deepStrictEqual(swiftPMShowBinPathArguments(true, SwiftBuildMode.StaticLinuxX86), [
            'build',
            '--show-bin-path',
            '-c', 'release',
            '--build-path', './.build',
            '--swift-sdk', 'x86_64-swift-linux-musl',
            '--static-swift-stdlib'
        ])
    })

    test('uses the native debug build for Web manifest and index helper binaries', () => {
        assert.deepStrictEqual(
            webNativeHelperBinaryOptions('Service'),
            {
                target: 'Service',
                mode: SwiftBuildMode.Standard,
                release: false
            }
        )
        assert.deepStrictEqual(
            webNativeHelperBinaryOptions('App'),
            {
                target: 'App',
                mode: SwiftBuildMode.Standard,
                release: false
            }
        )
    })

    test('enables every WebAssembly feature required by the Swift 6.4 release optimizer input', () => {
        assert.deepStrictEqual(
            wasmOptArguments('/tmp/app.wasm'),
            [
                '-Os',
                '--enable-bulk-memory',
                '--enable-mutable-globals',
                '--enable-sign-ext',
                '--enable-nontrapping-float-to-int',
                '/tmp/app.wasm',
                '-o',
                '/tmp/app.wasm'
            ]
        )
    })

    test('passes the resolved SwiftPM executable path to launch and attach debug configs', () => {
        const program = '/workspaces/App/.build/custom-bin/debug/App'
        assert.strictEqual(pureDebugConfig({
            target: 'App',
            args: [],
            program
        }).program, program)
        assert.strictEqual(pureAttachDebuggerConfig({
            target: 'App',
            pid: 123,
            program
        }).program, program)
    })
})
