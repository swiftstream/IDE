import * as path from 'path'
import type { EmbeddedStream } from '../embeddedStream'
import { EmbeddedBuildSystem } from '../../../embeddedBuildSystem'
import { buildStatus, isBuildingDebug, LogLevel, print, status, StatusType } from '../../stream'
import { TimeMeasure } from '../../../helpers/timeMeasureHelper'
import { projectDirectory, sidebarTreeView } from '../../../extension'
import { resolveSwiftDependencies } from '../../../commands/build/resolveSwiftDependencies'
import { buildSwiftTarget } from '../../../commands/build/helpers'
import { defaultBuildShellScript, PreBuildCommandType, Scheme, SchemeBuildConfiguration } from '../../../embeddedStreamConfig'
import { restartLSPCommand } from '../../../commands/restartLSP'
import { isString } from '../../../helpers/isString'
import { SwiftBuildMode, SwiftBuildType } from '../../../swift'

let hasRestartedLSP = false

export async function configureSchemeBuild(
    stream: EmbeddedStream,
    scheme: Scheme,
    options?: { force?: boolean }
): Promise<boolean> {
    const isFresh = stream.isFreshBuild(scheme)
    const force = options?.force ?? false
    const schemeEnv = scheme.env ?? {}

    if (scheme.preBuild) {
        if (scheme.preBuild.commands.length === 0) return true
        const preBuildEnv = {
            ...schemeEnv,
            ...(scheme.preBuild.env ?? {})
        }
        for (let i = 0; i < scheme.preBuild.commands.length; i++) {
            const item = scheme.preBuild.commands[i]
            if (!force && item.type === PreBuildCommandType.BeforeFreshBuild && !isFresh)
                continue
            if (await stream.buildTaskRunner.enqueue({
                label: 'Configuring',
                command: item.command,
                args: item.args,
                env: {
                    ...preBuildEnv,
                    ...(item.env ?? {})
                }
            }) === false) return false
        }
        return true
    }

    if (scheme.build.system !== EmbeddedBuildSystem.CMake || (!force && !isFresh))
        return true

    const buildFolder = stream.buildFolder(scheme)
    print({
        verbose: 'Executing default CMake configure command',
        detailed: `Executing default CMake configure command: cmake -B ${buildFolder} -G Ninja -DUSE_CCACHE=0 .`
    })
    return await stream.buildTaskRunner.enqueue({
        label: 'Configuring',
        command: 'cmake',
        args: [
            '-B', buildFolder,
            '-G', 'Ninja',
            '-DUSE_CCACHE=0',
            '.'
        ],
        env: schemeEnv
    })
}

async function executeCustomBuildCommands(
    stream: EmbeddedStream,
    scheme: Scheme
): Promise<boolean> {
    const buildEnv = {
        ...(scheme.env ?? {}),
        ...(scheme.build.env ?? {})
    }
    const commands = scheme.build.commands ?? []
    for (let i = 0; i < commands.length; i++) {
        const item = commands[i]
        const command = scheme.build.system === EmbeddedBuildSystem.ShellScript && !path.isAbsolute(item.command)
            ? path.join(projectDirectory!, item.command)
            : item.command
        if (await stream.buildTaskRunner.enqueue({
            label: 'Building',
            command,
            args: item.args,
            env: {
                ...buildEnv,
                ...(item.env ?? {})
            }
        }) === false) return false
    }
    return true
}

