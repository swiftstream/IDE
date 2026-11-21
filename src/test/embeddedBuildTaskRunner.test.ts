import * as assert from 'assert'
import * as vscode from 'vscode'
import { EmbeddedBuildTaskRunner } from '../embeddedBuildTaskRunner'

const extensionId = 'swiftstream.swiftstream'
const extension = vscode.extensions.getExtension(extensionId)
assert.ok(extension, 'Extension is not found')

const testGraphExtension = require('../extension') as typeof import('../extension')
let originalTestGraphExtensionContext: unknown
const testGraphSubscriptions: vscode.Disposable[] = []

suite('Embedded build task runner hosted integration', () => {
    suiteSetup(async () => {
        originalTestGraphExtensionContext = (testGraphExtension as any).extensionContext

        if (!extension.isActive) {
            await extension.activate()
        }
        assert.ok(extension.isActive, 'Extension did not activate')
        assert.ok(vscode.workspace.workspaceFolders?.length, 'Hosted workspace is unavailable')

        ;(testGraphExtension as any).extensionContext = {
            subscriptions: testGraphSubscriptions
        }
    })

    suiteTeardown(() => {
        testGraphSubscriptions.splice(0).forEach(disposable => disposable.dispose())
        ;(testGraphExtension as any).extensionContext = originalTestGraphExtensionContext
    })

    test('reports real task success and non-zero exit', async function() {
        this.timeout(15000)
        const runner = new EmbeddedBuildTaskRunner()

        assert.strictEqual(
            await runner.enqueue({
                label: 'Embedded runner hosted success',
                command: '/bin/sh',
                args: ['-c', 'exit 0']
            }),
            true
        )

        assert.strictEqual(
            await runner.enqueue({
                label: 'Embedded runner hosted failure',
                command: '/bin/sh',
                args: ['-c', 'exit 7']
            }),
            false
        )
    })

    test('resolves queued tasks after a non-zero task instead of leaving them pending', async function() {
        this.timeout(15000)
        const runner = new EmbeddedBuildTaskRunner()

        const failing = runner.enqueue({
            label: 'Embedded runner hosted queued failure',
            command: '/bin/sh',
            args: ['-c', 'exit 7']
        })
        const queued = runner.enqueue({
            label: 'Embedded runner hosted queued after failure',
            command: '/bin/sh',
            args: ['-c', 'exit 0']
        })

        assert.strictEqual(await failing, false)
        assert.strictEqual(await queued, false)
    })

    test('cancels active and queued tasks then remains reusable', async function() {
        this.timeout(20000)
        const runner = new EmbeddedBuildTaskRunner()

        let startDisposable: vscode.Disposable | undefined
        const started = new Promise<void>((resolve) => {
            startDisposable = vscode.tasks.onDidStartTaskProcess(event => {
                if (
                    event.execution.task.definition.type === EmbeddedBuildTaskRunner.BuildType
                    && event.execution.task.name === 'Embedded runner hosted cancellation'
                ) {
                    startDisposable?.dispose()
                    resolve()
                }
            })
        })

        const active = runner.enqueue({
            label: 'Embedded runner hosted cancellation',
            command: '/bin/sh',
            args: ['-c', 'sleep 30']
        })
        const queued = runner.enqueue({
            label: 'Embedded runner hosted queued',
            command: '/bin/sh',
            args: ['-c', 'exit 0']
        })

        try {
            await started
            runner.cancel()

            assert.strictEqual(await active, false)
            assert.strictEqual(await queued, false)

            assert.strictEqual(
                await runner.enqueue({
                    label: 'Embedded runner hosted reuse',
                    command: '/bin/sh',
                    args: ['-c', 'exit 0']
                }),
                true
            )
        } finally {
            startDisposable?.dispose()
            runner.cancel()
        }
    })
})
