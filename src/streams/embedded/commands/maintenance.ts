import { sidebarTreeView } from '../../../extension'
import { isBuildingDebug, LogLevel, print, status, StatusType } from '../../stream'
import { Scheme } from '../../../embeddedStreamConfig'
import { TimeMeasure } from '../../../helpers/timeMeasureHelper'
import type { EmbeddedStream } from '../embeddedStream'
import { buildCommand, configureSchemeBuild } from './build'

async function runMaintenanceOperation(
    stream: EmbeddedStream,
    title: string,
    operation: () => Promise<boolean>
): Promise<boolean> {
    if (isBuildingDebug) return false

    const measure = new TimeMeasure()
    const abortHandler = stream.setAbortBuildingDebugHandler(() => {
        measure.finish()
        status('circle-slash', `Aborted ${title} after ${measure.fulltime}`, StatusType.Default)
        print(`🚫 Aborted ${title} after ${measure.fulltime}`)
        stream.setBuildingDebug(false)
        sidebarTreeView?.refresh()
    })
    abortHandler.addTaskRunner(stream.buildTaskRunner)

    stream.setBuildingDebug(true)
    sidebarTreeView?.refresh()
    try {
        print(`🧰 Started ${title}`, LogLevel.Detailed)
        const success = await operation()
        if (abortHandler.isCancelled) return false
        if (!success) throw new Error(`${title} failed, check terminal for details`)

        measure.finish()
        status('check', `${title} Succeeded in ${measure.fulltime}`, StatusType.Success)
        print(`✅ ${title} Succeeded in ${measure.fulltime}`)
        return true
    } catch (error) {
        measure.finish()
        const message = error instanceof Error ? error.message : `${error}`
        status('error', `${title} Failed (${measure.fulltime})`, StatusType.Error)
        print(`🧯 ${title} Failed: ${message}`)
        return false
    } finally {
        stream.setBuildingDebug(false)
        sidebarTreeView?.refresh()
    }
}

export async function configureBuildCommand(
    stream: EmbeddedStream,
    scheme: Scheme
): Promise<boolean> {
    return await runMaintenanceOperation(
        stream,
        `Configure ${scheme.title}`,
        async () => await configureSchemeBuild(stream, scheme, { force: true })
    )
}

export async function cleanBuildCommand(
    stream: EmbeddedStream,
    scheme: Scheme
): Promise<boolean> {
    if (!scheme.clean) return false
    const cleanEnv = {
        ...(scheme.env ?? {}),
        ...(scheme.clean.env ?? {})
    }
    const isLegacyGeneratedClean = scheme.clean.command.startsWith('[ -d ')
        && scheme.clean.command.includes('] && rm -rf ')
        && scheme.clean.args === undefined
    const cleanCommand = isLegacyGeneratedClean ? 'rm' : scheme.clean.command
    const cleanArgs = isLegacyGeneratedClean
        ? ['-rf', stream.buildFolder(scheme)]
        : scheme.clean.args

    return await runMaintenanceOperation(
        stream,
        `Clean ${scheme.title}`,
        async () => await stream.buildTaskRunner.enqueue({
            label: 'Cleaning',
            command: cleanCommand,
            args: cleanArgs,
            env: cleanEnv
        })
    )
}

export async function rebuildCommand(
    stream: EmbeddedStream,
    scheme: Scheme
): Promise<void> {
    if (!scheme.clean) return
    if (!await cleanBuildCommand(stream, scheme)) return
    await buildCommand(stream, scheme)
}