async function executeDefaultBuild(
    stream: EmbeddedStream,
    scheme: Scheme,
    abortHandler: ReturnType<EmbeddedStream['setAbortBuildingDebugHandler']>
): Promise<boolean> {
    const buildEnv = {
        ...(scheme.env ?? {}),
        ...(scheme.build.env ?? {})
    }
    switch (scheme.build.system) {
        case EmbeddedBuildSystem.SwiftPM: {
            const release = scheme.buildConfiguration === SchemeBuildConfiguration.Release
            print('🔳 Resolve Swift dependencies', LogLevel.Verbose)
            await resolveSwiftDependencies({
                force: true,
                substatus: (text) => {
                    buildStatus(`Resolving dependencies: ${text}`)
                    print(`🔦 Resolving Swift dependencies ${text}`, LogLevel.Verbose)
                },
                abortHandler
            })
            if (abortHandler.isCancelled) return false

            const target = scheme.binaryName
            if (!target) throw 'Embedded SwiftPM scheme is missing its persisted target'

            print(`🔳 Build persisted Swift target ${target}`, LogLevel.Verbose)
            await buildSwiftTarget({
                type: SwiftBuildType.Native,
                mode: SwiftBuildMode.Standard,
                targetName: target,
                release,
                swiftArgs: scheme.build.args,
                env: buildEnv,
                abortHandler,
                progressHandler: (progress) => {
                    buildStatus(`${target}: building ${progress}`)
                }
            })
            return !abortHandler.isCancelled
        }
        case EmbeddedBuildSystem.CMake:
            return await stream.buildTaskRunner.enqueue({
                label: 'Building',
                command: 'cmake',
                args: ['--build', stream.buildFolder(scheme), ...(scheme.build.args ?? [])],
                env: buildEnv
            })
        case EmbeddedBuildSystem.Makefile:
            return await stream.buildTaskRunner.enqueue({
                label: 'Building',
                command: 'make',
                args: scheme.build.args,
                env: buildEnv
            })
        case EmbeddedBuildSystem.ShellScript:
            return await stream.buildTaskRunner.enqueue({
                label: 'Building',
                command: path.join(projectDirectory!, defaultBuildShellScript),
                args: scheme.build.args,
                env: buildEnv
            })
        case EmbeddedBuildSystem.Unknown:
            throw 'Unknown build system'
    }
}

export async function buildCommand(stream: EmbeddedStream, scheme: Scheme) {
    if (isBuildingDebug || stream.isAnyHotBuilding()) return

    const measure = new TimeMeasure()
    const abortHandler = stream.setAbortBuildingDebugHandler(() => {
        measure.finish()
        status('circle-slash', `Aborted Build after ${measure.fulltime}`, StatusType.Default)
        print(`🚫 Aborted Build after ${measure.fulltime}`)
        console.log(`Aborted Build after ${measure.fulltime}`)
        stream.setBuildingDebug(false)
        sidebarTreeView?.refresh()
    })
    abortHandler.addTaskRunner(stream.buildTaskRunner)

    stream.setBuildingDebug(true)
    sidebarTreeView?.cleanupErrors()
    sidebarTreeView?.refresh()

    const isFresh = stream.isFreshBuild(scheme)
    const shouldRestartLSP = !hasRestartedLSP || !isFresh
    const buildTypeName = scheme.buildConfiguration === SchemeBuildConfiguration.Debug ? 'debug' : 'release'

    try {
        print({
            normal: `🏗️ Started building ${scheme.title} scheme (${buildTypeName})`,
            detailed: `🏗️ Started building ${scheme.title} scheme (${buildTypeName})`
        }, LogLevel.Normal, true)

        print('🔳 Phase 1: Configure build', LogLevel.Verbose)
        const configured = await configureSchemeBuild(stream, scheme)
        if (!configured) {
            if (abortHandler.isCancelled) return
            throw 'Build configuration failed, check terminal for details'
        }

        print('🔳 Phase 2: Build', LogLevel.Verbose)
        const built = scheme.build.commands && scheme.build.commands.length > 0
            ? await executeCustomBuildCommands(stream, scheme)
            : await executeDefaultBuild(stream, scheme, abortHandler)
        if (!built) {
            if (abortHandler.isCancelled) return
            throw 'Build failed, check terminal for details'
        }

        measure.finish()
        if (abortHandler.isCancelled) return

        status('check', `Build Succeeded in ${measure.fulltime}`, StatusType.Success)
        print(`✅ Build Succeeded in ${measure.fulltime}`)
        console.log(`Build Succeeded in ${measure.fulltime}`)
        stream.setBuildingDebug(false)
        sidebarTreeView?.refresh()

        if (shouldRestartLSP) {
            hasRestartedLSP = true
            restartLSPCommand(true)
        }
    } catch (error: any) {
        stream.setBuildingDebug(false)
        sidebarTreeView?.refresh()
        const text = 'Build Failed'
        if (isString(error)) {
            print(`🧯 ${error}`)
        } else {
            const json = JSON.stringify(error)
            const errorText = `${json === '{}' ? error : json}`
            print(`🧯 ${text}: ${errorText}`)
            console.error(error)
        }
        status('error', `${text} (${measure.fulltime})`, StatusType.Error)
    }
}
