import * as assert from 'assert'
import {
    defaultEmbeddedBuildFolder,
    detectEmbeddedBuildSystem,
    embeddedBuildShellScripts,
    EmbeddedBuildSystem,
    resolveEmbeddedBuildFolder,
    stringToBuildSystem
} from '../embeddedBuildSystem'

suite('Embedded build-system contract', () => {
    test('parses build-system names case-insensitively', () => {
        assert.strictEqual(stringToBuildSystem('SwiftPM'), EmbeddedBuildSystem.SwiftPM)
        assert.strictEqual(stringToBuildSystem('cmake'), EmbeddedBuildSystem.CMake)
        assert.strictEqual(stringToBuildSystem('MAKEFILE'), EmbeddedBuildSystem.Makefile)
        assert.strictEqual(stringToBuildSystem('shellscript'), EmbeddedBuildSystem.ShellScript)
        assert.strictEqual(stringToBuildSystem('other'), EmbeddedBuildSystem.Unknown)
    })

    test('prioritizes CMake for ESP32 and NRF projects', () => {
        const markers = {
            hasSwiftPackage: true,
            hasCMakeLists: true,
            hasMakefile: true,
            shellScripts: ['build.sh']
        }
        assert.strictEqual(
            detectEmbeddedBuildSystem('ESP32', markers),
            EmbeddedBuildSystem.CMake
        )
        assert.strictEqual(
            detectEmbeddedBuildSystem('NRF', markers),
            EmbeddedBuildSystem.CMake
        )
    })

    test('prioritizes Makefile wrappers for Raspberry and STM32 projects', () => {
        const markers = {
            hasSwiftPackage: true,
            hasCMakeLists: false,
            hasMakefile: true,
            shellScripts: []
        }
        assert.strictEqual(
            detectEmbeddedBuildSystem('RASPBERRY', markers),
            EmbeddedBuildSystem.Makefile
        )
        assert.strictEqual(
            detectEmbeddedBuildSystem('STM32', markers),
            EmbeddedBuildSystem.Makefile
        )
    })

    test('detects build shell wrappers ahead of SwiftPM', () => {
        const markers = {
            hasSwiftPackage: true,
            hasCMakeLists: false,
            hasMakefile: false,
            shellScripts: ['build.sh']
        }
        assert.strictEqual(
            detectEmbeddedBuildSystem('RASPBERRY', markers),
            EmbeddedBuildSystem.ShellScript
        )
        assert.strictEqual(
            detectEmbeddedBuildSystem('STM32', markers),
            EmbeddedBuildSystem.ShellScript
        )
    })

    test('does not treat arbitrary shell scripts as build-system markers', () => {
        assert.deepStrictEqual(
            embeddedBuildShellScripts(['setup.sh', 'flash.sh', 'build-elf.sh', 'build.sh']),
            ['build.sh', 'build-elf.sh']
        )
        assert.strictEqual(
            detectEmbeddedBuildSystem('STM32', {
                hasSwiftPackage: true,
                hasCMakeLists: false,
                hasMakefile: false,
                shellScripts: ['setup.sh']
            }),
            EmbeddedBuildSystem.SwiftPM
        )
    })

    test('uses build for CMake and .build for wrapper and SwiftPM systems', () => {
        assert.strictEqual(
            defaultEmbeddedBuildFolder('ESP32', EmbeddedBuildSystem.CMake),
            'build'
        )
        assert.strictEqual(
            defaultEmbeddedBuildFolder('STM32', EmbeddedBuildSystem.Makefile),
            '.build'
        )
        assert.strictEqual(
            defaultEmbeddedBuildFolder('STM32', EmbeddedBuildSystem.ShellScript),
            '.build'
        )
        assert.strictEqual(
            defaultEmbeddedBuildFolder('RASPBERRY', EmbeddedBuildSystem.SwiftPM),
            '.build'
        )
        assert.strictEqual(
            defaultEmbeddedBuildFolder('ESP32', EmbeddedBuildSystem.ShellScript),
            'build'
        )
    })

    test('keeps a persisted custom build folder authoritative', () => {
        assert.strictEqual(
            resolveEmbeddedBuildFolder('STM32', EmbeddedBuildSystem.CMake, '.firmware-cache'),
            '.firmware-cache'
        )
    })

    test('returns Unknown when no supported build marker exists', () => {
        assert.strictEqual(
            detectEmbeddedBuildSystem('ESP32', {
                hasSwiftPackage: false,
                hasCMakeLists: false,
                hasMakefile: false,
                shellScripts: ['flash.sh']
            }),
            EmbeddedBuildSystem.Unknown
        )
    })
})
