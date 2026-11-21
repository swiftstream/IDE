export enum EmbeddedBuildSystem {
    SwiftPM = 'SwiftPM',
    Makefile = 'Makefile',
    CMake = 'CMake',
    ShellScript = 'ShellScript',
    Unknown = 'Unknown'
}

export interface EmbeddedProjectMarkers {
    hasSwiftPackage: boolean
    hasCMakeLists: boolean
    hasMakefile: boolean
    shellScripts: string[]
}

export function stringToBuildSystem(value: string): EmbeddedBuildSystem {
    const normalized = value.trim().toLowerCase()
    return Object.values(EmbeddedBuildSystem).find(
        buildSystem => buildSystem.toLowerCase() === normalized
    ) ?? EmbeddedBuildSystem.Unknown
}

export function embeddedBuildShellScripts(fileNames: string[]): string[] {
    return fileNames
        .filter(fileName => /^build(?:[-_].*)?\.sh$/i.test(fileName))
        .sort((lhs, rhs) => {
            if (lhs.toLowerCase() === 'build.sh') return -1
            if (rhs.toLowerCase() === 'build.sh') return 1
            return lhs.localeCompare(rhs)
        })
}

function buildSystemPriority(branch: string): EmbeddedBuildSystem[] {
    switch (branch.toUpperCase()) {
        case 'RASPBERRY':
        case 'STM32':
            return [
                EmbeddedBuildSystem.Makefile,
                EmbeddedBuildSystem.CMake,
                EmbeddedBuildSystem.ShellScript,
                EmbeddedBuildSystem.SwiftPM
            ]
        case 'ESP32':
        case 'NRF':
        default:
            return [
                EmbeddedBuildSystem.CMake,
                EmbeddedBuildSystem.Makefile,
                EmbeddedBuildSystem.ShellScript,
                EmbeddedBuildSystem.SwiftPM
            ]
    }
}

export function detectEmbeddedBuildSystem(
    branch: string,
    markers: EmbeddedProjectMarkers
): EmbeddedBuildSystem {
    const available = new Set<EmbeddedBuildSystem>()
    if (markers.hasSwiftPackage) available.add(EmbeddedBuildSystem.SwiftPM)
    if (markers.hasCMakeLists) available.add(EmbeddedBuildSystem.CMake)
    if (markers.hasMakefile) available.add(EmbeddedBuildSystem.Makefile)
    if (embeddedBuildShellScripts(markers.shellScripts).length > 0)
        available.add(EmbeddedBuildSystem.ShellScript)

    return buildSystemPriority(branch).find(buildSystem => available.has(buildSystem))
        ?? EmbeddedBuildSystem.Unknown
}

export function defaultEmbeddedBuildFolder(
    branch: string,
    buildSystem: EmbeddedBuildSystem
): string {
    switch (buildSystem) {
        case EmbeddedBuildSystem.CMake:
            return 'build'
        case EmbeddedBuildSystem.SwiftPM:
            return '.build'
        case EmbeddedBuildSystem.Makefile:
        case EmbeddedBuildSystem.ShellScript:
            return ['RASPBERRY', 'STM32'].includes(branch.toUpperCase()) ? '.build' : 'build'
        case EmbeddedBuildSystem.Unknown:
            return 'build'
    }
}

export function resolveEmbeddedBuildFolder(
    branch: string,
    buildSystem: EmbeddedBuildSystem,
    configuredBuildFolder?: string
): string {
    return configuredBuildFolder && configuredBuildFolder.length > 0
        ? configuredBuildFolder
        : defaultEmbeddedBuildFolder(branch, buildSystem)
}
