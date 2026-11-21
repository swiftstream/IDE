import * as assert from 'assert'
import {
    parseCommandLineArguments,
    pureArgumentSettingKey,
    validateAdditionalSwiftBuildArguments
} from '../streams/pure/arguments'

suite('Pure and Server arguments', () => {
    test('parses whitespace-separated arguments', () => {
        assert.deepStrictEqual(
            parseCommandLineArguments('  --host 0.0.0.0   --port 8080  '),
            ['--host', '0.0.0.0', '--port', '8080']
        )
    })

    test('preserves spaces inside single and double quotes', () => {
        assert.deepStrictEqual(
            parseCommandLineArguments('--message "hello world" --name \'Swift Stream\''),
            ['--message', 'hello world', '--name', 'Swift Stream']
        )
    })

    test('supports backslash escaping without invoking a shell', () => {
        assert.deepStrictEqual(
            parseCommandLineArguments('--message hello\\ world path\\\\with\\\\slashes'),
            ['--message', 'hello world', 'path\\with\\slashes']
        )
    })

    test('preserves an explicitly empty quoted argument', () => {
        assert.deepStrictEqual(
            parseCommandLineArguments('--value "" tail'),
            ['--value', '', 'tail']
        )
    })

    test('rejects unterminated quotes and trailing escapes', () => {
        assert.throws(
            () => parseCommandLineArguments('--message "hello'),
            /Unterminated quote/
        )
        assert.throws(
            () => parseCommandLineArguments('--message hello\\'),
            /Trailing escape character/
        )
    })

    test('rejects SwiftPM structural options owned by the IDE', () => {
        const reserved = [
            '--',
            '-c',
            '--configuration=release',
            '--product',
            '--target=App',
            '--build-path',
            '--scratch-path=.scratch',
            '--package-path',
            '--swift-sdk=custom',
            '--triple',
            '--destination=destination.json',
            '--arch'
        ]
        for (const argument of reserved) {
            assert.throws(
                () => validateAdditionalSwiftBuildArguments([argument]),
                /Swift Stream owns structural SwiftPM option/
            )
        }
    })

    test('allows ordinary compiler and linker arguments', () => {
        assert.doesNotThrow(() => validateAdditionalSwiftBuildArguments([
            '--static-swift-stdlib',
            '-Xswiftc',
            '-DDEBUG',
            '-Xlinker',
            '-ljemalloc'
        ]))
    })

    test('maps debug and release setting keys deterministically', () => {
        assert.strictEqual(pureArgumentSettingKey(false, 'build'), 'swift.debugBuildArguments')
        assert.strictEqual(pureArgumentSettingKey(false, 'run'), 'swift.debugRunArguments')
        assert.strictEqual(pureArgumentSettingKey(true, 'build'), 'swift.releaseBuildArguments')
        assert.strictEqual(pureArgumentSettingKey(true, 'run'), 'swift.releaseRunArguments')
    })
})
