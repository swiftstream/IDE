import { resolveSwiftDependencies } from '../../../commands/build/resolveSwiftDependencies'
import { sidebarTreeView } from '../../../extension'
import { isString } from '../../../helpers/isString'
import { TimeMeasure } from '../../../helpers/timeMeasureHelper'
import { buildStatus, isBuildingDebug, LogLevel, print, status, StatusType } from '../../stream'
import { PureBuildMode, PureStream } from '../pureStream'
import { buildExecutableTarget } from './build/buildExecutableTarget'
import { restartLSPCommand } from '../../../commands/restartLSP'

let hasRestartedLSP = false

export async function buildCommand(stream: PureStream, buildMode: PureBuildMode) {
    if (isBuildingDebug || stream.isAnyHotBuilding()) { return }
    const swiftArgs = stream.buildArguments(false)
    if (swiftArgs === undefined) return
    const measure = new TimeMeasure()
    const abortHandler = stream.setAbortBuildingDebugHandler(() => {
        measure.finish()
        status('circle-slash', `Aborted Build after ${measure.fulltime}`, StatusType.Default)
        print(`🚫 Aborted Build after ${measure.fulltime}`)
        console.log(`Aborted Build after ${measure.fulltime}`)
        stream.setBuildingDebug(false)
        sidebarTreeView?.refresh()
    })
    stream.setBuildingDebug(true)
    sidebarTreeView?.cleanupErrors()
    sidebarTreeView?.refresh()
    try {
        print({
            normal: `🏗️ Started building debug`,
            detailed: `🏗️ Started building debug for ${buildMode}`
        }, LogLevel.Normal, true)
        // Phase 1: Resolve Swift dependencies for each build type
        print('🔳 Phase 1: Resolve Swift dependencies for each build type', LogLevel.Verbose)
        await resolveSwiftDependencies({
            force: true,
            substatus: (t) => {
                buildStatus(`Resolving dependencies: ${t}`)
                print(`🔦 Resolving Swift dependencies ${t}`, LogLevel.Verbose)
            },
            abortHandler: abortHandler
        })
        // Phase 2: Retrieve Swift targets
        print('🔳 Phase 2: Retrieve Swift targets', LogLevel.Verbose)
        await stream.chooseTarget({ release: false, abortHandler: abortHandler })
        if (!stream.swift.selectedDebugTarget) 
            throw `Please select Swift target to build`
        const shouldRestartLSP = !hasRestartedLSP || !stream.isDebugBuilt(stream.swift.selectedDebugTarget, buildMode)
        // Phase 3: Build executable targets
        print('🔳 Phase 3: Build executable targets', LogLevel.Verbose)
        await buildExecutableTarget({
            target: stream.swift.selectedDebugTarget,
            mode: buildMode,
            release: false,
            force: true,
            swiftArgs,
            abortHandler: abortHandler
        })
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
        const text = `Debug Build Failed`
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

let awaitingHotRebuildTarget: string | undefined
let awaitingHotRebuildAll = false

export async function rebuildSwift(
    stream: PureStream,
    buildMode: PureBuildMode,
    params?: {
        target?: string,
        rerun?: boolean
    }
) {
    if (isBuildingDebug || stream.isAnyHotBuilding()) {
        if (params?.target) {
            awaitingHotRebuildTarget = params.target
        } else {
            awaitingHotRebuildAll = true
        }
        print(`👉 Delay Swift hot rebuild call`, LogLevel.Verbose)
        return
    }

    const target = params?.target ?? stream.swift.selectedDebugTarget
    if (!target) {
        print(`🙅‍♂️ Hot rebuilding skipped because no debug target is selected`, LogLevel.Detailed)
        return
    }
    const swiftArgs = stream.buildArguments(false)
    if (swiftArgs === undefined) return

    const measure = new TimeMeasure()
    const abortHandler = stream.setAbortBuildingDebugHandler(() => {
        measure.finish()
        status('circle-slash', `Aborted Hot Rebuild Swift after ${measure.fulltime}`, StatusType.Default)
        print(`🚫 Aborted Hot Rebuild Swift after ${measure.fulltime}`)
        stream.setBuildingDebug(false)
        stream.setHotBuildingSwift(false)
        sidebarTreeView?.refresh()
    })

    stream.setBuildingDebug(true)
    stream.setHotBuildingSwift(true)
    sidebarTreeView?.cleanupErrors()
    sidebarTreeView?.refresh()

    try {
        print(`🔥 Hot Rebuilding Swift target \`${target}\``, LogLevel.Detailed)
        await buildExecutableTarget({
            target,
            mode: buildMode,
            release: false,
            force: true,
            swiftArgs,
            abortHandler
        })

        if (abortHandler.isCancelled) return

        measure.finish()
        status('flame', `Hot Rebuilt Swift in ${measure.fulltime}`, StatusType.Success)
        print(`🔥 Hot Rebuilt Swift in ${measure.fulltime}`)
        stream.setBuildingDebug(false)
        stream.setHotBuildingSwift(false)
        sidebarTreeView?.refresh()

        if (params?.rerun) {
            print(`🔁 Restarting running Swift target \`${target}\``, LogLevel.Verbose)
            stream.stop()
            await new Promise((resolve) => setTimeout(resolve, 500))
            await stream.run({ release: false })
        }

        const delayedTarget = awaitingHotRebuildAll ? undefined : awaitingHotRebuildTarget
        const hasDelayedHotRebuild = awaitingHotRebuildAll || awaitingHotRebuildTarget !== undefined
        awaitingHotRebuildAll = false
        awaitingHotRebuildTarget = undefined
        if (hasDelayedHotRebuild) {
            print(`👉 Passing to delayed Swift hot rebuild call`, LogLevel.Verbose)
            await rebuildSwift(stream, buildMode, {
                target: delayedTarget,
                rerun: params?.rerun
            })
        }
    } catch (error: any) {
        awaitingHotRebuildAll = false
        awaitingHotRebuildTarget = undefined
        stream.setBuildingDebug(false)
        stream.setHotBuildingSwift(false)
        sidebarTreeView?.refresh()
        const text = `Hot Rebuild Swift Failed`
        if (isString(error)) {
            print(`🧯 ${error}`)
        } else {
            const json = JSON.stringify(error)
            const errorText = `${json === '{}' ? error : json}`
            print(`🧯 ${text}: ${errorText}`)
            console.error(error)
        }
        status('error', text, StatusType.Error)
    }
}